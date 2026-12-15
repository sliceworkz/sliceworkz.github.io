---
title: "Choosing a read model"
description: "The ladder of read models, from a live model projected per read to background projections, caches, seeded reads and snapshots, with what each step buys, what it costs and when to climb it."
library: eventmodeling
kind: concept
order: 3
related:
  - /eventmodeling/how-to/build-a-read-model/
  - /eventmodeling/how-to/build-an-sql-read-model/
  - /eventmodeling/concepts/commands-and-the-consistency-boundary/
---

Every read model answers a question out of events. Read models differ in three things: *when* they are
projected, *where* their state lives, and *what* they start from. The registration API is built around
exactly those three choices, and this page goes through them as a ladder. Each step buys one thing and
costs one thing. **Do not take a step until you have measured the problem it fixes.** Most read models
should stop at step 1.

How to write and register each kind, with the code, is in
[Build a read model](/eventmodeling/how-to/build-a-read-model/).

## Step 0: If a Command Decides on It, It Is Not a Read Model

When a command needs state to decide on, it gets a `DecisionModel`. The events that model was projected
from become the command's consistency boundary: if one of them is superseded before the command appends,
the append conflicts.

A command can also read a read model, through `CommandContext.read(...)`, but that read sits **outside**
the boundary. A command that decides on it can append against a history the store does not agree with,
and nothing reports it. No amount of read-model tuning fixes that, so settle this question first.
[Commands and the consistency boundary](/eventmodeling/concepts/commands-and-the-consistency-boundary/)
explains the boundary.

The rule of thumb: **read models are for screens and integrations, decision models are for commands.**

## Step 1: Start With a Live Model

A live model is a class that says which events it wants and what each does to its state. It is projected
**when you read it**: the framework constructs an instance with the read's parameters, replays the
matching events through it, and hands it back. There is no background thread, no staleness, nothing to
rebuild at startup and nothing to migrate.

Three design choices around it are worth knowing:

- **The registration states the mode, although it is redundant.** A class can only be projected live, an
  instance only in the background, so `.live()` and `.eventuallyConsistent()` repeat what the overload
  already says. They are required anyway: how a read model is projected is a decision every caller lives
  with, so it should be visible where it is made. Registration stays eager for the same reason: a
  forgotten verb fails `build()` rather than leaving a read model that silently is not there.
- **The read is typed by the class asked for.** The alternative, a free type parameter inferred from
  whatever the caller assigns the result to, compiles an assignment to an unrelated type and fails at
  runtime.
- **A constructor is chosen by the argument types, as Java chooses an overload.** Choosing by count would
  depend on the order the JVM lists constructors in, which can change between compilations and which no
  test pins. Two constructors that fit equally well fail the read rather than being decided by order.

**The one rule of live models: the replay must be bounded by design.** A live model scoped by tag to one
entity with a short life is ideal. One that replays an ever-growing set of events is correct in
development, gets slower in production forever, and nothing reports it. A simple test: if you cannot state
the bound in one sentence ("one account's opening event"), it is not bounded. Go to step 2 before you
consider anything heavier.

*Costs:* one query per read, proportional to the number of matching events.

## Step 1b: Live, and Kept in Memory for the Keys Being Read

A live read of one entity throws its result away. When the same entities are read again and again, and
there are far too many to hold all at once, a `CachingReadModel` keeps the result for the keys being read.

- **A miss is a live read of the key, kept.** It replays that key's events (an index lookup on
  PostgreSQL) and holds the state. Reads missing the same key at once share one load.
- **A projector keeps what is held current**, folding every later event into the entries it is about.
  It starts at the stream head, so a start replays nothing and warms nothing.
- **It degrades into a live model, never into a stale one.** While its projector is stopped or failing,
  nothing is held and every read loads. A key whose fold throws in the projector is let go, and its next
  read loads it again.
- **Whether it pays off is measured.** `statistics()` reports hits, misses, loads and their cost. Every
  miss costs what a live read costs, so a cache whose reads spread evenly over far more keys than it holds
  is a live model with a projector beside it, and the wrong choice.

A key whose own history is long wants step 2 first: bound the replay, and the miss is cheap again.

*Costs:* a miss costs a live read of the key; the projector reads every relevant event appended, on every
instance.

## Step 2: Before Escalating, Bound the Replay

When a live model gets slow, the reflex is to cache it. That is usually the expensive answer to a problem
the *domain* can solve more cheaply. Two techniques keep you at step 1's cost model:

- **Narrow the filter with tags.** Tags are the query dimension of the event store; a model that filters
  on an entity's tag replays that entity's events, not the stream. A statement filtered on the account
  and the month replays one period.
- **Introduce a savepoint event.** An ordinary domain event that summarises everything before it, such as
  a month closing that carries the balance forward. The live model finds the newest savepoint and replays
  only what came after.

