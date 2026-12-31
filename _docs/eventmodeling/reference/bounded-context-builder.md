---
title: "Bounded context builder"
description: "Every method of BoundedContext.newBuilder(...) and its sub-builders, with parameters, defaults and meaning, and every check build() makes."
library: eventmodeling
kind: reference
order: 1
related:
  - /eventmodeling/concepts/bounded-contexts-and-feature-slices/
  - /eventmodeling/how-to/run-in-production/
  - /eventmodeling/reference/capabilities-by-audience/
  - /eventmodeling/reference/slice-types-and-members/
---

A bounded context is built with `BoundedContext.newBuilder(Class<C>)`, configured on the returned
`BoundedContextBuilder<C>` and produced by `build()`. This page lists every method of the builder and of
the sub-builders it hands out, as of eventmodeling 0.15.0. The types live in
`org.sliceworkz.eventmodeling.boundedcontext` unless noted.

```java
Banking banking = BoundedContext.newBuilder(Banking.class)
        .name("banking")
        .instance(InstanceFactory.determine("banking"))
        .eventStorage(storage)
        .features()
            .rootPackage(Banking.class.getPackage())
            .done()
        .build();
banking.start();
```

## `BoundedContext.newBuilder`

| Signature | `static <C extends BoundedContext<?,?,?>> BoundedContextBuilder<C> newBuilder(Class<C> contextType)` |
|---|---|
| What it does | Resolves the domain, inbound and outbound event types from the type arguments of the `EventTypes<D,I,O>` superinterface of `contextType`, finds the implementation with the `ServiceLoader`, and calls `contextType(...)` and `eventTypes(...)` on the builder it returns. |
| `IllegalArgumentException` | The three type arguments cannot be resolved to concrete classes from `contextType`. |
| `IllegalStateException` | No `BoundedContextBuilder` implementation is on the classpath. The message names the runtime dependency to add, `org.sliceworkz:sliceworkz-eventmodeling-impl`. |

A context interface extends `BoundedContext<D,I,O>` directly, for example
`interface Banking extends BoundedContext<BankingEvent, BankingInboundEvent, BankingOutboundEvent>`. Use
`Void` for a stream the context does not use.

## Identity and storage

| Method | Default | Meaning |
|---|---|---|
| `name(String name)` | required | The context's name. It names its streams (`BoundedContextStreams.domain(name)`, `.inbound(name)`, `.outbound(name)`), its bookmarks and every event it reports. `build()` throws `IllegalArgumentException("name not set")` without it. |
| `instance(Instance instance)` | required | The deployment identifier: logical name, physical name and process id. Build one with `InstanceFactory.determine(logical)` or `InstanceFactory.determine(logical, physical)`; the physical name defaults to `default`. `build()` throws `IllegalArgumentException("instance not set")` without it. |
| `eventStorage(EventStorage storage)` | required | The storage the context keeps its events in. The context builds its own `EventStore` over it and closes only that store on `terminate()`. The storage stays the caller's to close. One storage can back several contexts. |
| `contextType(Class<C>)` | set by `newBuilder` | The context interface the built proxy implements. Set it yourself only when you did not use `newBuilder`. |
| `eventTypes(Class<?> domain, Class<?> inbound, Class<?> outbound)` | set by `newBuilder` | The three root event types. |
| `legacyEventTypes(Class<?> legacyDomainEventRootType)` | none | A sealed interface over the domain events the history holds in a legacy shape, each upcast on read. See the eventstore's `@LegacyEvent` and `Upcaster`. The inbound and outbound streams take theirs on `inbound()` and `outbound()`. |
| `applicationVersion(String version)` | none | The version of the application this context runs in, announced on `BoundedContextStarting`. Stripped; `null` or blank is `IllegalArgumentException`. |

## Feature slices: `features()`

`features()` returns a `FeaturesSpecification<C>`. Close it with `done()`, which returns the builder.

