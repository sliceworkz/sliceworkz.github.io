---
title: "Monitoring events and management instructions"
description: "Every BoundedContextEvent with its fields and the moment it is emitted, and every ManagementInstruction with its Target and the outcomes an instance answers with."
library: eventmodeling
kind: reference
order: 4
related:
  - /eventmodeling/how-to/observe-a-bounded-context/
  - /eventmodeling/how-to/run-in-production/
  - /eventmodeling/reference/bounded-context-builder/
  - /eventmodeling/reference/capabilities-by-audience/
---

A bounded context reports what happens inside it as `BoundedContextEvent`s to the listener registered with
`builder.listener(...)`, and takes operator instructions as `ManagementInstruction`s from the stream
registered with `builder.management(...)`. This page lists both, as of eventmodeling 0.15.0. The events are
records nested in `org.sliceworkz.eventmodeling.boundedcontext.BoundedContextEvent`; the instructions are
records nested in `org.sliceworkz.eventmodeling.management.ManagementInstruction`.

With no listener registered, no event is produced. Every event the context emits carries the instance tags
(`x-instance-*`) and the tracing tags of the operation it reports on, including `x-correlation-id`.

## Conventions

- `boundedContext` is the context's name.
- `slice` is the `FeatureSlice` descriptor of the slice the component belongs to (see
  [Slice types and members](/eventmodeling/reference/slice-types-and-members/)), resolved by package
  convention; `null` when the component is in no known slice.
- Every duration is a `long` in microseconds, measured on a monotonic clock.
- `stream` on a read model event is `inbound` or `outbound` for a read model over that stream, `null` for
  the domain stream.
- A processor's `...Stopped` event is not emitted at shutdown: `BoundedContextStopping` covers every
  processor at once. A `...Stopped` event therefore means a processor stopped while its context is up.
- Every record ignores properties it does not know, and a field a stored event does not carry reads back as
  `null`, an empty collection, `0` or `false`. A monitoring stream can therefore be read by a reader of
  another version than the writer.

## Shared value records