The savepoint is written by the domain: a command decides the books are closed, which is a business fact
with its own meaning, and the faster read follows from it. That is why it beats a technical snapshot
(step 6) wherever the domain has such a moment. Give the savepoint read and the forward filter disjoint
event types, so a savepoint is never folded twice and a buggy savepoint can be recovered from by ignoring
it.

A savepoint read applies to live models only. A background projection reads forward from a bookmark and
must see every event, so `build()` refuses an eventually consistent read model that declares one.

**When to leave step 2:** when the replay genuinely cannot be bounded: the read spans many entities (a
list, an overview, a total), or no savepoint makes sense in the domain.

## Step 3: Eventually Consistent, in Memory

An eventually consistent read model is projected **once, in the background**, on a processor of its own.
Reads cost nothing. The price is that the answer lags whatever the projector has not reached yet. You
register an **instance**: one long-lived object, fed continuously.

The obvious version, a class that changes a `Map` field from `when()` and exposes a getter, is wrong in two
ways. The projector thread changes the map while readers read it, so a reader can see a half-applied batch
or get a `ConcurrentModificationException`. And the answer carries no position, so nothing can tell how
stale it is. `PublishingReadModel` answers both with one mechanism: the subclass writes an immutable state
and a pure fold, and the base class publishes **the state together with the position it reflects**, once
per batch, in one volatile write. The contract is that a state is never changed after the fold returns it.
The cost is a copy per batch; a model too large for even that wants a lock and a copy of the answer alone.

That position answers what a stale answer cannot: *does this already include my own write?* A command
returns the reference of the event it appended, and the published result says whether it is in.

Any slice of the context reads the registered instance by its class, so several slices share one read
model that one of them keeps current. The alternative, handing the instance around through a port or a
static holder, is plumbing the framework should own.

*Costs:* the answer lags by up to a poll interval, and the whole stream is replayed at every process
start (below).

### Where the State Lives, and What `start()` Waits For

`ReadModel.storage()` returns a `ReadModelStorage`. It decides who projects the read model and what
happens to its bookmark when the process starts:

| | state | projected by | at start |
|---|---|---|---|
| `EPHEMERAL` (default) | in memory, gone with the process | every instance, its own copy | bookmark dropped, full replay |
| `LOCAL` | durable, private to one instance | every instance, its own copy | resumes from its own bookmark |
| `SHARED` | one store the whole deployment uses | **a single elected leader** | resumes from the shared bookmark |

The storage class is a property of the read model because it follows from where the read model writes.
`PublishingReadModel` is always `EPHEMERAL`, which has a consequence: it is rebuilt from the start of the
stream at every start, and `start()` **waits** until every `EPHEMERAL` read model has finished that
projection, so they are usable as soon as it returns. The rebuild is startup latency. A process that must
answer health probes meanwhile starts with `startInBackground()` instead (see
[Run in production](/eventmodeling/how-to/run-in-production/)). The wait has a safety timeout of 5 minutes
(`-Dsliceworkz.eventmodeling.readmodel.ephemeral.projection.timeout.ms=...`), after which startup continues
with a warning. `LOCAL` and `SHARED` read models resume from their bookmark and never hold up `start()`.

A read model's name is its bookmark key, so names must be unique within a context and stable across
restarts. Two read models sharing a name would share a bookmark and silently skip each other's events;
`build()` checks both.

A background projection that fails is retried with backoff; one that cannot succeed by retrying is
retired and reported. [Leader election and failure handling](/eventmodeling/concepts/leader-election-and-failure-handling/)
explains which is which.

## Step 4: Eventually Consistent, Durable

Move the state into a database when one of these is true:

- the startup rebuild is too slow,
- the state outgrows the heap,
- the deployment should project once instead of once per instance (`SHARED`, with an elected leader).

The state and the projector's position then live in two stores with no transaction across them, so the
SQL read model keeps its own position in its own tables, committed with its rows. A crash between the two
then costs nothing instead of a double-counted total.
[Build an SQL read model](/eventmodeling/how-to/build-an-sql-read-model/) covers it.

*Costs:* tables and migrations, a projection that must apply each event at most once, and leader election
for `SHARED`.

## Step 5: The Seeded Read, Current Without Replaying

Steps 3 and 4 buy cheap reads and pay in staleness. Step 1 is current but pays on every read. A seeded read
combines them for the reads where the lag is unacceptable: money, availability, anything a user acts on
at once. It loads a **base** from an eventually consistent model and projects **only the events that have
not reached it yet**, usually none.

It is a *per-read* decision: the overview keeps reading the eventually consistent model, and the one
screen that has to be current adds a seeded read beside it.

Three rules make a seeded read correct, and breaking any of them fails *silently*:

1. **Take the state and the position from one observation.** Read separately, whatever the projector
   committed in between lands in only one of them: events applied twice, or events in neither the base
   nor the delta.
