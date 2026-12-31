---
title: "Health checks and system properties"
description: "The lifecycle states of a bounded context, every check its health report carries with what makes it DEGRADED or DOWN, and every sliceworkz.eventmodeling system property with its default."
library: eventmodeling
kind: reference
order: 5
related:
  - /eventmodeling/how-to/run-in-production/
  - /eventmodeling/reference/capabilities-by-audience/
  - /eventstore/reference/health-checks-and-observations/
  - /eventmodeling/concepts/leader-election-and-failure-handling/
---

`HealthCapability` answers how a bounded context is doing on the instance it is called on: `state()` for the
lifecycle, `health()` or `health(Duration)` for a full `BoundedContextHealth`. This page lists the states,
the checks and the system properties that tune the framework's timing, as of eventmodeling 0.15.0. The
health types `HealthCheck` and `HealthStatus` are the eventstore's; see
[Health checks and observations](/eventstore/reference/health-checks-and-observations/) for the storage's
own report.

## `BoundedContextState`

`BUILT → STARTING → RUNNING ⇄ STOPPED → TERMINATED`

| Value | Meaning |
|---|---|
| `BUILT` | Built, never started. Nothing runs. |
| `STARTING` | A start is in progress: slices wired, processors running, waiting for the in-memory read models to be projected. `start()` waits this out; `startInBackground()` returns into it. |
| `RUNNING` | Started, the in-memory read models projected (or the wait for them timed out), and neither `stop()` nor `terminate()` called since. |
| `STOPPED` | Processors parked and leases released. `start()` brings it back. |
| `TERMINATED` | The context's store closed and its threads gone, for good. |

A readiness probe waits for `RUNNING`. A liveness probe has little reason to look at the lifecycle at all.

## `BoundedContextHealth`

| Component | Type | Meaning |
|---|---|---|
| `boundedContext()` | `String` | The context's name. |
| `state()` | `BoundedContextState` | The lifecycle state when the report was made. |
| `storage()` | `StorageHealth` | The event storage's own report. |
| `checks()` | `List<HealthCheck>` | The framework's checks, below. Only the checks that apply to this instance are present. |
| `status()` | `HealthStatus` | Derived: the worst of `storage().status()` and every check. |
| `check(String name)` | `Optional<HealthCheck>` | One check by name. |

`HealthStatus` is ordered `UP < UNKNOWN < DEGRADED < DOWN`. What a status means for the application is the
caller's decision. `DEGRADED` is a context that serves while something it relies on does not work;
restarting the process fixes none of it.

`health()` waits at most `EventStorage.DEFAULT_HEALTH_TIMEOUT`, 2 seconds. `health(Duration)` takes a
positive timeout. Only the storage's report and the processor lag leave the process, and both are bounded
by that one timeout. The report never throws on account of the context, is not cached and is not observed.

## The checks

Each check's name is a constant on `BoundedContextHealth`.

| Constant | Name | Present | `UP` | `DEGRADED` | `DOWN` | `UNKNOWN` |
|---|---|---|---|---|---|---|
| `LIFECYCLE` | `lifecycle` | always | `RUNNING` | | `BUILT`, `STARTING`, `STOPPED`, `TERMINATED` | |
| `IN_MEMORY_READ_MODELS` | `inMemoryReadModels` | when the context has in-memory read models | all projected; still projecting during `STARTING` (the message names them); or any state other than `RUNNING` | the context started after the startup wait timed out and some are still catching up | | |
| `READ_MODELS` | `readModels` | when domain read model projectors run here | otherwise | see the processor rule | | |
| `INBOUND_READ_MODELS` | `inboundReadModels` | when inbound read model projectors run here | otherwise | see the processor rule | | |
| `OUTBOUND_READ_MODELS` | `outboundReadModels` | when outbound read model projectors run here | otherwise | see the processor rule | | |
| `TRANSLATORS` | `translators` | when translators run here | otherwise | see the processor rule | | |
| `DISPATCHERS` | `dispatchers` | when dispatchers run here | otherwise | see the processor rule | | |
| `PUBLISHERS` | `publishers` | when publishers run here | otherwise | see the processor rule | | |
| `POLICIES` | `policies` | when policies run here | otherwise | see the processor rule | | |
| `AUTOMATIONS` | `automations` | when automations run here | otherwise | the processor rule, or another partition layout of an automation is running in the deployment | | |
| `PROCESSOR_LAG` | `processorLag` | while `RUNNING` and projector-driven processors run here | every processor read its stream within the tolerance | a processor's oldest unread event has waited longer than `processorLagTolerance` | | the measurement timed out, failed or was interrupted |
| `LEADERSHIP` | `leadership` | always | leases answered, or the storage holds no leases (the message says a second instance would duplicate work) | while `RUNNING`, the storage has left lease requests unanswered for longer than the lease ttl | | |
| `MONITORING_LISTENER` | `monitoringListener` | when a listener is registered | its deliveries succeed | its last deliveries failed; those monitoring events are lost, the work they report is unaffected | | |

