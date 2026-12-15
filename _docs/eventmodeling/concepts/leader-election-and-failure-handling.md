---
title: "Leader election and failure handling"
description: "Why every leader-only processor runs on one elected instance, how leases are spread and handed over safely, what the framework retries and what it stops for, and what it does not promise through a failover."
library: eventmodeling
kind: concept
order: 7
related:
  - /eventmodeling/how-to/run-in-production/
  - /eventstore/how-to/elect-a-leader/
  - /eventmodeling/how-to/automate-with-todo-lists-and-policies/
---

A bounded context runs work of its own in the background: projectors keep read models current, automations
work to-do lists, policies react to events, translators, publishers and dispatchers move events across the
edges. Run the application on two instances and each of them would do all of it twice. Some of that
is harmless, some of it is the worst thing that can happen to an integration. And any background work can
fail, sometimes for a second, sometimes for good.

This page explains how the framework decides **where** that work runs and **what happens when it fails**,
and why it decides the way it does. The settings and the operator's controls are in
[Run in production](/eventmodeling/how-to/run-in-production/); the lease mechanics underneath are the
eventstore's, in [Elect a leader](/eventstore/how-to/elect-a-leader/).

## Which work runs once

Whether a processor may run on every instance follows from where it writes:

| processor | runs on | because |
|---|---|---|
| `EPHEMERAL` or `LOCAL` read model | every instance | each instance keeps its own copy and needs it to answer reads |
| `SHARED` read model | one elected instance | one copy for the deployment, written once |
| automation | one elected instance | its work must happen once |
| policy | one elected instance | its command must be issued once |
| translator | one elected instance | its domain events must be raised once |
| publisher | one elected instance | its outbound events must be appended once |
| dispatcher | one elected instance | sending to an external system twice is the worst outcome there is |

Nothing about this is configured per processor. A read model's storage class is a property of the read
model, and the rest are leader-only by nature. "In-memory state, projected on the leader only" does not
exist as an option: every other instance would answer reads from an empty model.

## One lease per processor

Leadership is a **lease** held in the event storage, one per leader-only processor, named after it. The
name is the same string that keys the processor's bookmark, so a lease guards exactly the one writer of
that bookmark.

The alternative, one lease for the whole bounded context, loses as soon as instances do not all deploy
the same slices. An instance that runs only the payments automation and one that runs only the reporting
projector would compete for one lease, and the winner would leave the other's processor running nowhere.
With a lease per processor, an instance contends only for what it deploys, and each processor finds the
instance that has it.

Two choices keep election off the critical path:

- **A processor never waits for a lease call.** Leadership is a flag the processor reads at the top of
  its loop. One elector per bounded context renews all of the instance's leases on a heartbeat, on its own
  thread. A leader projects continuously across renewals, so election adds nothing to a read model's lag.
- **Leases live outside the event log.** On PostgreSQL they are two small tables written in short
  transactions. Election takes no lock an append or a query takes, and is not held up by the visibility
  barrier that a long-running transaction puts on event reads. That is also why a lease is not modelled
  as events: one long transaction anywhere in the cluster would make every lease look expired at once.

## Spreading the work: balanced by default

When several instances of equal priority contend, something has to decide who leads what. Two answers are
on offer, `LeadershipDistribution.BALANCED` (the default) and `FIRST_COME`.

**First come** keeps a lease with whoever asked first. It never moves anything unless an instance stops or
fails. Its cost is that the first instance up usually leads every processor and the others stand by, and
whatever split arises from timing stays forever.

**Balanced** uses rendezvous hashing. Every instance computes a weight per lease from a hash (SHA-256) of
its own logical and physical name and the lease name, and the instance that weighs most for a lease wins
it. That gives the properties a deployment usually wants:

- each instance leads about an equal share of the processors;
- every instance computes the same assignment without knowing how many others there are or talking to
  them;
- nothing moves while the set of live instances stays the same;
- an instance that leaves has its leases spread over the survivors rather than all landing on one;
- an instance that restarts under the same name wins back exactly what it had, and the others keep
  theirs.

It needs nothing from the storage beyond the step-down protocol the eventstore already has. A lease is
requested with a priority: the configured priority goes in the high 32 bits and the weight in the low 32,
so a configured priority still decides first and the weight only breaks ties. That is why `build()`
refuses a configured priority outside the range of an `int` under `BALANCED`.

What balanced costs is moves. A deterministic assignment restores itself, so every disturbance costs a
move out and a move back: an instance that loses a lease to a slow renewal gets it back once it is healthy,
and an instance joining the deployment takes over its share, each lease after its holder finished its
batch. Two refinements limit that:

