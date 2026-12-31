---
title: "Commands and the consistency boundary"
description: "Why a command decides on decision models, what the framework checks when it appends, how a command can fail and what each failure means, and when an aggregate is the better shape."
library: eventmodeling
kind: concept
order: 2
related:
  - /eventmodeling/how-to/write-a-command/
  - /eventmodeling/how-to/retry-a-command-on-a-conflict/
  - /eventstore/concepts/dcb-and-aggregates/
---

A command is the write side of a *state change* slice: it reads the history it needs, decides, and raises
domain events. This page explains what the framework does around that decision, above all the
consistency boundary that keeps it safe when other writers append at the same time, and why the pieces
are shaped the way they are. The practical side, with the code, is
[Write a command](/eventmodeling/how-to/write-a-command/).

## Select, check, raise

Every command that decides has the same three steps:

1. **Select decision models**: small projections the command builds for this one execution, each naming
   the events it decides on.
2. **Check**: reject what history says is not allowed, with a `BusinessException`.
3. **Raise**: the events the decision produced, appended together after the command returns.

The steps are fixed because the first one does more than read. `context.decisionModels(...)` projects the
models **and** records exactly what was read. That record becomes the condition the append is checked
against. A command that reads history any other way decides on facts nobody will check.

That is also why a command never decides on a read model. `context.read(...)` exists for lookups the raised
events do not depend on, but a read model read there is outside the boundary: an event it was projected
from can be superseded between the read and the append, and the append still succeeds. The rule of thumb is
**read models are for screens and integrations, decision models are for commands.**

A command whose decision depends on no earlier fact (opening an account with a fresh id) says so with
`noDecisionModels()`: nothing is read and the append is not guarded. A command that calls neither method
has nowhere to raise events, so it appends nothing. Treating that as success rather than an error is
deliberate: a command that reads, finds nothing to do and returns has a fully determined outcome.

## The consistency boundary

