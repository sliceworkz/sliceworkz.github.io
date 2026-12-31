---
title: "Test base classes"
description: "Every published test base in sliceworkz-eventmodeling-testing, with what a subclass supplies, its given/when/then methods and its assertions."
library: eventmodeling
kind: reference
order: 6
related:
  - /eventmodeling/how-to/test-slices/
  - /eventmodeling/tutorials/test-a-slice-then-run-on-postgresql/
  - /eventstore/how-to/test-against-every-backend/
---

`sliceworkz-eventmodeling-testing` publishes a JUnit 5 base class per kind of component. Each builds a real
bounded context over a real event storage around every test method and drives the component with the code a
deployment runs. This page lists the bases and their methods, as of eventmodeling 0.15.0. How to use them is
in [Test slices](/eventmodeling/how-to/test-slices/). All classes are in
`org.sliceworkz.eventmodeling.testing` unless noted.

```xml
<dependency>
    <groupId>org.sliceworkz</groupId>
    <artifactId>sliceworkz-eventmodeling-testing</artifactId>
    <version>0.15.0</version>
    <scope>test</scope>
</dependency>
```

## Overview

| Base | Type parameters | Subclass supplies | Tests |
|---|---|---|---|
| `CommandTest` | `<D,I,O>` | nothing beyond the event types | a command or a command with a result |
| `AggregateTest` | `<D,I,O,A extends Aggregate<D>>` | `Class<A> getAggregateClass()` | an action on an aggregate |
| `LiveModelTest` | `<D,I,O>` | `Class<? extends ReadModel<D>> getLiveModelClass()` | a live read model over the domain stream |
| `InboundLiveModelTest` | `<D,I,O>` | `Class<? extends ReadModel<I>> getLiveModelClass()` | a live read model over the inbound stream |
| `OutboundLiveModelTest` | `<D,I,O>` | `Class<? extends ReadModel<O>> getLiveModelClass()` | a live read model over the outbound stream |
| `CachingReadModelTest` | `<D,I,O,K,S>` | `CachingReadModel<D,K,S> readModel()` | a caching read model, key by key |
| `AutomationTest` | `<T,D,I,O>` (`T` the to-do item) | `Automation<T,D> automation()` | an automation with its to-do list |
| `PolicyTest` | `<D,I,O>` | `Policy<D> policy()` | a policy and the commands it issues |
| `TranslatorTest` | `<D,I,O>` | `List<Translator<I,D>> translators()` | translators, synchronously |
| `PublisherTest` | `<D,I,O>` | `Publisher<D,O> publisher()` | a publisher |
| `DispatcherTest` | `<D,I,O>` | `Dispatcher<O> dispatcher()` | a dispatcher, against a fake external system |
| `sql.SqlReadModelTest` | `<T>` | a projector, a query, a data source, tables to drop | an SQL read model on H2 and PostgreSQL |
| `AbstractBoundedContextArchUnitTest` | none | nothing | the slice architecture of a package |
| `RecordingBoundedContextObserver` | none | not a base: an observer to pass to `builder.observer(...)` | what the framework observed |

`D`, `I` and `O` are the domain, inbound and outbound event types. The automation, policy, publisher and
dispatcher under test are never registered on the bounded context: a registered one would run on a
processor thread of its own and race the test. The bases drive them on the test thread instead, through
the same code a deployed processor runs.

## `AbstractBoundedContextTest<D,I,O>`

The base of every class above except the SQL and ArchUnit ones. It extends the eventstore's
`AbstractEventStoreTest`.

### What a subclass implements

| Method | Meaning |
|---|---|
| `Class<D> domainEventType()` | The domain event root type. |
| `Class<I> inboundEventType()` | The inbound event root type (`Void` when unused). |
| `Class<O> outboundEventType()` | The outbound event root type (`Void` when unused). |
| `void configure(BoundedContextBuilder<?> builder)` | Extra registrations. Each base implements it; override to register read models or aggregates a command needs. |

A project typically writes one abstract base per context that fixes the three event types, and extends it
per test.

### What every test gets