| Method | Default | Meaning |
|---|---|---|
| `rootPackage(Package rootPackage)` | none | The package scanned for classes annotated `@FeatureSlice`. Without it no slice is discovered and a warning is logged. A scanned slice is deployed only when the `C` of its `Slice<C>` can accept this context's type; another context's slice is skipped. |
| `filter(Predicate<Slice<C>> filter)` | every slice | Which discovered slices this instance deploys. The ones the filter refuses are reported as undeployed on `BoundedContextStarting`. |
| `enableCommands()` / `enableCommands(boolean)` / `disableCommands()` | enabled | Whether this instance runs the command aspect: `configureCommand` and `startCommand` of every deployed slice. |
| `enableQueries()` / `enableQueries(boolean)` / `disableQueries()` | enabled | The query aspect: `configureQuery`, `startQuery`. |
| `enableAutomations()` / `enableAutomations(boolean)` / `disableAutomations()` | enabled | The automation aspect: `configureAutomation`, `startAutomation`. Automations, policies and publishers are registered here. |
| `enableProjections()` / `enableProjections(boolean)` / `disableProjections()` | enabled | The projection aspect: `configureProjection`, `startProjection`. |
| `done()` | | Returns to the builder. |

[Slice types and members](/eventmodeling/reference/slice-types-and-members/) lists the slice methods these
aspects call.

## Domain components

These registrations are wildcard-typed, so the compiler accepts a component declared over another
context's event types. `build()` checks that instead; see [What `build()` rejects](#what-build-rejects).

| Method | Returns | Meaning |
|---|---|---|
| `command(Class<?>... commandClasses)` | the builder | Declares a slice's commands so they appear in its member list from startup. Purely declarative: a command is executed by the caller either way. Call it from `configureCommand`. A class that is `null` or implements neither `Command` nor `CommandWithResult` is `IllegalArgumentException`. |
| `aggregate(Class<? extends Aggregate<?>> aggregateClass)` | `AggregateSpecification<C>` | Registers an aggregate. |
| `readmodel(Class<? extends ReadModel<?>> readModelClass)` | `LiveModelSpecification<C>` | Registers a read model projected per read, from the read's parameters. |
| `readmodel(ReadModel<?> readModel)` | `EventuallyConsistentReadModelSpecification<C>` | Registers one long-lived instance, projected in the background by a processor of its own. |
| `automation(Automation<?,?> automation)` | the builder | Registers an automation. Its to-do list is registered separately, `readmodel(todoList).eventuallyConsistent()`. |
| `policy(Policy<?> policy)` | `PolicySpecification<C>` | Registers a policy. Register it from `configureAutomation`. |
| `businessRules(BusinessRule... rules)` | the builder | Declares rules of the context's rulebook, announced on `BoundedContextStarting`. Calls accumulate. The same rule declared twice is harmless; one id declared with a different statement or enforcement level is `IllegalArgumentException`. |
| `capability()` | `CapabilityDeclaration` | Declares what the slice being configured offers outside the application's own screens. A slice that does not call it is offered to nobody. The same declaration on every call. `IllegalStateException` outside a slice's `configure...` methods. |

### `capability()` → `CapabilityDeclaration`

| Method | Meaning |
|---|---|
| `forPersons(Channel channel, Channel... andThrough)` | Offered to people, each acting as themselves, through `Channel.API`, `Channel.MCP` or both. |
| `forIntegrations(Channel channel, Channel... andThrough)` | Offered to programs linked to an organisation. `Channel.MCP` is `IllegalArgumentException`: a program uses the API. |
| `forAgents(Channel channel, Channel... andThrough)` | Offered to the AI agents of an organisation. |
| `id(String id)` | The slice's part of the capability's id, in kebab case. Default: the slice's name in kebab case. |

Offering a slice to one audience twice with different channels, or giving it two ids, is
`IllegalArgumentException`. See [Offer a slice outside the application](/eventmodeling/how-to/offer-a-slice-outside/).

### `readmodel(Class)` → `LiveModelSpecification<C>`

| Method | Meaning |
|---|---|
| `live()` | States that the read model is projected per read. Returns the builder. |
| `snapshots(SnapshotStorage<S> storage)` | Projects it per read, starting from a stored snapshot. Implies `live()`. Returns a `LiveModelSnapshotSpecification<C>`. |
| `eventuallyConsistent()` | Always throws `IllegalArgumentException`: a read model registered by class can only be live. |

Registering a `CachingReadModel` by class is `IllegalArgumentException`: it must be registered as an
instance. `snapshots(...)` on a `SeededReadModel` is `IllegalArgumentException`: it loads its own base.

### `readmodel(ReadModel)` → `EventuallyConsistentReadModelSpecification<C>`

| Method | Meaning |
|---|---|
| `eventuallyConsistent()` | States that the instance is projected in the background. Returns the builder. |
| `live()` | Always throws `IllegalArgumentException`: an instance can only be eventually consistent. |