### The processor rule

The checks for read models, translators, dispatchers, publishers, policies and automations judge only a
context that is `RUNNING`; before that every processor is parked on purpose.

| A component that is | Counts as |
|---|---|
| stopped on a failure, waiting for an operator (`stoppedBy` set) | `DEGRADED`, named in the message |
| retrying after failures (consecutive failed runs or batches) | `DEGRADED`, named in the message; clears on its first success |
| stopped by an operator | `UP`, counted in the details |

Details per processor check: `total`, `running`, `leading`, `stoppedOnFailure`, `stoppedByOperator`,
`retrying`. The automations check adds `layoutConflicts` when another layout is seen.

### Which components a check is about

The in-memory read models and lag checks name the components concerned in a detail `components`
(`BoundedContextHealth.COMPONENTS`), comma-separated, while they are `DEGRADED`. Whatever relies on one
read model can tell from it whether that one is behind, or another one of the context.

### The lag measurement

The lag of a processor is the age of the first stored event after its bookmark's read position, against this
instance's clock. Read models, translators, dispatchers, publishers and policies are measured; automations
are not, since their bookmark moves only when they produce, and their to-do list's projector is measured
instead. A leader-only processor is measured only on the instance that leads it.

| Detail | Meaning |
|---|---|
| `toleranceMillis` | `processorLagTolerance`, default 1 minute |
| `behind` | processors with unread events |
| `beyondTolerance` | processors whose oldest unread event waited longer than the tolerance |
| `oldestUnreadMillis` | the longest wait among them |
| `components` | the names of the processors beyond the tolerance, comma-separated; only when the check is `DEGRADED` |

### Leadership details

`leasesSupported`, `leases` (leases this instance contends for), `held`, `unansweredForMillis`.

## System properties

The framework reads these `long` values, in milliseconds, with `Long.getLong`. Set them with `-D` on the
JVM. Each is read once: the projector properties when a processor is constructed, the read model timeout
when the read model module class loads, the layout watch interval when the context is built.

| Property | Default | Meaning |
|---|---|---|
| `sliceworkz.eventmodeling.readmodel.ephemeral.projection.timeout.ms` | `300000` (5 minutes) | How long `start()` waits for the `EPHEMERAL` read models to be projected before it continues with a warning. The context then reports `RUNNING` and `inMemoryReadModels` is `DEGRADED` until they catch up. |
| `sliceworkz.eventmodeling.projector.retry.initial.ms` | `10000` (10 seconds) | The first backoff after a failed run of a projector-driven processor (read model projector, translator, dispatcher, publisher, policy). It doubles from there. |
| `sliceworkz.eventmodeling.projector.retry.max.ms` | `300000` (5 minutes) | The ceiling of that backoff. |
| `sliceworkz.eventmodeling.automation.layout.watch.ms` | `60000` (1 minute) | How often an automation module looks for another partition layout of its automations running in the deployment. |

Other timings are set on the builder or by the components themselves:

| Setting | Default | Where |
|---|---|---|
| Lease heartbeat and ttl | 5 s, 20 s | `leadershipIntervals(heartbeat, ttl)` |
| Lease hold-back at startup | `Duration.ZERO` | `leadershipStartupHoldBack(Duration)` |
| Processor lag tolerance | 1 minute | `processorLagTolerance(Duration)` |
| Instance heartbeat | 30 s | `new StreamAppendingBoundedContextListener(stream, Duration)` |
| Automation batch size | 50 | `Automation.batchSize()` |
| Automation idle poll and failure backoff | 10 s, doubling to 5 minutes while batches fail | `Automation.idlePollInterval()`, `Automation.delayBeforeNextBatch(...)` |

The narrowing property for the test matrix, `eventstore.testing.backends`, is the eventstore's; see
[Test base classes](/eventmodeling/reference/test-base-classes/).