2. **An entity the base has never seen is default state at the base's position.** Reporting "no base"
   instead still gives a correct answer, so no test fails; it just replays the whole history on every read.
   The `LiveModelProjected` event carries `seededAt`, so a seed that quietly returns nothing shows up in
   monitoring.
3. **Write the fold once.** The base and the delta are projected by different code. If they disagree, the
   answer depends on how far the projector happened to get, which is exactly what a seeded read exists to
   prevent.

`build()` rejects the two registrations that would fail silently: a seeded read model registered in the
background (`seed()` would never be called) and one registered with snapshots (two answers to "where does
this projection start").

A seeded read is exactly as fresh as a live model and no fresher, since both see what the store shows.
What it can offer is proof: expose the reference it reached, and a caller checks its own write is in.

*Costs:* a base load plus the delta, per read.

## Step 6: Snapshots, Only With No Base to Seed From

One gap remains: a **per-entity** live model with a long history, where no savepoint makes sense in the
domain and no maintained projection exists to seed from. For that case, and only that case, the framework
snapshots the live model itself: a read loads the snapshot, projects the events after it, and saves a new
one past a threshold. A snapshot is used only when its version matches exactly.

Snapshots are the last resort because they have more moving parts than a seeded read for the same effect,
and the base is only as fresh as whoever last read past the threshold. If a projection exists that could
seed the read, seed it. If a savepoint could bound the replay, bound it.

## Which Stream: Domain, Inbound or Outbound

Every step applies to the stream a read model is projected from, which is the domain stream unless the
registration says otherwise. A read model of what came in (the inbound stream) or went out (the outbound
stream) is the same `ReadModel`, declared over that stream's event type and registered on that stream.
Its bookmark is kept under a processor type of its own, so it may share a name with a domain read model.

Such a read model reads and decides nothing. It is not a decision input (a command's boundary covers the
domain stream alone), not a to-do list, and not something a publisher reads.

## Shapes to Avoid

- **A read model that changes its own fields and exposes a getter**, projected in the background. Extend
  `PublishingReadModel`.
- **A live model whose replay is unbounded.** Correct in development, linearly slower forever. See step 2.
- **Snapshots as a performance patch where a projection exists.** Use a seeded read.
- **Catching a read model up by hand in application code.** The fold is the easy part; taking state and
  position as two observations is what goes wrong. Use a seeded read.
- **Comparing positions yourself.** Freshness follows the total order of transaction, position and index;
  a comparison on position alone silently discards events. Use `ReadModelResult.includes`.
- **Deciding on a read model in a command.** Use a decision model (step 0).

## Quick Reference

| | registration | projected | state lives in | starts from | answer is |
|---|---|---|---|---|---|
| Live model | `readmodel(X.class).live()` | per read | nothing, built per read | the stream | current |
| Live, bounded | same | per read | nothing | a tag scope or the newest savepoint | current |
| Cached (`CachingReadModel`) | `readmodel(instance).eventuallyConsistent()` | on a miss, then background | heap, the keys read lately | the key's events, then the stream head | a hit about a notification behind, a miss current |
| In memory (`PublishingReadModel`) | `readmodel(instance).eventuallyConsistent()` | background | heap, per instance | the stream, at every start | up to a poll interval behind |
| Durable (`SqlReadModelProjector`) | `readmodel(instance).eventuallyConsistent()` | background | a database | its own bookmark | up to a poll interval behind |
| Seeded (`SeededReadModel`) | `readmodel(X.class).live()` | per read, delta only | its base's | the base's position | current |
| Live + snapshot (`SnapshotCapable`) | `readmodel(X.class).snapshots(store)...` | per read, delta only | the snapshot store | a stored snapshot | current |

When to take the next step:

| you observe | take |
|---|---|
| a command needs state to decide on | a decision model, always |
| a live read is measurably slow | bound the replay **first** |
| reads of one entity at a time repeat, and the entities are too many to hold | cached, for the keys being read |
| the read spans many entities, or no bound exists | eventually consistent, in memory |
| the startup rebuild is too slow, the state outgrows the heap, or it should project once per deployment | durable SQL |
| the eventually consistent answer is not current enough *for one read* | a seeded read for that read |
| per entity, long history, no savepoint, no base | snapshots |

## "Current" Means Current as Far as the Store Will Show You

One caveat applies to every row above. An event whose transaction is still in flight is withheld from
every reader alike. On PostgreSQL this is the `pg_snapshot_xmin` visibility barrier: a long-running writing
transaction anywhere in the cluster holds back what *every* reader can see. A live model or a seeded read
is therefore exactly as fresh as the store allows. A stalled barrier makes background projections go quiet
without failing. See
[What can stall reads: the visibility barrier](/eventstore/how-to/configure-postgresql-storage/#what-can-stall-reads-the-visibility-barrier).
