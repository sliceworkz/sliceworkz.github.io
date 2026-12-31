---
title: "Capabilities by audience"
description: "Every capability interface a built bounded context implements, with its methods and the kind of caller that should hold it."
library: eventmodeling
kind: reference
order: 2
related:
  - /eventmodeling/concepts/who-may-do-what/
  - /eventmodeling/reference/bounded-context-builder/
  - /eventmodeling/reference/health-checks-and-system-properties/
---

A built bounded context implements `AllCapabilities<D,I,O>`, which is a composition of narrower interfaces,
one per kind of caller. Narrowing a reference costs nothing: a context already is every one of them, so
`ApplicationCapabilities<BankingEvent> app = banking;` compiles without a cast. This page lists each
interface with its methods, as of eventmodeling 0.15.0. Why the surface is split this way is in
[Who may do what](/eventmodeling/concepts/who-may-do-what/).

`D`, `I` and `O` stand for the context's domain, inbound and outbound event types.

## How the interfaces compose

```text
BoundedContext<D,I,O>
 └─ AllCapabilities<D,I,O>
     ├─ ApplicationCapabilities<D>
     │   ├─ CommandExecutionCapability<D>
     │   ├─ CommandEvaluationCapability<D>
     │   ├─ ReadModelCapability<D>
     │   └─ AggregateCapability<D>
     ├─ InboundStreamCapability<I>      inbound()  → InboundCapabilities<I>
     │                                                ├─ TranslationCapability<I>
     │                                                └─ ReadModelCapability<I>
     ├─ OutboundStreamCapability<O>     outbound() → OutboundCapabilities<O>
     │                                                └─ ReadModelCapability<O>
     ├─ OperationsCapabilities
     │   ├─ AutomationAdminCapability
     │   ├─ ProcessorAdminCapability
     │   └─ HealthCapability
     ├─ ProvidedEventCapability<D>
     ├─ PrivacyCapability
     ├─ LifecycleCapability
     ├─ PortsCapability
     └─ FeatureSliceCapabilities
```

`BoundedContext` itself adds `String name()`.

## Who holds what

| Audience | Hold | Examples |
|---|---|---|
| Code driving the domain | `ApplicationCapabilities<D>` | a REST controller, a scheduled job, a message handler that executes commands |
| The inbound edge | `TranslationCapability<I>`, from `inbound()` | a webhook, a message consumer feeding external events in |
| A reader of what came in or went out | `ReadModelCapability<I>` from `inbound()`, `ReadModelCapability<O>` from `outbound()` | a screen or report over the edge streams |
| An operator's tooling | `OperationsCapabilities`, or one of its three parts | an admin endpoint; a health endpoint holds only `HealthCapability` |
| An erasure request | `PrivacyCapability` | the handler of a right-to-be-forgotten request |
| Facts settled outside the context | `ProvidedEventCapability<D>` | an import, a migration, a CRUD front end |
| The owner | the context interface itself | whatever called `build()`: lifecycle, ports, slice inventory |

The reference type is a boundary of discipline. The object behind it is still the whole context, and a
cast reaches everything.

## Application capabilities

### `CommandExecutionCapability<D>` (package `org.sliceworkz.eventmodeling.commands`)

| Method | Meaning |
|---|---|
| `Optional<EventReference> execute(Command<D> command)` | Executes once, without an idempotency key: `execute(command, Execution.ONCE)`. Answers the reference of the last event appended, empty when nothing was appended. |
| `Optional<EventReference> execute(Command<D> command, Execution execution)` | Executes as `execution` says: `Execution.retrying()`, `Execution.retrying(RetryPolicy)`, `Execution.idempotent(key)`, and the withers `withRetry(...)` / `withIdempotencyKey(...)`. A retry catches only `OptimisticLockingException`. |
| `<R> CommandExecutionResult<R> execute(CommandWithResult<D,R> command)` | Executes a command that answers a value, once. |
| `<R> CommandExecutionResult<R> execute(CommandWithResult<D,R> command, Execution execution)` | The same, as `execution` says. |

### `CommandEvaluationCapability<D>`

| Method | Meaning |
|---|---|
| `Evaluation evaluate(Command<D> command)` | Runs the command, judges its business rules, appends nothing. For the actor of the bound `TracingScope`. |
| `Evaluation evaluate(CommandWithResult<D,?> command)` | The same for a command with a result. |

### `ReadModelCapability<E>` (package `org.sliceworkz.eventmodeling.readmodels`)

| Method | Meaning |
|---|---|
| `<R extends ReadModel<? extends E>> R read(Class<R> readModelClass, Object... params)` | Projects a live read model, constructed with the constructor that fits `params`, or answers the registered instance of an eventually consistent read model when called without parameters. A `Tracing` among the parameters is refused; bind one with `TracingScope` instead. |