| Method | Meaning |
|---|---|
| `kernel()` | The bounded context under test, built in `setUp()` and terminated in `tearDown()`. |
| `eventStore()` | A store over the same storage, with the same shredding key store, for asserting on what was written. |
| `eventStorage()` | The storage (from the eventstore base). |
| `eventStreamId()`, `inboundEventStreamId()`, `outboundEventStreamId()` | The context's stream ids. |
| `domainStream()`, `inboundStream()`, `outboundStream()` | Those streams, over `eventStore()`. Protected. |
| `instance()` | The instance the context is built for. Protected. |
| `shreddingKeyStore()` | The key store the context was built with, fresh per test. Protected. |
| `createShreddingKeyStore()` | Override to supply a key store: by default the backend's own under `@ForEachBackend`, an in-memory one otherwise. Protected. |
| `createEventStorage()` | The storage of a plain `@Test`: a fresh in-memory storage. Protected. |
| `assertCompareObjects(Object expected, Object actual, String description)` | Compares two objects by their JSON rendering, honouring the markers below. |
| `assertCompareJsonString(Object expected, Object actual, String description)` | The same over JSON strings. |
| `IGNORE_ID()` | Marker for an id field: it must be present and parse as a UUID; its value is not compared. Use it through the entity: `ACCOUNT.id(IGNORE_ID())`. Static. |
| `IGNORE_TEXT()` | Marker for a field left out of the comparison. Static. |
| `IGNORE_DATE()` | Marker for a date field. Static. |

Shredding is always on, so a domain event with a `Shreddable` component needs no setup.

### Which storage a test runs on

| Annotation | Runs |
|---|---|
| `@Test` (JUnit) | once, against a fresh in-memory storage |
| `@ForEachBackend` (`org.sliceworkz.eventstore.testing`) | once per `EventStoreBackend` registered in `META-INF/services/org.sliceworkz.eventstore.testing.EventStoreBackend`, each run reported under the backend's name |

`-Deventstore.testing.backends=inmem` narrows a run to the named backends. See
[Test against every backend](/eventstore/how-to/test-against-every-backend/).

## `CommandTest<D,I,O>`

```java
given(new AccountOpened(accountId, customerId, today))
    .when(new WithdrawCommand(accountId, amount))
    .then().businessError("insufficient funds");
```

### `TestDefinition`

| Method | Meaning |
|---|---|
| `given(D... events)` | Seeds domain events. Available on the test and on the definition. |
| `events(D... events)` | Seeds domain events. |
| `event(D event, Tags tags)` | Seeds one event with extra tags, under the actor set by `as(...)`. |
| `as(String actor)` | Acts as this actor from here on: later seeded events and the execution carry it, and `CommandContext.actor()` answers it. |
| `when(Command<D> command)` | Executes the command and keeps what it appended or threw. |
| `when(CommandWithResult<D,R> command)` | The same for a command with a result. |
| `whenEvaluated(Command<D> command)` | Evaluates the command instead; fails if anything was appended. |
| `thenEvaluation()` | Assertions on that evaluation: an `EvaluationAssertions`. |
| `then()` | Assertions on the execution: a `TestResult<D>`. |

### `TestResult<D>`

| Method | Asserts |
|---|---|
| `event(D event)` | exactly one event, equal to `event` |
| `event(D event, Tags expectedTags)` | exactly one event, carrying at least these tags |
| `events(D... events)` | exactly these events, in order |
| `noEvents()` | nothing appended |
| `error(String expectedMessage)` | a failure whose root cause carries this message |
| `error(Class<? extends Throwable> type)` | a failure of this type, as a `catch` block would see it, not searched in the cause chain |
| `error(Class<? extends Throwable> type, String message)` | both, on the same exception |
| `businessError()` | `error(BusinessException.class)` |
| `businessError(String message)` | a `BusinessException` with this message |
| `businessError(BusinessMessage expected)` | a `BusinessException` saying this message: its code, arguments and fallback compared as a whole |
| `rulesViolated()` | a `RuleViolationException`; returns `EvaluationAssertions` on its evaluation |

`TestResultWithResponse<D,R>` adds `R response()` for a command with a result.

### `EvaluationAssertions`

| Method | Asserts |
|---|---|
| `evaluation()` | returns the `Evaluation` |
| `wouldSucceed()` | the execution would go ahead |
| `needsOverrideOf(BusinessRule... rules)` | these rules need an override that was not requested |
| `blockedBy(BusinessRule... rules)` | these rules block it |
| `rejected(String expectedMessage)` | a `BusinessException` with this message |
| `judged(BusinessRule rule, Verdict verdict)` | the rule's verdict |
| `notOverridable(BusinessRule rule, String reason)` | the rule cannot be overridden by this actor, for this reason |
| `notViolated(BusinessRule rule)` | the rule was not violated |
| `records(RuleViolation... expected)` | the violations the execution would record |

## `AggregateTest<D,I,O,A>`

| Method | Meaning |
|---|---|
| `given(Tags identity)` | Starts a definition for the aggregate with this identity. |
| `events(D... events)` | Seeds events. |
| `event(D event, Tags tags)` | Seeds one event with tags. |
| `when(Consumer<A> action)` | Loads the aggregate and runs the action on it. |
| `then()` | A `TestResult<D>` with `event`, `events`, `noEvents`, `error(String)`, `error(Class)`, `error(Class, String)`, `businessError()`, `businessError(String)`, `businessError(BusinessMessage)`, as for `CommandTest`. |