This is the [Dynamic Consistency Boundary](https://dcb.events/) of the eventstore, applied for you:

1. **The head of the domain stream is taken first**, before any model is read.
2. **Every model read is bounded at that head**, so all of them see the same moment however many reads
   the command makes.
3. **The raised events are appended with that head as the expected position**, and with a condition that
   is the **union of every filter a model was read with**: each model's `eventFilter()`, and the
   `initQuery()` filter of a model using a savepoint.
4. **If an event matching that condition was appended after the head, the append fails** with an
   `OptimisticLockingException`, and nothing is stored.

So the check at append time asks again exactly the question the command decided on. A deposit landing on
the account between the read and the append conflicts. A deposit on another account does not.

### Why the head is taken first

A command reads more than once whenever it has several decision models, or one with a savepoint, and
nothing makes a group of reads atomic. Taken first and shared by every read, the head puts any event that
lands between two reads *after* the expected position for all of them, so the check sees it. A position
taken from one read would belong to that read alone and leave a window open for the others.

It also keeps the check cheap. On PostgreSQL the check walks the events appended after the expected
position. Pinned at the head, that is only what arrived while the command ran, not everything the context
appended since the entity last changed (see
[Stream design and performance](/eventstore/concepts/stream-design-and-performance/)). Taking the head
costs one index lookup and reads no payload, so it cannot fail on an unreadable event at the end of the
stream.

### Why the savepoint read is part of the condition

A model with a savepoint decides on two reads: "the newest month closing is March" and "these are the
movements after it". Both are facts the command relies on, often stamped into the events it raises. The
savepoint pattern asks the two reads to name **different** event types, so the types most able to
invalidate the decision are exactly the ones the forward filter leaves out. Locking on the forward filter
alone would admit a `MonthClosed` that landed after the read, silently. The framework therefore locks on
both, whether or not a savepoint was found.

The alternative, asking each model to add its savepoint types to its own filter, loses twice: forgetting it
is silent, and adding them folds the savepoint twice. There is no setting to opt out: it would be a second,
easy-to-miss way to switch the check off.

### What else follows from it

- **An empty boundary is still a boundary.** On an empty stream there is no head, and the check reads "I
  decided on nothing matching". Any matching event appended meanwhile conflicts. This is what makes
  uniqueness checks work (see [Where a validation goes](/eventmodeling/concepts/where-validations-go/)).
- **The head bounds the reads, never the filters.** A model's own `after` and `until` bounds say what is
  relevant, so they go into the condition as they are, and the eventstore drops what cannot match anything appended later:
  a model bounded on a closed period adds nothing to the check.
- **Several models share their reads.** Each savepoint is read on its own first. The forward reads are then
  merged into one where they can be: each model's filter narrowed to the events after its savepoint, the
  filters united, every event handed to each model whose filter matches it. Each model still sees exactly
  what its own read would have returned, with fewer round trips.
- **Contention follows the filters.** Two commands conflict only when one appends what the other read. A
  filter wider than the decision needs (every withdrawal instead of this account's) makes unrelated
  commands conflict.

## Three ways a command fails

| Exception | Thrown | Means | Retry? |
|---|---|---|---|
| `IllegalArgumentException` | by the command's constructor, before any read | the request is malformed | never |
| `BusinessException` | by the command, after projecting | history says no | never: the answer *is* no |
| `OptimisticLockingException` | by the append | new relevant facts appeared since the decision | yes: execute again, which reads and decides again |

All three reach the caller unchanged. A business rule rejected by the kernel throws a
`RuleViolationException`, which *is* a `BusinessException`, so the same holds for it.

The split between the second and the rest matters beyond the caller. The kernel recognises a rejection by
the exception the command threw and reports it as `CommandRejected`, with the reason and no stack trace. Any
other exception is `CommandFailed`, with type, message and stack trace. A rule thrown as an
`IllegalStateException` cannot be told apart from a bug, and monitoring that alerts on failures would page
someone for every customer with insufficient funds. Alert on `CommandFailed`; chart `CommandRejected` by
command and reason.

| Event | Outcome |
|---|---|
| `CommandExecuted` | appended (or nothing to append); carries the references of the raised events |
| `CommandRejected` | a `BusinessException`: the reason and, on business rules, the judgements |
| `CommandFailedOnOptimisticLocking` | a conflict; carries the expected position |
| `CommandFailed` | anything else |

A rejection is recognised only when the command itself threw it. A `BusinessException` thrown from inside a
decision model's `when` arrives wrapped by the projector and is reported as a failure, on purpose: a rule
judged while history is being read is a rule in the wrong place. Decision models fold; commands judge.

## Why a conflict is retried by executing again

A conflict means the decision was made on facts that have since changed. The only correct response
is to read them again and decide again. Retrying the append with the old decision is exactly the mistake
the check exists to prevent, and it is the natural one to make in a hand-written loop.

So the framework writes the loop once: `execute(command, Execution.retrying())` builds a fresh context per
attempt and re-projects every decision model. Only `OptimisticLockingException` is retried. A retry that
ends in a `BusinessException` is the loop working: on the new facts, the answer became no. There is no
delay between attempts, because a conflict is cleared by reading, not by waiting; a boundary that keeps
conflicting is a hot boundary to widen or spread over entities.

How an execution is retried and keyed is one value, an `Execution`, passed beside the command, the way an
`EventQuery` says how a filter is read. The alternative, an `executeWithRetry` beside `execute` with an
overload per combination of key and policy, spread one choice over two method names and many signatures.
[Retry a command on a conflict](/eventmodeling/how-to/retry-a-command-on-a-conflict/) has the details.

## Why an idempotency key becomes a key per event

A caller that may send a request twice gives it an idempotency key, and the store swallows a repeat. The
store holds a key **per event**, scoped to the stream, and refuses a batch that repeats one. A command
raising several events therefore turns one key into `<key>/1`, `<key>/2`, … in raise order. That buys the
store's batch rule whole: a repeat finds every derived key and is swallowed as a whole, and a re-execution
under the same key that raises a *different* set of events mixes stored keys with new ones, which the store
refuses with an `IdempotencyKeyConflictException` rather than storing half a decision.

Keying by position holds only for a command that raises the same events in the same order each time. One
whose number of events varies keys each event itself, from what the event is about.

How a command treats a caller's key (required, refused, preferred over its own, ignored) is the command's
choice, one call on its `CommandResult`. The alternative, a separate method per behaviour, hid one question
about one key behind several unrelated-looking features.

## Aggregates: the second checked write path

Decision models are the DCB way: each command picks the facts it needs, across whatever entities they
concern. The framework also supports the classic way, an **aggregate**: an object loaded for one identity
(a set of tags), holding its state, whose methods raise events. Both paths are checked; they draw the
boundary differently.

| | Decision models (DCB) | Aggregate |
|---|---|---|
| Boundary | exactly the facts this decision needs, across entities | everything tagged with one identity |
| Lifetime | built per execution | loaded per identity, may be held |
| Raising | events collected, appended once after `execute` | each `raiseEvent` appends at once |
| Contention | only on relevant facts | on any change to the identity |
| Business rules with enforcement levels, `evaluate(...)` previews | yes | no |

Decision models are the framework's primary path. A boundary drawn per decision conflicts only on facts
that matter to it, and it can span two entities (a transfer between two accounts), which an aggregate
cannot. An aggregate suits a team that already thinks in aggregates, or an entity whose rules genuinely
cover all of its history.

One rule keeps an aggregate correct when it narrows what it reads: `eventFilter(Tags identity)` decides
both what the aggregate reads **and** what its append is checked against. If the check covered every event
with the identity's tags while the read left some out, an event the aggregate never read would conflict
every append and every retry, and the aggregate could never append again. The eventstore's
[DCB and aggregates](/eventstore/concepts/dcb-and-aggregates/) discusses the trade-off at length.

## Who and in which flow

A command is executed for someone, through some channel, as part of a flow. That is a `Tracing`, and it is
**bound to the thread** for the call with `TracingScope`, never passed as an argument. An HTTP layer binds
it once per request, and every capability called on that thread picks it up. The alternative, a `Tracing`
parameter beside every capability method, doubled every overload set, and a caller passing it to one call
and not the next would split its own flow without noticing.

The kernel writes the actor, channel and correlation id as tags on every event the command appends. The
command reads the actor with `context.actor()`, which is how it decides who may override a rule. The actor is an anonymous id, never a name: a
tag is stored in the clear and cannot be erased.

## Summary

| | Use |
|---|---|
| A state change | `Command<D>`: decision models, `BusinessException.when`, `raiseEvent` |
| A caller needing what was decided | `CommandWithResult<D, R>`, answered as `CommandExecutionResult<R>` |
| History to decide on | a `DecisionModel` built inside `execute`; a savepoint `initQuery()` to bound the replay |
| No history needed | `noDecisionModels()` |
| A lookup the decision does not depend on | `context.read(...)`, outside the boundary |
| A conflict | `execute(command, Execution.retrying())` |
| The same request twice | `Execution.idempotent(key)`, the key derived from the request |
| Who and in which flow | a `Tracing` bound with `TracingScope`; `context.actor()` in the command |
| An object per identity | an `Aggregate`, loaded with `aggregate(X.class, tags)` |

The code for each row is in [Write a command](/eventmodeling/how-to/write-a-command/).