The same interface is used three times: the context is a `ReadModelCapability<D>`, `inbound()` hands out a
`ReadModelCapability<I>` and `outbound()` a `ReadModelCapability<O>`.

### `AggregateCapability<D>` (package `org.sliceworkz.eventmodeling.aggregates`)

| Method | Meaning |
|---|---|
| `<T extends Aggregate<D>> T aggregate(Class<T> aggregateClass, Tags identity)` | Loads the aggregate with this identity. |

## The edge streams

### `InboundStreamCapability<I>` and `InboundCapabilities<I>` (package `org.sliceworkz.eventmodeling.inbound`)

`inbound()` answers an `InboundCapabilities<I>`, which is a `TranslationCapability<I>` and a
`ReadModelCapability<I>`. The owner narrows it for its two audiences:
`TranslationCapability<I> edge = banking.inbound();`.

### `TranslationCapability<I>`

| Method | Meaning |
|---|---|
| `void incoming(I event)` | Appends the inbound event to the inbound stream. Matching translators run asynchronously, from their bookmarks. |
| `void incoming(I event, String idempotencyKey)` | The same, with an idempotency key: a repeat with the same key is not stored again. |
| `List<EventReference> translate(I event)` | Runs every matching translator synchronously on the calling thread, stores nothing on the inbound stream, and answers the references of the domain events raised. Throws `NoTranslatorRegisteredException` when no translator matches. |

### `OutboundStreamCapability<O>` and `OutboundCapabilities<O>` (package `org.sliceworkz.eventmodeling.outbound`)

`outbound()` answers an `OutboundCapabilities<O>`, which is a `ReadModelCapability<O>` and nothing more:
only a publisher writes the outbound stream.

## Operations capabilities

`OperationsCapabilities` is `AutomationAdminCapability`, `ProcessorAdminCapability` and `HealthCapability`
together. Every method acts on the instance it is called on. To reach other instances, use the management
stream; see
[Monitoring events and management instructions](/eventmodeling/reference/monitoring-events-and-management-instructions/).

### `AutomationAdminCapability` (package `org.sliceworkz.eventmodeling.automation`)

| Method | Meaning |
|---|---|
| `List<AutomationStatus> automations()` | One status per automation (per partition, for a partitioned automation) on this instance. |
| `boolean restartAutomation(String automation)` | Starts a stopped automation again. `false` when it was already running; `IllegalArgumentException` naming the known ids for an unknown one. |
| `boolean stopAutomation(String automation)` | Stops a running automation after the item in hand. It hands its lease back, so another instance takes over. Reported as `AutomationStopped` with reason `OPERATOR`. |

`AutomationStatus` fields:

| Field | Meaning |
|---|---|
| `automation` | Its id. |
| `automationClass` | Its class name. |
| `running` | Whether it would process if elected. |
| `leader` | Whether it holds the lease on this instance. |
| `itemsFailed` | Items that failed since it started on this instance. |
| `consecutiveFailedBatches` | Batches in a row that failed and handled nothing; resets on progress. |
| `lastFailure` | The latest failure, a `BoundedContextEvent.Failure`. |
| `stoppedBy` | The failure that stopped it, `null` when it was not stopped by a failure. |
| `partition`, `partitions` | Which partition this status is for, and how many there are. |
| `conflictingLayouts` | Other partition counts seen running for the same automation. |

### `ProcessorAdminCapability`

Covers the projector-driven processors. `ProcessorKind` values: `READ_MODEL`, `INBOUND_READ_MODEL`,
`OUTBOUND_READ_MODEL`, `TRANSLATOR`, `DISPATCHER`, `PUBLISHER`, `POLICY`. Names are unique per kind.

| Method | Meaning |
|---|---|
| `List<ProcessorStatus> processors()` | One status per processor on this instance. |
| `boolean restartProcessor(ProcessorKind kind, String name)` | Starts a stopped processor again. `false` when already running; `IllegalArgumentException` naming the known names otherwise. |
| `boolean stopProcessor(ProcessorKind kind, String name)` | Stops a processor; a leader-only one hands its lease back. Its position is kept. Reported as the kind's `...Stopped` event with reason `OPERATOR`. |
| `boolean skipStalledEvent(ProcessorKind kind, String name, EventId event)` | Moves a stalled policy past the event it is stalled on, at once. Only `POLICY` and only that event; any other kind is `IllegalArgumentException`. Reported as `PolicyEventSkipped` with reason `OPERATOR`. |

`ProcessorStatus` fields: `kind`, `name`, `componentClass`, `storage`, `running`, `leader`,
`consecutiveFailedRuns`, `lastFailure`, `stoppedBy`.

### `HealthCapability`

