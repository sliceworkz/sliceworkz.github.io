---
title: "Ordering and visibility on PostgreSQL"
description: "Why the PostgreSQL store orders events by transaction and position, why it hides events whose transaction may still be running, what can stall that, and what the consistency check costs as a result."
library: eventstore
kind: concept
order: 3
related:
  - /eventstore/how-to/configure-postgresql-storage/#what-can-stall-reads-the-visibility-barrier
  - /eventstore/concepts/stream-design-and-performance/
  - /eventstore/how-to/back-up-and-restore-postgresql/
  - /eventstore/how-to/append-events/#optimistic-locking
---

An event store promises its readers one order: an event that comes after a reader's position is one the reader has
not seen yet. Projectors resume from a bookmark on that promise, and a consistency check asks "has anything relevant
happened after this reference?" on it. On a single-threaded in-memory store the promise is easy. On PostgreSQL, with
many writers committing in parallel, it takes two design decisions that shape everything else in the backend: events
are ordered by the transaction that wrote them before their position, and a reader never sees an event whose
transaction might still be running.

This page explains both decisions, what they cost, and the one operational hazard they bring. The configuration and
the diagnosis queries are in [Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/#what-can-stall-reads-the-visibility-barrier).

## Two numbers per event

Every row in the events table carries two ordering columns:

- `event_position`, a `bigserial`: the next number from a sequence, taken when the row is inserted.
- `event_tx`, an `xid8`: the id of the transaction that inserted it, from `pg_current_xact_id()`.

An `EventReference` carries both, as `position()` and `tx()`. The store orders by `(event_tx, event_position)`:
transaction first, position within it. Every read, every cursor, every read bound and item bound, and the consistency
check use that order.

### Why the position alone is not an order

The two numbers are assigned independently, and they disagree. A transaction gets its id at its first write, and an
event gets its position when it is inserted, which may be much later. Follow two transactions on one stream:

1. Transaction 103 writes something (an earlier statement in the same transaction), so it holds id 103. It has not
   inserted its event yet.
2. Transaction 105 inserts an event. The sequence gives it position 40. It stays open.
3. Transaction 103 inserts its event at position 45 and commits.
4. A reader reads the stream. Transaction 105 is still running, so its event is not visible yet (see the barrier
   below). The reader sees `(tx 103, position 45)` and bookmarks it.
5. Transaction 105 commits. Its event `(tx 105, position 40)` becomes visible.

By `(tx, position)`, the new event comes after the reader's bookmark, and the reader picks it up on its next read. By
position alone, 40 lies before 45, so a reader resuming after its bookmark never sees it. The event is lost to that
reader, with no error. Ordering by transaction is what lets an event that becomes visible late still sort after
everything a reader has already seen.

Inversions like this are ordinary, not exotic. Unconditional appends, imports and any other writer run without a
shared lock, so positions are handed out in one order and transactions commit in another all the time.

The same holds for the consistency check. "Is there a matching event after my reference?" asked by position would
miss an event with a lower position and a later transaction, and admit an append against a history the store no
longer agrees with. The check compares in the same `(tx, position)` order as the reads. The alternative, ordering by
position only, is simpler and loses events without any error, which is why it is not offered as an option.

The comparison is written in SQL as a row comparison, `(event_tx, event_position) > (?, ?)`. That spelling matters
for speed: with the stream columns fixed, PostgreSQL uses it as the start of an index scan, so a page after a cursor
costs the page. The expanded form (`tx > ? OR (tx = ? AND position > ?)`) means the same and lands in a filter instead,
measured two to three times slower on cursor walks.

## The visibility barrier

Every read returns only events with `event_tx < pg_snapshot_xmin(pg_current_snapshot())`. `pg_snapshot_xmin` is the
oldest transaction id still running. Any event below it was written by a transaction that has finished, and no
transaction that is still running can later commit an event that sorts before it. So once a reader has seen up to
some point, nothing will appear behind it.

That is what makes a bookmark safe to resume from, and what makes the head of a stream safe to present as a
consistency boundary.

### What stalls it

`pg_snapshot_xmin` belongs to the whole PostgreSQL cluster, not to this store. Every event appended after the oldest
open transaction took its id stays invisible until that transaction ends. Nothing fails: reads stop advancing,
projections go quiet, bookmarks stop moving, and `SELECT count(*)` in `psql` shows the events are there. When the
blocking transaction ends, everything appears at once.

Only a transaction that holds an id counts, and PostgreSQL assigns one lazily, at the first write. So:

| Holds up the barrier | Does not |
|---|---|
| a batch job, an ETL run, a migration running for minutes | `pg_dump` |
| an `idle in transaction` session that wrote before going idle | reporting and analytics queries |
| `SELECT ... FOR UPDATE`, or a call to `pg_current_xact_id()` | an `idle in transaction` session that only read |
| any of these in another database of the same cluster | a read-only transaction at any isolation level |

The rule is therefore "do not share a cluster with long-running writing transactions". It does not matter whether the
blocker touches the events table, or even this database: transaction ids are cluster-wide.

The store is a small instance of its own hazard. An append in flight holds a transaction id, so a second append that
starts later and commits first cannot read its own event until the first one finishes. That window is one INSERT long
and clears itself.

### Notifications wait for the barrier

A subscribed projector is woken by a PostgreSQL `NOTIFY`, which is delivered when the appending transaction commits.
During a stall, that is before the new events are readable. A projector woken then would read nothing, and a listener
that reads nothing counts as caught up, so nothing would wake it again until the next append to its stream, which on a
quiet stream may never come.

So the store holds a notification back until the event it announces is below the barrier, and delivers it then. A
subscribed projection catches up by itself the moment the blocker ends. Held-back notifications are kept per stream
(the latest one only), so a long stall on a busy stream holds one entry per stream. A notification held back for more
than 10 seconds is the one place the library reports a stall: a WARN in the log, an `EventStoreObserver` callback and a
degraded health check. A stall on a store nobody is appending to withholds nothing, so the store cannot see it; watch
the database for that.

### Read-your-own-writes during a stall

The insert's own consistency check deliberately has no barrier: it must see every committed event, or it would admit
conflicts. So during a stall a writer can append, succeed, and not find its event when it reads. Under DCB this shows
as an `OptimisticLockingException` that a retry loop cannot clear: the decider re-reads, gets the same stale head,
appends, and conflicts again for as long as the stall lasts. The conflict is real (a newer relevant fact exists), it
is just withheld from the one reader that needs it.

### Why the barrier is not bounded

The obvious "fix" is to give up waiting after a while and read everything committed. That trades a visible stall
that heals itself for the silent event loss the barrier exists to prevent: the reader would pass the blocked events
and never come back for them. The library does not offer it.

## The head

`EventSource.head()` answers the reference of the newest stored event in a stream, read from the index without
loading or deserializing the event. It sits behind the same barrier as every read, so it can never run ahead of the
reads it is used to bound. Its reference has index 0 and names the whole stored event, even when that event upcasts
into several. An absent head is an empty stream.

That makes the head the right reference for a decision: take it before reading, read with `notAfter(head)`, and hand
it to `AppendCriteria`. Everything up to the head was visible to the read that decided, so presenting it claims
exactly what the read proved.

## The consistency check, and what it costs

A conditional append must check and insert as one step. Under PostgreSQL's default isolation, `READ COMMITTED`, two
transactions appending at the same boundary would each take a snapshot, each find no conflicting event, and both
commit. The conflicting row is a phantom when each check runs, so no row lock can cover it.

So a conditional append first takes a transaction-scoped advisory lock keyed on the table prefix and the stream, then
runs the checked insert, then commits. The three are sent as one round trip, so the lock is held only for the
server's own work. An unconditional append takes no lock. The lock is keyed on the stream rather than the filter
because two overlapping filters with different hashes would not exclude each other; a stream key can only make
unrelated work take turns, never let a conflict through.

`SERIALIZABLE` isolation would also be correct, and was measured: every check scans the tail of the log, where every
writer writes, so predicate locks collide constantly. It produced 86% serialization failures and a third of the
throughput.

### Two shapes for one question

The check asks whether any event matches the filter after the reference. The SQL that answers it depends on the
criteria, and is not configurable:

- **With a reference** (the ordinary case), the check is an ordered probe: it walks the stream's index forward from the
  reference and stops at the first match. Its cost is the number of stream events after the reference, about 0.2 µs
  each, and OR-ing several facts together adds little (2.6× at ten facts).
- **Without a reference** (the uniqueness pattern: "I decided on an empty boundary"), the check is a `NOT EXISTS`,
  planned from its actual values on every execution so the tag index answers it. Measured at about 2.3 ms at ten
  million events.

One `NOT EXISTS` for every case, left to PostgreSQL's plan cache, was measured and rejected. PostgreSQL prices a
`NOT EXISTS` by how soon it expects to find a row, while a consistency check expects none, so the cached plans were
built for the wrong question: a cliff at two OR-ed facts, and a whole-table scan at 1.16 seconds per append on stale
and empty boundaries.

### A stale reference is the cost to manage

Because the probe walks from the reference, the reference's age is its cost. A reference that is the last event of an
entity nobody touched for a long time sits far back in a busy stream, and every event since has to be walked:
measured at about 590 ms per check with the reference half of a ten-million-event stream back, perfectly linear.
Re-reading does not help, because the entity's last event really is old.

Presenting the head instead collapses the walk. The read proved that nothing matching lies between the old event and
the head, so the head is a correct reference, and the probe starts where the reader stopped. Measured at ten million
events, a whole decision done this way (two bounded reads and the checked append) took about 4 ms, against about
500 ms for the same decision with unbounded reads and the last relevant event as the reference. The figures and how
they were measured are in [Benchmarks](/eventstore/concepts/benchmarks/) and
[Stream design and performance](/eventstore/concepts/stream-design-and-performance/).

## Indexes that serve the order

Every index the store creates serves a statement it issues. The stream indexes lead with `(stream_context,
stream_purpose)` and then `(event_tx, event_position)`, so a read within a stream starts at its cursor and walks in
order. Two more serve reads that do not fix both stream columns: one on the global `(event_tx, event_position)` order,
for a read across every stream, and one on `(stream_context, event_tx, event_position)`, for a read of a whole context
across its purposes.

Those two wider indexes would also satisfy the order of a single-stream read, and PostgreSQL will sometimes prefer them
when a stream is a large share of the table, filtering the stream's events out as it walks. For a stream that has been
quiet while its neighbours wrote, that filter walks everything written since: measured at 24 ms for a quiet stream's
`head()` against 0.08 ms on its own index. So each wider index is a partial index on a condition that is always true
but that only the statements meant for it spell out. PostgreSQL cannot use a partial index for a statement that does
not state its condition, whatever its estimates say, so a single-stream read never lands on them.

## What this means for backups

Both decisions rest on stored transaction ids coming from the cluster's own counter. A physical backup keeps the
counter with the data. A `pg_dump` restored into a fresh cluster does not: the restored events carry ids the new
cluster has not reached, so they sit above the barrier and read as absent, and new events sort before all of them.
The store refuses to start in that state. [Back up and restore PostgreSQL](/eventstore/how-to/back-up-and-restore-postgresql/)
covers what to do instead.

## Summary

- Events are ordered by `(event_tx, event_position)`. The position alone is a different order, and reading by it loses
  events.
- Reads see only events below `pg_snapshot_xmin`, so nothing ever appears behind a reader. A long-running writing
  transaction anywhere in the cluster stalls reads until it ends; nothing fails meanwhile.
- Notifications are held until their events are readable, so subscribers catch up by themselves after a stall.
- Conditional appends take a per-stream advisory lock and check with an ordered probe from the reference. The cost
  of the check is the events after the reference, so present the head.
- Back up physically: the transaction counter must travel with the data.