## `LiveModelTest<D,I,O>`, `InboundLiveModelTest<D,I,O>`, `OutboundLiveModelTest<D,I,O>`

The three differ only in the stream the read model and the seeded events belong to.

| Method | Meaning |
|---|---|
| `given()` | Starts a definition. |
| `events(E... events)` | Seeds events on the stream. |
| `event(E event, Tags tags)` | Seeds one event with tags. |
| `when(Object... args)` | Reads the read model with these constructor arguments. |
| `then()` | The result. |
| `then().liveModelIs(Object expected)` | Asserts the whole read model. |
| `then().liveModel(DataMapper mapper)` | Maps the read model (`LiveModelTest.DataMapper`, `Object map(Object)`) before the next assertion. |
| `then().is(Object expected)` | Asserts the (mapped) value. |
| `then().satisfies(Consumer<Object> assertion)` | Runs your own assertion. |

## `CachingReadModelTest<D,I,O,K,S>`

The read model is attached to the domain stream and projected only when the test says `projected()`.

| Method | Meaning |
|---|---|
| `given()` | Starts a `Scenario`. |
| `events(D...)`, `event(D)`, `event(D, Tags)` | Seed events. |
| `projected()` | Lets the projector deliver what was seeded. |
| `whenRead(K key)` | Reads one key; returns `ReadAssertions`. |
| `fromMemory()` | Asserts the read was answered from memory. |
| `loaded()` | Asserts the read loaded its key. |
| `is(S expected)` | Asserts the state. |
| `satisfies(Consumer<S>)` | Runs your own assertion. |
| `and()` | Continues the scenario. |
| `readModelUnderTest()` | The instance. Protected. |

## `AutomationTest<T,D,I,O>`

| Method | Meaning |
|---|---|
| `given(D... events)`, `events(D...)`, `event(D, Tags)` | Seed domain events. |
| `expectTodoItems(T... expected)` | Projects everything so far into the to-do list and asserts it offers exactly these items, in order. |
| `expectNoTodoItems()` | Asserts it offers nothing. |
| `whenBatchRuns()` | Catches the to-do list up, then runs one batch (one per partition, in index order). Returns a `BatchResult`. |
| `whenItemsAreRedelivered()` | Runs one batch without catching the to-do list up: the redelivery after a crash between append and bookmark. |
| `whenBatchRunsInPartition(int index)` | One batch of one partition of a partitioned automation. |
| `restartAutomation()` | Puts an automation that stopped itself back to work. |

`BatchResult`:

| Method | Asserts |
|---|---|
| `events(D... expected)` | the batch appended exactly these events, in order |
| `event(D expected, Tags expectedTags)` | exactly one event, carrying at least these tags |
| `noEvents()` | nothing appended |
| `itemsHandled(long)` | how many items `handle` completed |
| `itemsFailed(long)` | how many items failed and went through `onFailure` |
| `automationStopped()` | the batch ended in `STOP_AUTOMATION`; further batches refuse to run until `restartAutomation()` |
| `automationStillRunning()` | the automation did not stop |
| `and()` | continues with the next round |

## `PolicyTest<D,I,O>`

| Method | Meaning |
|---|---|
| `onRejection()` | Override to answer `PolicyRejectionHandling.SKIP`; default `STALL`. Protected. |
| `given(D... events)`, `given(D event, Tags tags)` | Seed domain events. |
| `and(D... events)`, `and(D event, Tags tags)` | Seed more. |
| `whenReacting()` | Hands every matching event the policy has not seen to it. Returns a `ReactionResult`. |
| `whenRedelivered()` | Hands every matching event over again, from the start. A correct policy raises nothing. |
| `causedBy(Event<?> event)` | The `x-caused-by` tag a reaction leaves, for assertions. Static. |

`ReactionResult`:

| Method | Asserts or answers |
|---|---|
| `events(D... expected)` | the events the issued commands raised, in order |
| `event(D expected, Tags expectedTags)` | exactly one event, carrying at least these tags |
| `noEvents()` | nothing raised |
| `ignored()` | the policy issued no command for any event of the round |
| `rejected(String message)` | the issued command was rejected with this message |
| `failed(Class<? extends Throwable> type)` | the policy stalled with an exception of this type |
| `stalledOn()` | the event the round stopped at, or `null` |
| `domainEvents()` | the raised events |
| `outcomes()` | each reaction's `Outcome.ReactionResult` |
| `and()` | continues |

## `TranslatorTest<D,I,O>`

The translators are registered on the context; `when(...)` uses the synchronous `translate(...)` path, so
the inbound event is not stored.