Registering a `SeededReadModel` instance is `IllegalArgumentException`: a seeded read model is projected
per read, `readmodel(X.class).live()`.

How a read model is projected (every instance, or one elected leader) follows from its
`ReadModel.storage()`: `EPHEMERAL` (the default), `LOCAL` or `SHARED`. See
[Choosing a read model](/eventmodeling/concepts/choosing-a-read-model/).

### Snapshots: `LiveModelSnapshotSpecification<C>` and `SnapshotSpecification<C>`

`snapshots(...)` on a live read model and on `aggregate(...)` return the same set of methods.

| Method | Default | Meaning |
|---|---|---|
| `eventCountThreshold(int)` | `100` | How many events a projection must handle before a new snapshot is written. Must be above `0`. |
| `readAndWrite()` | | Read snapshots and write new ones. Returns the builder. |
| `readOnly()` | | Read snapshots, never write. Returns the builder. |
| `writeOnly()` | | Write snapshots, never read them. Returns the builder. |

`AggregateSpecification<C>` also has `done()`, which returns the builder without snapshots.

### `policy(Policy)` → `PolicySpecification<C>`

Both choices are mandatory and neither has a default.

| Step | Method | Meaning |
|---|---|---|
| 1 | `fromNowOn()` | A leader that finds no bookmark of its own records the stream head as read and reacts only to events after it. |
| 1 | `fromTheBeginning()` | A leader that finds no bookmark reacts to every matching event in the history. |
| 2 | `stallOnRejection()` | A `BusinessException` from the issued command stops the policy on that event; it retries with backoff and reports `PolicyFailed`. Returns the builder. |
| 2 | `skipRejections()` | A rejection is recorded as `PolicyEventSkipped` (reason `REJECTED`) and the policy moves on. Returns the builder. |

The choices are announced on `PolicyStarted` as `PolicyStart` (`FROM_NOW_ON`, `FROM_THE_BEGINNING`) and
`PolicyRejectionHandling` (`STALL`, `SKIP`), both in `org.sliceworkz.eventmodeling.automation`.

## The inbound stream: `inbound()`

`inbound()` returns an `InboundSpecification<C>` (package `org.sliceworkz.eventmodeling.inbound`).

| Method | Meaning |
|---|---|
| `legacyEventTypes(Class<?> legacyInboundEventRootType)` | Legacy inbound event types, upcast on read. |
| `translator(Translator<?,?> translator)` | Registers a translator instance. `null` is `IllegalArgumentException`. |
| `translator(Class<? extends Translator<?,?>> translatorClass)` | Constructs and registers a translator through its public no-argument constructor. A class without one, an abstract class, an interface, or a constructor that throws is `IllegalArgumentException` naming the class; a throwing constructor's exception is the cause. |
| `readmodel(Class<? extends ReadModel<?>>)` | A live read model over the inbound stream. Returns a `LiveModelSpecification<C>`. |
| `readmodel(ReadModel<?>)` | An eventually consistent read model over the inbound stream. Returns an `EventuallyConsistentReadModelSpecification<C>`. |
| `done()` | Returns to the builder. |

## The outbound stream: `outbound()`

`outbound()` returns an `OutboundSpecification<C>` (package `org.sliceworkz.eventmodeling.outbound`).

| Method | Meaning |
|---|---|
| `legacyEventTypes(Class<?> legacyOutboundEventRootType)` | Legacy outbound event types, upcast on read. |
| `publisher(Publisher<?,?> publisher)` | Registers a publisher, the only writer of the outbound stream. Register it from `configureAutomation`. |
| `dispatcher(Dispatcher<?> dispatcher)` | Registers a dispatcher instance. |
| `dispatcher(Class<? extends Dispatcher<?>> dispatcherClass)` | Constructs and registers a dispatcher, with the same rules as `translator(Class)`. |
| `readmodel(Class<? extends ReadModel<?>>)` | A live read model over the outbound stream. |
| `readmodel(ReadModel<?>)` | An eventually consistent read model over the outbound stream. |
| `done()` | Returns to the builder. |

## Ports: `adapter(...)`

`adapter(Object adapter)` returns an `AdapterBinding<C>`; `null` is `IllegalArgumentException`. The binding
is completed by `forPort`.