| Record | Fields |
|---|---|
| `Metrics` | `long durationMicros`, `long queriesDone`, `long eventsStreamed`, `long eventsHandled`, `EventReference until` |
| `Failure` | `String type` (fully qualified exception class), `String message`, `String stackTrace`. `Failure.of(Throwable)` renders one. |
| `PortBinding` | `String port`, `String portType`, `String qualification`, `String adapter`, `boolean monitored`, `String monitoring`, `Set<String> summarizedMethods`, `Set<String> slices` |
| `ShreddableValueSettings` | `boolean shredding`, `String placement` (the storage's `ShreddableValuePlacement` by name) |
| `CacheSettings` | `int maxEntries`, `Long expireAfterAccessMillis`, `long reportEveryMillis`, `boolean reportsEachRead` |

## Lifecycle

| Event | Fields | Emitted |
|---|---|---|
| `BoundedContextStarting` | `boundedContext`, `logical`, `physical`, `process`, `Set<FeatureSlice> enabledFeatures`, `Set<FeatureSlice> disabledFeatures`, `Set<Aspect> aspects`, `List<BusinessRule> businessRules`, `List<PortBinding> ports`, `ShreddableValueSettings shreddableValues`, `String applicationVersion`, `List<BusinessCapability> businessCapabilities` | When `start()` begins, before any slice is started. Announces the deployed and undeployed slices, the aspects this instance runs, the declared rulebook, every port binding, the shredding setting, the application version (`null` when not set) and what the slices offer outside the application. |
| `BoundedContextStarted` | `boundedContext`, `logical`, `physical`, `process`, `long startupDurationMicros` | When the start is over: processors running and in-memory read models projected, or their wait timed out. Not emitted for a start cut short by `stop()` or `terminate()`. |
| `BoundedContextStopping` | `boundedContext`, `logical`, `physical`, `process`, `boolean restartable` | When `stop()` (`restartable = true`) or `terminate()` (`false`) begins. |
| `BoundedContextStopped` | `boundedContext`, `logical`, `physical`, `process`, `boolean restartable` | When the modules and processor threads have stopped. |

## Commands, models and aggregates

| Event | Fields | Emitted |
|---|---|---|
| `CommandExecuted` | `boundedContext`, `command`, `List<EventReference> raisedEvents`, `Metrics metrics`, `slice` | After a command's events were appended. |
| `CommandFailedOnOptimisticLocking` | `boundedContext`, `command`, `EventReference expectedLastEvent`, `metrics`, `slice` | After an append conflicted: a matching event was appended after the command's boundary. One per conflicted attempt of a retrying execution. |
| `CommandRejected` | `boundedContext`, `command`, `String reason`, `metrics`, `slice`, `List<RuleJudgement> ruleJudgements`, `BusinessMessage businessMessage` | After the command threw a `BusinessException`, a `RuleViolationException` included. `ruleJudgements` is empty for a `BusinessException` the command threw itself. `businessMessage` is the reason as a front end words it, `null` for plain text and for a rejection on the rules, whose judgements carry their own. Personal data in a message is left out. Nothing was stored. |
| `CommandFailed` | `boundedContext`, `command`, `Failure failure`, `metrics`, `slice` | After the command threw anything else, including a `BusinessException` thrown from inside a decision model. |
| `DecisionModelProjected` | `boundedContext`, `String decisionModel`, `metrics`, `slice` | For each decision model of a command, before its `CommandExecuted`. |
| `LiveModelProjected` | `boundedContext`, `String readModel`, `metrics`, `EventReference seededAt`, `slice`, `stream` | After a live read model was projected for a read. `seededAt` is where the projection started (a seed's base or a snapshot), `null` for a full replay. |
| `AggregateLoaded` | `boundedContext`, `String aggregate`, `metrics`, `slice` | After an aggregate was loaded. |

## Eventually consistent read models

| Event | Fields | Emitted |
|---|---|---|
| `ReadModelProjectorStarted` | `boundedContext`, `readModel`, `String readModelType`, `slice`, `stream`, `CacheSettings cache` | Once per read model when its processor starts, on every instance running it. `readModelType` is the storage class. `cache` is set for a `CachingReadModel`, `null` otherwise. |
| `EventuallyConsistentReadModelUpdated` | `boundedContext`, `readModel`, `readModelType`, `metrics`, `slice`, `stream` | After a catch-up that handled at least one event. Silence means caught up as often as anything else. |
| `ReadModelProjectorFailed` | `boundedContext`, `readModel`, `readModelType`, `failure`, `EventReference failedAt`, `int consecutiveFailedRuns`, `slice`, `stream` | Once per failed retry round of a projector that keeps running and retrying with backoff. |
| `ReadModelProjectorStopped` | `boundedContext`, `readModel`, `readModelType`, `failure`, `failedAt`, `slice`, `ProcessorStopReason reason`, `stream` | When the projector retired on a permanent failure (`FAILURE`) or an operator stopped it (`OPERATOR`, no `failure`). |
| `CachedReadModelSummarized` | `boundedContext`, `readModel`, `Instant windowStart`, `Instant windowEnd`, `long hits`, `long loads`, `long sharedLoads`, `long eventsLoaded`, `long eventsCaughtUp`, `long loadMicros`, `long evictions`, `long expirations`, `long failedUpdates`, `int size`, `int maxEntries`, `boolean halted`, `slice`, `stream` | At the end of each wall-clock-aligned window in which a `CachingReadModel` did anything, and for the partial window at stop. |
| `CachedReadModelRead` | `boundedContext`, `readModel`, `String key`, `String answer`, `long durationMicros`, `long eventsStreamed`, `long eventsHandled`, `long eventsCaughtUp`, `boolean held`, `EventReference upTo`, `slice`, `stream` | For each read of a `CachingReadModel` whose policy reports each read, on the reader's thread. |

## Translators, dispatchers and publishers

| Event | Fields | Emitted |
|---|---|---|
| `TranslatorStarted` | `boundedContext`, `String translator`, `slice` | When the translator's processor starts: at context start and on restart. |
| `TranslatorFailed` | `boundedContext`, `translator`, `failure`, `failedAt`, `consecutiveFailedRuns`, `slice` | Once per failed retry round. No inbound event is skipped. |
| `TranslatorStopped` | `boundedContext`, `translator`, `failure`, `failedAt`, `slice`, `reason` | When it retired on a permanent failure or an operator stopped it. |
| `DispatcherStarted` | `boundedContext`, `String dispatcher`, `slice` | When the dispatcher's processor starts. |
| `DispatcherFailed` | `boundedContext`, `dispatcher`, `failure`, `failedAt`, `consecutiveFailedRuns`, `slice` | Once per failed retry round. No outbound event is skipped. |
| `DispatcherStopped` | `boundedContext`, `dispatcher`, `failure`, `failedAt`, `slice`, `reason` | When it retired or was stopped. The outbound events stay behind its bookmark. |
| `DispatcherProcessed` | `boundedContext`, `dispatcher`, `metrics`, `slice` | After a run that sent at least one outbound event. |
| `PublisherStarted` | `boundedContext`, `String publisher`, `slice` | When the publisher's processor starts, on an instance running automations. |
| `PublisherFailed` | `boundedContext`, `publisher`, `failure`, `failedAt`, `consecutiveFailedRuns`, `slice` | Once per failed retry round. No domain event is skipped. |
| `PublisherStopped` | `boundedContext`, `publisher`, `failure`, `failedAt`, `slice`, `reason` | When it retired or was stopped. |
| `PublisherProcessed` | `boundedContext`, `publisher`, `metrics`, `slice` | After a run that mapped at least one domain event onto the outbound stream. |

## Policies

| Event | Fields | Emitted |
|---|---|---|
| `PolicyStarted` | `boundedContext`, `String policy`, `PolicyStart start`, `PolicyRejectionHandling onRejection`, `slice` | When the policy's processor starts, on an instance running automations. Carries both registration choices. |
| `PolicyFailed` | `boundedContext`, `policy`, `failure`, `failedAt`, `consecutiveFailedRuns`, `slice` | Once per failed retry round while the policy is stalled on `failedAt`. A rejection of a policy registered `stallOnRejection()` is reported here. |
| `PolicyStopped` | `boundedContext`, `policy`, `failure`, `failedAt`, `slice`, `reason` | When it retired or was stopped. |
| `PolicyProcessed` | `boundedContext`, `policy`, `metrics`, `slice` | After a run that reacted to at least one event. |
| `PolicyEventSkipped` | `boundedContext`, `policy`, `EventReference event`, `PolicySkipReason reason`, `String rejection`, `slice` | When the policy moved past an event without reacting: `REJECTED` (a rejection under `skipRejections()`, with its message) or `OPERATOR` (an operator's skip, `rejection` is `null`). |

## Automations

| Event | Fields | Emitted |
|---|---|---|
| `AutomationStarted` | `boundedContext`, `String automation`, `AutomationStartReason reason`, `slice` | When the automation begins processing: `BOUNDED_CONTEXT_START` or `RESTART`. |
| `AutomationProcessed` | `boundedContext`, `automation`, `metrics`, `slice` | After a batch of to-do items. |
| `AutomationFailed` | `boundedContext`, `automation`, `failure`, `int consecutiveFailedBatches`, `long itemsFailed`, `slice` | Once per batch that failed and handled nothing. Never per failed item. |
| `AutomationStopped` | `boundedContext`, `automation`, `failure`, `slice`, `ProcessorStopReason reason` | When the automation stopped itself through `STOP_AUTOMATION` (`FAILURE`) or an operator stopped it (`OPERATOR`). |
| `AutomationLayoutConflictDetected` | `boundedContext`, `automation`, `int partitions`, `List<Integer> otherLayouts`, `slice` | When a live lease of the same automation under another partition count is seen, and again when that set changes. |
| `AutomationLayoutConflictResolved` | `boundedContext`, `automation`, `partitions`, `slice` | When no other layout is seen any more. |

## Leadership

| Event | Fields | Emitted |
|---|---|---|
| `LeadershipAcquired` | `boundedContext`, `String processorType`, `String processor`, `long fencingToken` | When this instance wins the lease of a leader-only processor. |
| `LeadershipReleased` | `boundedContext`, `processorType`, `processor`, `LeadershipReleaseReason reason` | When this instance gives up or finds it lost a lease while its context is up. |

`LeadershipReleaseReason`:

| Value | Meaning |
|---|---|
| `STEPPED_DOWN` | A contender with a strictly higher priority appeared; the lease was handed over after the current batch. |
| `LOST` | The storage reported another owner. |
| `RENEWAL_FAILED` | No renewal was confirmed before the deadline; the instance demoted itself. |
| `STOPPED` | The context was stopped. |
| `PROCESSOR_STOPPED` | The processor stopped itself while the context stayed up; the lease is released and not contended for until it is started again. |
| `PROCESSOR_FAILING` | The processor kept failing; the instance yielded the lease and stands out of the election for one ttl. |

## Ports

| Event | Fields | Emitted |
|---|---|---|
| `PortCalled` | `boundedContext`, `String port`, `String qualification`, `String method`, `PortCaller caller`, `long durationMicros`, `slice`, `List<Consumption> consumption` | Per call that returned, on a port monitored per call. |
| `PortCallRejected` | `boundedContext`, `port`, `qualification`, `method`, `caller`, `durationMicros`, `String exceptionType`, `String reason`, `slice`, `consumption` | Per call that threw a business exception, on a port monitored per call. |
| `PortCallFailed` | `boundedContext`, `port`, `qualification`, `method`, `caller`, `durationMicros`, `Failure failure`, `slice`, `boolean summarized`, `consumption` | Per call that threw anything else on a per-call port; on a summarized port, the first failure of each exception type per method and caller per window (`summarized = true`). |
| `PortCallsSummarized` | `boundedContext`, `port`, `qualification`, `method`, `caller`, `Instant windowStart`, `Instant windowEnd`, `long called`, `long rejected`, `long failed`, `long totalMicros`, `long maxMicros`, `List<Long> latencyBuckets`, `slice`, `consumption` | At the end of each wall-clock-aligned window with calls on a summarized port, per method and caller, and for the partial window at stop. `calls()` answers the sum of the three counts. |

`slice` on a port event is the caller's slice: a port belongs to no slice.

## Management answers

| Event | Fields | Emitted |
|---|---|---|
| `InstructionHandled` | `boundedContext`, `String instruction`, `String subject`, `InstructionOutcome outcome`, `String detail` | By each instance an instruction's target names, once per instruction, whatever the outcome. `instruction` is the record's simple name; `subject` is the automation id, the `kind/name` of a processor, or the context name. Tagged with the instruction's correlation id. |
| `InstanceStatusReported` | `boundedContext`, `List<AutomationStatus> automations`, `List<ProcessorStatus> processors` | In answer to `ReportStatus`. The same statuses the admin capabilities return locally. |

## Enumerations

| Enum | Values |
|---|---|
| `ProcessorStopReason` | `FAILURE` (the processor retired itself; `failure` says why), `OPERATOR` (stopped through an admin capability or an instruction; no `failure`) |
| `AutomationStartReason` | `BOUNDED_CONTEXT_START`, `RESTART` |
| `PolicySkipReason` | `REJECTED`, `OPERATOR` |
| `InstructionOutcome` | see below |

## Management instructions

An operator appends instructions to a stream; every instance subscribed to it reads them; the instances the
target names apply them through their own admin capabilities and answer with `InstructionHandled`. The
stream id both sides use is `ManagementInstruction.STREAM`, which is context `management`, purpose
`instructions`.

```java
EventStream<ManagementInstruction> instructions =
        monitoringStore.getEventStream(ManagementInstruction.STREAM, ManagementInstruction.class);

instructions.append(Event.of(
        new ManagementInstruction.StopAutomation(ManagementInstruction.Target.boundedContext("banking"),
                "ExecutePaymentAutomation"),
        Tags.none()));
```

A context reads the stream from its head at `start()`, without a bookmark. An instruction appended while an
instance is down is never seen by it, and the missing answer says so. Whoever can append to the stream
controls the processors; protect it accordingly.

| Instruction | Fields | Applied as |
|---|---|---|
| `StopAutomation` | `Target target`, `String automation` | `AutomationAdminCapability.stopAutomation(automation)` |
| `StartAutomation` | `target`, `automation` | `restartAutomation(automation)`. A running automation answers `NO_CHANGE`. |
| `StopProcessor` | `target`, `ProcessorKind kind`, `String name` | `ProcessorAdminCapability.stopProcessor(kind, name)` |
| `StartProcessor` | `target`, `kind`, `name` | `restartProcessor(kind, name)`. A running processor answers `NO_CHANGE`. |
| `SkipStalledEvent` | `target`, `kind`, `name`, `String eventId` | `skipStalledEvent(kind, name, eventId)`. The stalled instance answers `APPLIED`, the others `NO_CHANGE`. |
| `StopBoundedContext` | `target` | `stop()`: every processor parked, leases released, the context still listening for instructions. |
| `StartBoundedContext` | `target` | `start()`, which waits for the in-memory read models. A started context answers `NO_CHANGE`. |
| `ReportStatus` | `target` | Answered with `InstanceStatusReported`. |

### `Target`

`Target(String boundedContext, String logical, String physical, String process)`. Every field that is set
must match; a field that is `null` or blank matches anything.

| Factory | Addresses |
|---|---|
| `Target.any()` | every instance of every context |
| `Target.boundedContext(String boundedContext)` | every instance of one context |
| `Target.instance(String boundedContext, String logical, String physical)` | one deployed copy of a context, whatever process runs it |
| `Target.process(String boundedContext, String logical, String physical, String process)` | one process running one deployed copy |
| `Target.of(String boundedContext, String logical, String physical, String process)` | the general form |

`matches(String boundedContext, Instance instance)` answers whether a context of that name, running as that
instance, is addressed.

### `InstructionOutcome`

| Value | Meaning |
|---|---|
| `APPLIED` | Done. |
| `NO_CHANGE` | Nothing to do: already stopped, already running, already started. |
| `REJECTED` | The instruction named an automation or processor this instance does not have; `detail` names what it has. |
| `FAILED` | Applying it threw; `detail` carries the message. One failed instruction does not end the subscription. |

## Instance heartbeat

`StreamAppendingBoundedContextListener` also places a heartbeat per context: a read position at the
monitoring stream's head, under the reader `InstanceHeartbeat.reader(context, logical, physical)`, every
`InstanceHeartbeat.DEFAULT_INTERVAL` (30 seconds) from `BoundedContextStarting` until termination, which
removes it. A beat older than `InstanceHeartbeat.MISSED_BEATS_BEFORE_UNRESPONSIVE` (3) intervals belongs to
a process presumed gone. `InstanceHeartbeat.of(Bookmark)` reads one back. Pass `Duration.ZERO` as the
listener's second constructor argument to turn it off.