- **Instances that start together** each find every lease free and win whatever they ask for first.
  `leadershipStartupHoldBack(...)` holds a won lease without running its processor for a while after start,
  so a lease won by the wrong instance is handed to the right one before any work ran on it. It is off by
  default because it delays every start, a developer's single instance included.
- **An instance that yielded a lease because it kept failing** contends without its weight until it holds
  the lease again. With its weight it would take the lease straight back from the healthy instance and fail
  again, once per lease period.

Rejected alternatives, and why:

- **Hashing the lease owner rather than the instance's name.** The owner is minted per process, so a
  restarted instance would come back with different weights and take a different share, moving leases off
  instances that had nothing to do with the restart. The owner still identifies who *holds* a lease; the
  name decides who *should*.
- **A fair-share count**: each instance acquiring free leases up to "leases divided by live instances".
  It moves fewer leases, but it needs the number of live contenders, which the lease interface does not
  expose, and it converges through instances that each decide alone what to give up.
- **`String.hashCode()` as the weight.** Names that differ only in their last characters hash close
  together, which hands runs of similarly named processors to one instance.

## Demote before takeover

The rule that keeps two leaders from running at once has two halves, each judged on one clock:

- a challenger may take a lease only once it has **expired on the storage's clock**, at the lease's
  time-to-live;
- a leader that cannot **confirm** a renewal demotes itself at time-to-live minus one heartbeat after the
  last confirmed renewal, measured **on its own clock**.

Neither side compares timestamps across machines, so clock skew plays no part. The cost is a pause: when a
leader crashes, its work waits up to a time-to-live (20 seconds by default) before another instance takes
it over. Nothing is lost in that pause. The work is in the event store and the to-do lists, and the new
leader resumes from the durable bookmark rather than from a cursor of its own.

The deadline must hold precisely when the storage stops answering, because that is the failure it exists
for. So demoting is local (a flag, nothing to wait for), every lease call runs with a bound, a whole round
finishes within a heartbeat whatever the storage does, and an answer is dated from when its request was
sent, never from when it came back. The alternative, leaving the bound to the connection pool's timeouts,
loses because those are the application's settings and the time-to-live is the framework's, with nothing
keeping them in step, and because a read on a connection that died without closing is bounded by neither.

## A leader that does no work gives up its lease

A lease held by a processor that does not run means the work runs nowhere in the deployment. Two cases:

- **A processor that stopped itself** (a projector retired by a permanent failure, an automation whose
  `onFailure` answered `STOP_AUTOMATION`, a processor an operator stopped) hands its lease back and is not
  contended for on that instance until it is started again.
- **A projector-driven leader that keeps failing** (three consecutive failed runs) yields its lease and sits
  out the election for one time-to-live. Its trouble, a database unreachable from this host for instance,
  says nothing about the standby's, so the standby gets a chance. With nobody to yield to, the same
  instance takes the lease back and keeps retrying.

Automations do not yield: their backoff already paces a failing leader, and their failures are contained
per to-do item.

## Retry what retrying can fix, stop for what it cannot

Every projector-driven processor (read model projectors, translators, publishers, dispatchers, policies)
runs on the eventstore's `Projector`. When a batch fails, the projector rolls its cursor back to the start
of the batch and places no bookmark, so the next attempt offers exactly the same events. Retrying never
skips an event. That property is what makes it safe to retry **by default**.

The framework sorts failures into two kinds. A short, closed list cannot be fixed by retrying and retires
the processor:

| cause | why retrying cannot help |
|---|---|
| `EventDeserializationException` | a poison event: these mappings cannot read the payload |
| `EventSerializationException` | a payload cannot be written |
| `EventStorageClosedException` | the storage is gone |
| `StaleLeadershipException` | a newer leader's fencing token is stored, and it only grows |
| `IdempotencyKeyConflictException` | a batch mixing stored and new keys is refused the same way every time |

Everything else is retried with backoff, starting at 10 seconds and doubling up to 5 minutes, your
projection's own exceptions included. The framework cannot tell a dead database from a bug in a
projection. Of the two ways to be wrong, retrying a bug is a **visible** stall: a `...Failed` event per
round with a climbing `consecutiveFailedRuns`. Stopping on an outage would be a read model that never
comes back on its own. The wait is not cut short by new events, so a failing processor retries at its own
pace rather than at the pace of the traffic feeding it.

The events are shaped for alerting. `...Started` and `...Stopped` are the pair to fold for "is it
running", the later one winning. `...Failed` carries the count of fruitless rounds, so you choose the
threshold. There is no "recovered" event: recovery is the next ordinary update. And nothing is reported per
processor at a normal shutdown, which leaves `...Stopped` meaning the one state worth a page: a processor
that stopped while its context runs.

