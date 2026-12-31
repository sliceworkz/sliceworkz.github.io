---
title: "Javadoc"
description: "The Eventmodeling artifacts published to Maven Central, their main packages, and links to the Javadoc of each at 0.15.0."
library: eventmodeling
kind: reference
order: 7
related:
  - /eventstore/reference/javadoc/
  - /eventmodeling/reference/capabilities-by-audience/
  - /eventmodeling/reference/test-base-classes/
---

Eventmodeling 0.15.0 is published to Maven Central under the groupId `org.sliceworkz`. Every jar artifact is
published with its sources and its Javadoc, which javadoc.io serves. The framework is built on Eventstore
0.16.0; its Javadoc is listed on the [Eventstore Javadoc](/eventstore/reference/javadoc/) page.

## Artifacts

| Artifact | Packaging | Automatic module name | Javadoc |
|---|---|---|---|
| `sliceworkz-eventmodeling-bom` | `pom` | | none: a bill of materials |
| `sliceworkz-eventmodeling-api` | `jar` | `org.sliceworkz.eventmodeling` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventmodeling-api/0.15.0) |
| `sliceworkz-eventmodeling-impl` | `jar` | `org.sliceworkz.eventmodeling.impl` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventmodeling-impl/0.15.0) |
| `sliceworkz-eventmodeling-testing` | `jar` | `org.sliceworkz.eventmodeling.testing` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventmodeling-testing/0.15.0) |

The examples, the integration tests and the benchmark are not published.

## Which artifact to depend on

| Artifact | Scope | Why |
|---|---|---|
| `sliceworkz-eventmodeling-api` | `compile` | Everything application code names: the builder, commands, read models, automations, policies, translators, publishers, dispatchers, ports, rules. |
| `sliceworkz-eventmodeling-impl` | `runtime` | The implementation `BoundedContext.newBuilder(...)` finds with the `ServiceLoader`. Without it `newBuilder` throws `IllegalStateException`. |
| `sliceworkz-eventmodeling-testing` | `test` | The [test base classes](/eventmodeling/reference/test-base-classes/). It brings the implementation, the in-memory event storage, the eventstore's test harness, JUnit 5, ArchUnit, H2, the PostgreSQL driver, Testcontainers and HikariCP. |

You also need an event storage: `sliceworkz-eventstore-infra-inmem`, `sliceworkz-eventstore-infra-inmem-fs`
or `sliceworkz-eventstore-infra-postgres`.

## The BOM

`sliceworkz-eventmodeling-bom` manages the three Eventmodeling artifacts at 0.15.0 and imports
`sliceworkz-eventstore-bom` at the Eventstore version this release is built on, so the framework and the
event storage always agree.

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.sliceworkz</groupId>
            <artifactId>sliceworkz-eventmodeling-bom</artifactId>
            <version>0.15.0</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>

<dependencies>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventmodeling-api</artifactId>
    </dependency>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventmodeling-impl</artifactId>
        <scope>runtime</scope>
    </dependency>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventstore-infra-inmem</artifactId>
    </dependency>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventmodeling-testing</artifactId>
        <scope>test</scope>
    </dependency>
</dependencies>
```

## Packages of `sliceworkz-eventmodeling-api`

All under `org.sliceworkz.eventmodeling`.

| Package | Main types |
|---|---|
| `boundedcontext` | `BoundedContext`, `BoundedContextBuilder`, `FeaturesSpecification`, `AdapterBinding`, `AllCapabilities`, `ApplicationCapabilities`, `OperationsCapabilities`, `LifecycleCapability`, `HealthCapability`, `ProcessorAdminCapability`, `PrivacyCapability`, `BoundedContextEvent`, `BoundedContextListener`, `StreamAppendingBoundedContextListener`, `BoundedContextHealth`, `BoundedContextState`, `BoundedContextStreams`, `LeadershipDistribution`, `InstanceHeartbeat` |
| `commands` | `Command`, `CommandWithResult`, `CommandContext`, `CommandResult`, `DecisionModel`, `Execution`, `RetryPolicy`, `BusinessException`, `BusinessMessage` |
| `capabilities` | `BusinessCapability`, `CapabilityDeclaration`, `Audience`, `Channel` |
| `readmodels` | `ReadModel`, `ReadModelCapability`, `ReadModelStorage`, `PublishingReadModel`, `SeededReadModel`, `CachingReadModel`, `ReadModelResult`, `SelfBookmarkingProjection` |
| `readmodels.sql` | `SqlReadModelProjector`, `SqlReadModelQuery`, `SqlReadModel` |
| `aggregates` | `Aggregate`, `AggregateCapability`, `AggregateContext`, `AggregateSpecification` |
| `automation` | `Automation`, `TodoListReadModel`, `AutomationContext`, `AutomationFailureAction`, `AutomationAdminCapability`, `AutomationStatus`, `Policy`, `PolicySpecification`, `CorrelatedTodoItem`, `PartitionedTodoItem` |
| `inbound` | `Translator`, `TranslatorContext`, `InboundSpecification`, `InboundCapabilities`, `TranslationCapability` |
| `outbound` | `Publisher`, `PublisherContext`, `Dispatcher`, `OutboundSpecification`, `OutboundCapabilities` |
| `ports` | `PortMonitoring`, `PortCall`, `PortCaller`, `Consumption`, `PortUnavailableException` |
| `rules` | `BusinessRule`, `EnforcementLevel`, `Evaluation`, `RuleCheck`, `RuleViolation`, `RuleViolationException`, `Overrides`, `RuleTags` |
| `domain` | `Entity`, `EntityId` |
| `events` | `Instance`, `InstanceFactory`, `Tracing`, `TracingScope`, `Entry`, `Caller`, `ProvidedEventCapability` |
| `slices` | `FeatureSlice`, `Slice`, `SliceType`, `Aspect` |
| `snapshots` | `SnapshotStorage`, `SnapshotCapable`, `SnapshotSpecification` |
| `observability` | `BoundedContextObserver`, `Observation`, `Outcome`, `Decision` |
| `management` | `ManagementInstruction` |

## Packages of the other artifacts

| Artifact | Package | Contents |
|---|---|---|
| `sliceworkz-eventmodeling-impl` | `org.sliceworkz.eventmodeling.module.*` | The implementation of the builder and the bounded context. Application code does not name these types. |
| `sliceworkz-eventmodeling-testing` | `org.sliceworkz.eventmodeling.testing` | `CommandTest`, `AggregateTest`, `LiveModelTest`, `InboundLiveModelTest`, `OutboundLiveModelTest`, `CachingReadModelTest`, `AutomationTest`, `PolicyTest`, `TranslatorTest`, `PublisherTest`, `DispatcherTest`, `EvaluationAssertions`, `AbstractBoundedContextArchUnitTest`, `RecordingBoundedContextObserver` |
| `sliceworkz-eventmodeling-testing` | `org.sliceworkz.eventmodeling.testing.sql` | `SqlReadModelTest` |

## Source

The source of the release is tagged `v0.15.0` at
[github.com/sliceworkz/eventmodeling](https://github.com/sliceworkz/eventmodeling/tree/v0.15.0).