| Method | Meaning |
|---|---|
| `BoundedContextState state()` | The lifecycle state, read locally: `BUILT`, `STARTING`, `RUNNING`, `STOPPED`, `TERMINATED`. |
| `BoundedContextHealth health()` | `health(EventStorage.DEFAULT_HEALTH_TIMEOUT)`, 2 seconds. |
| `BoundedContextHealth health(Duration timeout)` | The storage's report and the framework's checks, within `timeout`. A timeout that is not positive is `IllegalArgumentException`. Never throws on account of the context, is not cached and is not observed. |

The checks are listed in
[Health checks and system properties](/eventmodeling/reference/health-checks-and-system-properties/).

## Privacy and provided events

### `PrivacyCapability`

| Method | Meaning |
|---|---|
| `SubjectErasureReport erase(String subjectType, String subjectId, ErasureReason reason)` | Destroys every key of the data subject, in every category. The request to forget a person. |
| `ErasureReport eraseCategory(DataSubject subject, ErasureReason reason)` | Destroys the keys of one category of the subject only. |

Read models keep their own copies; rebuild the ones that hold personal data. See
[Erase a person's data](/eventmodeling/how-to/erase-a-persons-data/).

### `ProvidedEventCapability<D>` (package `org.sliceworkz.eventmodeling.events`)

| Method | Meaning |
|---|---|
| `Optional<EventReference> event(D event)` | Appends a domain event with no decision model read and no consistency check. |
| `Optional<EventReference> event(EphemeralEvent<? extends D> event)` | The same, with tags and an idempotency key: `EphemeralEvent.of(data, tags).withIdempotencyKey(key)`. A repeated key answers empty. |

It is not part of `ApplicationCapabilities` because nothing checks an invariant on this path. Automations
and translators reach it through their own contexts.

## Owner capabilities

| Interface | Method | Meaning |
|---|---|---|
| `LifecycleCapability` | `void start()` | Starts the context and waits until every `EPHEMERAL` read model is projected (or the wait times out). Idempotent on a running context. |
| | `CompletableFuture<Void> startInBackground()` | Starts the context, returns in state `STARTING`, and completes the future when it reaches `RUNNING`. |
| | `void stop()` | Parks every processor and releases leases; `start()` brings it back. |
| | `void terminate()` | Stops for good and closes the store the context built. The storage is left open. |
| `PortsCapability` | `<T> T port(Class<T> portType)` | The adapter bound to a port, with the default qualification. |
| | `<T> T port(Class<T> portType, String qualification)` | The adapter bound under a qualification. |
| `FeatureSliceCapabilities` | `<T> List<T> getDeployedFeatureSlices()` | The slice instances this context deployed. |
| | `<T> List<T> getUndeployedFeatureSlices()` | The slices found by the scan but refused by `features().filter(...)`. |
| | `List<BusinessCapability> businessCapabilities()` | What the slices configured on this instance offer outside the application's own screens, ordered by id. |
| | `Optional<BusinessCapability> businessCapabilityOf(Class<?> component)` | The capability of the slice in that component's own package, for an endpoint's or a tool's class. Empty when that slice declared none, or there is no slice in the package. |

## Component contexts

The framework hands components narrower contexts of their own. They are not held by application code.

| Interface | Given to | Extends or declares |
|---|---|---|
| `AutomationContext<D>` | an automation's `handle` and `onFailure` | `CommandExecutionCapability<D>`, `ProvidedEventCapability<D>` |
| `TranslatorContext<I,D>` | a translator's `translate` | `ProvidedEventCapability<D>`, `CommandExecutionCapability<D>` |
| `PublisherContext<D,O>` | a publisher's `publish` | `readAsOfEvent(Class, Object...)`, `readAsOf(EventReference, Class, Object...)`, `readLatest(Class, Object...)`, `publish(O event, Tags tags)` |
| `CommandContext<D,D>` | a command's `execute` | `read`, `decisionModels(...)`, `noDecisionModels()`, `actor()`, `check(...)`, `ruleViolations()`, `justifies(...)`, `enforces(...)` |
| `AggregateContext<D>` | an aggregate | `identity()`, `raiseEvent(...)`, `raiseEvents(...)`, `eventAppender()`, `updateFromStream()` |

## Outside `AllCapabilities`

`UnboundedReadModelCapability<D>` declares `readUnbounded(Class<R>, Object...)`, a read across every
stream in the store regardless of context boundaries. It is meant for monitoring tools. An ordinary context
does not carry it; a context interface that names it beside `BoundedContext` gets it, because the handle
`build()` returns is a proxy over exactly the interface it was built for.

```java
interface Monitoring extends BoundedContext<MonitoringEvent, Void, Void>,
                             UnboundedReadModelCapability<MonitoringEvent> { }
```