| Method | Meaning |
|---|---|
| `monitored()` | Reports every call through the port per call: `monitored(PortMonitoring.perCall())`. |
| `monitored(PortMonitoring monitoring)` | Reports calls as `monitoring` says: `PortMonitoring.perCall()`, `PortMonitoring.summarized(Duration)`, `perCall().summarizing(Duration, String... methods)`, plus `.businessExceptions(Class<? extends Throwable>...)`. A monitored port type must be an interface. |
| `forPort(Class<T> portType)` | Binds the adapter to `portType` with the default qualification. Returns the builder. |
| `forPort(Class<T> portType, String qualification)` | Binds it under a qualification, so one port type can have several adapters. Returns the builder. |

An adapter not assignable to the port type, or a second adapter for the same port and qualification, is
`IllegalArgumentException`. A slice takes a port during configuration with `builder.port(Class<T>)` or
`builder.port(Class<T>, String qualification)`; a port without an adapter is `IllegalStateException`
naming it. See [Call the outside world through ports](/eventmodeling/how-to/call-the-outside-world-through-ports/).

## Leader election

Leader-only processors are automations, policies, publishers, translators, dispatchers and the projectors
of `SHARED` read models. See
[Leader election and failure handling](/eventmodeling/concepts/leader-election-and-failure-handling/).