## Automations: the item decides what a failure costs

An automation does not run on a `Projector`, and its failures are contained per to-do item. Every action
retries the item, because the item stays on the to-do list until an event takes it off; the framework has
nothing to drop it from. The actions differ in what happens to the work behind it:

| `AutomationFailureAction` | this item | the items behind it |
|---|---|---|
| `RETRY_ITEM` (default) | on the next batch | wait for it |
| `CONTINUE_AND_RETRY_ITEM_LATER` | on a later batch | handled now, ahead of it |
| `STOP_AUTOMATION` | after a restart | wait for a person |

The default never lets work overtake a failure, and that needs no classification of the cause. The to-do
list defines the order, and the framework cannot know whether the items behind a failing one depend on it.
Holding up independent items is a stall that shows in the status and clears when the cause is fixed;
overtaking dependent ones produces wrong results and reports nothing. An automation whose items are
independent says so by returning `CONTINUE_AND_RETRY_ITEM_LATER`.

There is no dead-letter queue. A failure worth remembering is recorded as a domain event; the to-do list
projects it and defers or drops the item, and a read model over the same events is the dead-letter view.
Anything kept beside the to-do list instead would be lost at a restart and could not change what the list
offers next. A batch that fails and handles nothing is followed by a pause that doubles from 10 seconds up
to 5 minutes, so a dependency that is down for an hour costs a handful of attempts.

A **policy** has nothing to put an event aside in: once its bookmark passes an event, nothing remembers it.
So a failing reaction stalls the policy, retried with backoff while every event behind it waits, and a
business rejection either stalls it too or is skipped, as its registration says. The way out of a stall
is an operator skipping that one event.

The details and the code are in
[Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/).

## People act on the instance they are on

A stopped processor is visible and can be started again without restarting the context, through
`OperationsCapabilities`: `automations()` and `processors()` report each one's state, last failure and
the failure that stopped it (kept apart, since a healthy processor has usually survived failures), and
`stopAutomation`, `restartAutomation`, `stopProcessor`, `restartProcessor` and `skipStalledEvent` act on
them.

These act on **the instance they are called on**, because every instance runs its own processors. An
operator stop hands the lease back like any other self-stop, so stopping a processor on its leader moves
it to another instance; stopping it for the deployment means stopping it everywhere. To reach every
instance from outside the process, a context reads instructions from a management stream in the event
store. The reasoning is in [Run in production](/eventmodeling/how-to/run-in-production/#reaching-every-instance-the-management-stream).

Restarting a processor retired by a permanent failure without fixing the cause replays the same batch and
stops again.

## What is not promised: exactly once through a failover

Leader election gives one processor at a time. It does not give exactly-once through a failover. A leader
paused longer than its time-to-live (a long garbage collection, a frozen virtual machine) does not know it
was paused, and can finish a batch it had started while the new leader begins. No lease can close that
window. What contains it is the same set of measures that makes at-least-once delivery safe everywhere
else:

- **idempotency keys** on what automations and policies raise, derived from the to-do item or the
  triggering event, so the store swallows the repeat;
- **publishers** key their outbound events by the domain event they publish, so the first publication
  stands;
- **the consistency boundary** of a command: a decision made twice on stale facts conflicts;
- for SQL read models, updates that apply once per event, and the **fencing token**.

The fencing token closes half of the window for a `SHARED` SQL read model. Every acquisition of a lease
gets a larger token than the one before. The new leader stores its token in the read model's bookmark row
before it reads where to resume, and every batch compares tokens inside its own transaction. A superseded
leader's commit then finds a newer token and fails whole, rows and bookmark rolled back, and its processor
retires. The other half stays open: a paused leader's batch that commits **before** the new leader is
promoted is indistinguishable from a legitimate one. So the idempotency advice stands.

A dispatcher is the one processor whose repeat no store can swallow, because the external system already
received it. Make the receiving side idempotent on the outbound event's id where you can.

## A storage without leases

The in-memory and PostgreSQL storages implement leases; in memory, a single process simply wins
everything. A storage that does not support them makes the context promote every leader-only processor on
its instance, with one warning that a second instance would duplicate the work. One instance on such a
storage is fine, two are not.

## Related

- [Run in production](/eventmodeling/how-to/run-in-production/): the builder settings, splitting front and
  batch instances, health checks and the operator's surface.
- [Elect a leader](/eventstore/how-to/elect-a-leader/): leases, step-down and fencing tokens in the
  eventstore.
- [Build an SQL read model](/eventmodeling/how-to/build-an-sql-read-model/): `updateOnce`, `insertOnce`
  and the fencing token in practice.