| Method | Meaning |
|---|---|
| `given(D... events)`, `events(D...)`, `event(D, Tags)` | Seed domain history the translation reads. |
| `when(I inboundEvent)` | Runs every matching translator. |
| `then()` | A `TestResult<D>`. |

`TestResult<D>`: `events(D...)`, `event(D)`, `event(D, Tags)`, `noEvents()`, `noTranslatorRegistered()`,
`error(String)`, `error(Class)`, `error(Class, String)`, `businessError()`, `businessError(String)`,
`businessError(BusinessMessage)`, with
the meanings given for `CommandTest`. `noTranslatorRegistered()` asserts that no translator matched.

## `PublisherTest<D,I,O>`

Live read models the publisher reads are constructed and bounded as a deployment bounds them.

| Method | Meaning |
|---|---|
| `given(D... events)`, `given(D event, Tags tags)`, `and(...)` | Seed domain events. |
| `whenPublished()` | Hands every matching event the publisher has not seen to it. Returns a `PublicationResult`. |
| `whenRepublished()` | Hands every matching event over again. The first publication stands, so a correct publisher appends nothing. |

`PublicationResult`: `published(O... expected)`, `published(O expected, Tags expectedTags)`,
`nothingPublished()`, `failed(Class<? extends Throwable>)`, `outboundEvents()`, `outcomes()` (each
`Outcome.PublicationResult`), `and()`.

## `DispatcherTest<D,I,O>`

| Method | Meaning |
|---|---|
| `given(O... outboundEvents)`, `events(O...)`, `event(O, Tags)` | Seed the outbound stream. |
| `whenDispatched()` | Delivers what the dispatcher has not seen yet. One projector is kept across rounds, so a second call delivers only what was seeded since. Returns a `DispatchResult`. |
| `whenRedeliveredFromTheStart()` | Delivers the whole outbound stream again through a fresh projector: the lost-bookmark case. |

`DispatchResult`: `delivered(long expectedEventsHandled)`, `nothingDelivered()`, `and()`. Assert on the fake
external system the dispatcher publishes to.

## `sql.SqlReadModelTest<T>`

A test class extends `SqlReadModelTest<T>` and declares an abstract static inner class extending
`AbstractSqlReadModelTests<T>` with the test methods, plus one `@Nested` subclass per database.

| Method | Meaning |
|---|---|
| `h2DataSource()` | A fresh in-memory H2 database in PostgreSQL mode. Static, protected. |
| `postgresDataSource()` | The pooled data source of a shared PostgreSQL 17 Testcontainers container. Static, protected. |
| `postgresDataSource(String image)` | The same for another image. Static, protected. |

`AbstractSqlReadModelTests<T>`:

| Method | Meaning |
|---|---|
| `createDataSource()` | Abstract: the data source for this run. |
| `createProjector(DataSource)` | Abstract: a fresh `SqlReadModelProjector<T>`. |
| `createQuery(DataSource)` | Abstract: a fresh `SqlReadModelQuery`. |
| `tablesToDrop()` | Abstract: the tables dropped before each test, dependent tables first. |
| `projectEvents(T... events)` | Projects events through the projector's batch lifecycle; answers the last reference. |
| `query()` | The query under test, cast to your type. |
| `projectedUpTo()` | Where the projector says it would resume; empty means a replay from the beginning. |
| `restartedProjector()` | A second projector over the same database, as a restarted instance builds it. |

## `AbstractBoundedContextArchUnitTest`

Extend it in the root package of the application. It imports that package and checks two rules:

| Test | Rule |
|---|---|
| `featurePackagesShouldNotDependOnEachOther` | No class in a feature package (a package containing a `Slice` implementation, with its subpackages) depends on a class in another feature package. |
| `valueObjectsShouldBeCreatedViaFactoryMethods` | A record with static factory methods is not built through its constructor from outside. |

## `RecordingBoundedContextObserver`

A `BoundedContextObserver` that keeps everything it is told and checks the scope contract.

| Method | Answers |
|---|---|
| `recordings()` | every operation observed, in start order |
| `recordings(Class<? extends Observation<?>> kind)` | those of one kind |
| `observations(Class<T> kind)` | the observations of one kind |
| `last(Class<? extends Observation<?>> kind)` | the most recent of one kind; `AssertionError` when there is none |
| `listenerFailures()` | every failed listener delivery, as `ListenerFailure(boundedContext, event, failure)` |
| `violations()` | every breach of the scope contract; empty when it was kept |
| `clear()` | forgets everything |

`Recording`: `observation()`, `observation(Class<T>)`, `outcome()`, `outcome(Class<T>)`, `consumption()`,
`decision()` (what a command decided on, empty for any other operation), `failure()`, `parent()`, `closed()`, `thread()`.