| Method | Default | Meaning |
|---|---|---|
| `leadershipPriority(long priority)` | `0` | A live contender with a strictly higher priority takes leases over from the current leader after it finishes its batch. Under `BALANCED` it must fit an `int`; `build()` refuses a wider value. |
| `leadershipDistribution(LeadershipDistribution)` | `BALANCED` | `BALANCED`: each lease goes to the instance that weighs most for it, a hash of the instance's logical and physical name and the lease name, so leases spread evenly and an instance restarting under the same name gets its leases back. `FIRST_COME`: whoever asked first keeps the lease. `null` is `IllegalArgumentException`. |
| `leadershipStartupHoldBack(Duration holdBack)` | `Duration.ZERO` | Under `BALANCED` only: how long a starting instance holds won leases before running their processors, so a heavier instance starting at the same time is handed them first. Zero or positive. |
| `leadershipIntervals(Duration heartbeat, Duration ttl)` | 5 s, 20 s | How often leases are renewed, and how long an unrenewed lease survives (judged on the storage's clock). The heartbeat must be positive and the ttl at least twice the heartbeat, or `IllegalArgumentException`. |

## Health

| Method | Default | Meaning |
|---|---|---|
| `processorLagTolerance(Duration tolerance)` | 1 minute | How long a projector-driven processor may leave an event unread before the `processorLag` health check reports it `DEGRADED`. Must be positive. See [Health checks and system properties](/eventmodeling/reference/health-checks-and-system-properties/). |

## Personal data

| Method | Default | Meaning |
|---|---|---|
| `shredding(ShreddingKeyStore keyStore)` | the storage's codec | Protects `Shreddable` values with the shipped AES-256-GCM codec over the given key store: `PostgresShreddingKeyStore.on(dataSource, prefix)`, `new InMemoryFsShreddingKeyStore(directory)` or `new InMemoryShreddingKeyStore()`. `null` is `IllegalArgumentException`. |
| `shredding(ShreddingCodec codec)` | the storage's codec | Protects them with a codec of your own. `null` is `IllegalArgumentException`. |

Left unset, the context's store takes the codec the storage was built with (`EventStorage.shreddingCodec()`).
A codec given here wins over the storage's. With neither, a domain event type that declares a `Shreddable`
component cannot be registered and the context fails at startup. The key store is never closed by the
context. See [Erase a person's data](/eventmodeling/how-to/erase-a-persons-data/).

## Observation, monitoring and management

| Method | Default | Meaning |
|---|---|---|
| `observer(BoundedContextObserver observer)` | `BoundedContextObserver.NOOP` | Receives the framework's operations as observations. Whatever it throws is contained. `null` is `IllegalArgumentException`. |
| `eventStoreObserver(EventStoreObserver observer)` | the storage's observer | The observer the context's own `EventStore` reports to, winning over the one the storage was built with. `null` is `IllegalArgumentException`. |
| `listener(BoundedContextListener listener)` | `BoundedContextListener.NO_OP` | Receives every `BoundedContextEvent`. With none registered, none is produced. Shipped: `new StreamAppendingBoundedContextListener(EventStream<BoundedContextEvent>)` (and a second constructor taking a heartbeat `Duration`, default 30 s, `Duration.ZERO` for none) and `new LoggingBoundedContextListener()`. `null` is `IllegalArgumentException`. |
| `management(EventStream<ManagementInstruction> instructions)` | none | Subscribes the context to operator instructions. Read from the stream head at `start()`, never bookmarked, kept while stopped, closed by `terminate()`. Hand each context a stream of its own. `null` is `IllegalArgumentException`. |

[Monitoring events and management instructions](/eventmodeling/reference/monitoring-events-and-management-instructions/)
lists the events and the instructions.

## Building

| Method | Meaning |
|---|---|
| `port(Class<T> portType)` / `port(Class<T> portType, String qualification)` | The adapter bound to a port. Called by a slice while it is configured. |
| `build()` | Produces the context, in state `BUILT`. Nothing runs until `start()` or `startInBackground()`. |

`build()` opens the context's event store and streams, configures every discovered slice for the enabled
aspects, runs its checks, then constructs the modules. If anything throws after the store is opened,
`build()` terminates what it had already constructed and closes the store it opened, in reverse order, and
rethrows the original failure with any cleanup failure attached as suppressed. The storage is left open.

## What `build()` rejects

Every rejection is an `IllegalArgumentException`. The checks marked *after the scan* run once every slice
has been configured, before any module exists; each names every offender at once.

| Check | When it fails |
|---|---|
| Instance | `instance(...)` was not called. |
| Name | `name(...)` was not called. |
| Leadership priority | `leadershipDistribution` is `BALANCED` and `leadershipPriority` lies outside the range of an `int`. |
| Components of another context (after the scan) | A read model, aggregate, automation, translator, publisher, policy or dispatcher is declared over an event type unrelated to this context's root type for its stream. A supertype or a branch of the hierarchy passes, as does a declaration that fixes no event class. |
| Read model without a mode (after the scan) | A read model registered by class without `.live()` or `.snapshots(...)`, or by instance without `.eventuallyConsistent()`. |
| Live read model that cannot be constructed (after the scan) | A class registered `.live()` is abstract, an interface, or has no constructor the framework can reach. |
| Eventually consistent read model that cannot be read forward (after the scan) | Its `eventQuery()` is `null`, reads backwards, has a limit or a `notAfter`, or it declares an `initQuery()`. A filter's own `after`/`until` bounds pass. |
| Automation without its to-do list (after the scan) | `getTodoList()` is `null`, or the to-do list is `EPHEMERAL` or `LOCAL` and no read model is registered `.eventuallyConsistent()` on the domain stream under its `readmodelName()` with the same storage class. A `SHARED` to-do list is not checked. |
| Automation that cannot be partitioned (after the scan) | `partitions()` is not a power of two from 1 to `Partition.MAX_COUNT`, or it is above 1 and the to-do item type can never implement `PartitionedTodoItem` (a record, enum, final class, or a sealed hierarchy containing one). |
| Publisher outside the automation aspect (after the scan) | A slice registered a publisher from `configureCommand`, `configureQuery` or `configureProjection`. |
| Publisher reading a read model that is not live here (after the scan) | A class in the publisher's `reads()` is not registered `.live()` on the domain stream on this instance. |
| Policy outside the automation aspect (after the scan) | A slice registered a policy from another aspect than `configureAutomation`. |
| Policy without its choices (after the scan) | Its start (`fromNowOn()` / `fromTheBeginning()`) or its rejection handling (`stallOnRejection()` / `skipRejections()`) was not chosen. |
| Business capabilities (after the scan) | A slice that called `capability()` offers it to nobody, shares its package with another slice of the context (deployed or not), or has the id of another slice. |
| Component names (while modules are built) | A read model, automation, translator, dispatcher, publisher or policy has a blank name, an anonymous or synthetic class whose name is its class name, or shares its name with another component of its kind. The name keys its bookmark. |

Rejected at the call rather than at `build()`: a `null` translator, dispatcher, publisher, policy or
adapter; a `translator(Class)` or `dispatcher(Class)` that cannot be constructed; a `CachingReadModel`
registered by class; a `SeededReadModel` registered as an instance or with `snapshots(...)`;
`eventuallyConsistent()` on a class registration and `live()` on an instance registration; a port binding
mismatch; `eventCountThreshold` of `0` or less; and the argument checks listed in the tables above.
