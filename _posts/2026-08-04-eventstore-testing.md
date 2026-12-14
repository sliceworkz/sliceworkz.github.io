---
layout: post
toc: true
title: Testing Your Application
description: The given/when/then fixture, and the compliance suite for custom storage backends
date: 2026-08-04 03:00:00
categories: [Eventstore Documentation,Eventstore API]
tags: [testing,junit,fixture,tck,given when then]
---

This guide covers `sliceworkz-eventstore-testing`, the published module that supports testing code written against the EventStore. It holds two quite different things: a `given / when / then` fixture for **application authors**, and a compliance suite (TCK) for anyone **implementing an `EventStorage`** of their own.

## Adding the Dependency

The module is published like any other and its version is managed by the BOM. Add it in `test` scope:

```xml
<dependency>
    <groupId>org.sliceworkz</groupId>
    <artifactId>sliceworkz-eventstore-testing</artifactId>
    <scope>test</scope>
</dependency>
```

Everything lives in `src/main/java` rather than a test-jar: a test-jar is not transitively resolved and ships no sources or javadoc, which makes it a poor way to distribute a TCK.

| Package | For whom |
|---|---|
| `org.sliceworkz.eventstore.testing.fixture` | application authors — the `given / when / then` fixture |
| `org.sliceworkz.eventstore.testing` | storage authors — the backend harness (`AbstractEventStoreTest`, `EventStoreBackend`, `@ForEachBackend`); everyone — `RecordingObserver` |
| `org.sliceworkz.eventstore.testing.tck` | storage authors — the shared compliance scenarios |

## Testing Application Code with EventStoreFixture

Almost every DCB application has the same shape: query the events relevant to a decision, decide, append conditionally. Three parts of that are awkward to test by hand:

- **Seeding history** takes a loop of `append(Event.of(...))`
- **Asserting on what was appended** means picking `data()` and `tags()` out of events whose reference and timestamp the store assigns
- **Provoking an `OptimisticLockingException`** deterministically needs an append to land in the window between the decider's query and its own append

`EventStoreFixture` handles all three over a fresh in-memory store — no database, no container, no cleanup.

### The Code Under Test

Nothing in the fixture requires test-specific seams. This is ordinary production-shaped code:

```java
class Registrations {

    private final EventStream<LearningEvent> stream;

    Registrations ( EventStream<LearningEvent> stream ) {
        this.stream = stream;
    }

    boolean subscribe ( String studentId, String courseId ) {
        EventFilter relevant = EventFilter.forTags("course", courseId);
        EventReference head = stream.head().orElse(null);
        List<Event<LearningEvent>> facts = stream.query(EventQuery.of(relevant).notAfter(head));

        // ... decide from the facts ...

        stream.append(
            AppendCriteria.of(relevant, head),
            Event.of(new StudentSubscribed(studentId, courseId),
                     Tags.of("student", studentId, "course", courseId)));
        return true;
    }
}
```

### A First Test

```java
import static org.sliceworkz.eventstore.testing.fixture.ExpectedEvent.event;

class SubscribeStudentToCourseTest {

    private final EventStoreFixture<LearningEvent> fixture =
        EventStoreFixture.inMemory(EventStreamId.forContext("learning"), LearningEvent.class);

    @Test
    void subscribesAStudentToACourseWithCapacity ( ) {
        fixture.given(event(new CourseDefined("abc001", "Java basics", 12)).tagged("course", "abc001"))
               .when(stream -> new Registrations(stream).subscribe("123", "abc001"))
               .expectResult(true)
               .expectAppended(event(new StudentSubscribed("123", "abc001"))
                   .tagged("student", "123")
                   .tagged("course", "abc001"));
    }

    @Test
    void studentCannotSubscribeTwice ( ) {
        fixture.given(
                   event(new CourseDefined("abc001", "Java basics", 12)).tagged("course", "abc001"),
                   event(new StudentSubscribed("123", "abc001"))
                       .tagged("student", "123").tagged("course", "abc001"))
               .when(stream -> new Registrations(stream).subscribe("123", "abc001"))
               .expectResult(false)
               .expectNoEventsAppended();
    }
}
```

> A fixture is single-use per test. Build a new one per test method — a field initialiser is enough, since JUnit creates a fresh test instance per method — so history never leaks between tests.
{: .prompt-warning }

### Creating a Fixture

```java
// a fresh in-memory store, on the stream you name
EventStoreFixture.inMemory(EventStreamId.forContext("learning"), LearningEvent.class);

// same thing, on a stream in context "test"
EventStoreFixture.inMemory(LearningEvent.class);

// over a storage you provide — a PostgreSQL store, for instance.
// the fixture does not own it and will not close it
EventStoreFixture.over(myStorage, EventStreamId.forContext("learning"), LearningEvent.class);
```

`fixture.stream()`, `fixture.eventStore()` and `fixture.eventStorage()` expose the objects underneath when a test needs to step outside the fluent API.

### Seeding History

`given(...)` appends the events unconditionally, in order. `ExpectedEvent.event(...)` is a payload plus tags — deliberately not a full `Event`, because reference and timestamp are the store's business:

```java
fixture.given(
           event(new CourseDefined("abc001", "Java basics", 12)).tagged("course", "abc001"),
           event(new StudentSubscribed("1", "abc001")).tagged("course", "abc001"))
       .and(event(new StudentSubscribed("2", "abc001")).tagged("course", "abc001"))
       ...
```

Use `givenNoHistory()` for an empty stream, and `lastReference()` to capture the reference of the last seeded event — useful as a boundary for point-in-time projection tests:

```java
EventReference afterTheSecondSubscription = fixture.given(
        event(new CourseDefined("abc001", "Java basics", 12)).tagged("course", "abc001"),
        event(new StudentSubscribed("1", "abc001")).tagged("course", "abc001"),
        event(new StudentSubscribed("2", "abc001")).tagged("course", "abc001"))
    .lastReference();
```

### Running the Decision

`when(...)` runs a decider that returns a value; `whenRunning(...)` runs one that returns nothing:

```java
.when(stream -> new Registrations(stream).subscribe("123", "abc001"))     // returns boolean
.whenRunning(stream -> new Registrations(stream).cancelCourse("abc001"))  // returns void
```

Both hand back a `DeciderOutcome` carrying what the decider appended, what it returned, and — if it threw — the exception. Nothing is rethrown at that point, so a test can assert on a failure instead of catching it.

### Asserting the Outcome

```java
outcome.expectAppended(event(...), event(...));   // exact payloads and tags, in order
outcome.expectNoEventsAppended();
outcome.expectResult(false);                      // the decider's return value
outcome.expectResult(r -> r > 3, "more than three");
outcome.expectNoFailure();
outcome.expectFailure(IllegalStateException.class);   // returns the exception, for further asserting
```

`appended()`, `result()` and `failure()` give raw access when the assertions above are not enough.

> Assertions compare an event's **payload and tags only**. Stream, reference and timestamp are assigned by the storage and cannot be predicted from a test: the in-memory store stamps events from the JVM clock, the PostgreSQL store lets the server clock do it, and there is no clock seam in either. Assert on timestamps with a tolerance window or not at all.
{: .prompt-info }

Assertion failures explain themselves in terms of what actually happened. Asserting on appends after a decider threw reports *the decision threw IllegalStateException*, rather than an unhelpful "expected 0 events, got 0".

### Provoking a DCB Conflict

This is the part that is genuinely hard to write by hand. `whenConcurrently(...)` appends the interleaved events into the window between the decider's query and its own append — the only deterministic way to make the consistency boundary fire:

```java
@Test
void anInterleavedSubscriptionMakesTheBoundaryFire ( ) {
    fixture.given(event(new CourseDefined("abc001", "Java basics", 12)).tagged("course", "abc001"))
           .whenConcurrently(
               stream -> new Registrations(stream).subscribe("123", "abc001"),
               event(new StudentSubscribed("999", "abc001"))
                   .tagged("student", "999").tagged("course", "abc001"))
           .expectOptimisticLockingFailure()
           .matchingTags("course", "abc001");
}
```

`expectOptimisticLockingFailure()` returns an `OptimisticLockingFailure` that lets you assert on the boundary that fired, not merely that something did:

```java
.expectOptimisticLockingFailure()
    .matchingTags("course", "abc001")            // the filter the append was conditional on
    .expectedLastReference(someReference)         // the reference the decision was taken from
    .expectedAnEmptyBoundary();                   // the decision was taken on an empty result
```

Equally important is the negative test — that an unrelated event does **not** break the append. This is where DCB earns its keep over stream-level locking, and it deserves a test:

```java
@Test
void anInterleavedAppendOutsideTheBoundaryDoesNotFire ( ) {
    fixture.given(event(new CourseDefined("abc001", "Java basics", 12)).tagged("course", "abc001"))
           .whenConcurrently(
               stream -> new Registrations(stream).subscribe("123", "abc001"),
               event(new CourseDefined("zzz999", "Unrelated", 5)).tagged("course", "zzz999"))
           .expectNoFailure()
           .expectResult(true);
}
```

### Driving a Projection

`project(...)` runs a `Projection` over the seeded history, optionally up to a boundary:

```java
@Test
void countsOnlySubscriptionsUpToTheBoundary ( ) {
    EventReference upToTheSecond = fixture.given(
            event(new CourseDefined("abc001", "Java basics", 12)).tagged("course", "abc001"),
            event(new StudentSubscribed("1", "abc001")).tagged("course", "abc001"),
            event(new StudentSubscribed("2", "abc001")).tagged("course", "abc001"))
        .lastReference();

    fixture.given(event(new StudentSubscribed("3", "abc001")).tagged("course", "abc001"))
           .project(new SubscriptionCount("abc001"))
           .until(upToTheSecond)
           .expectEventsHandled(2)
           .expectState(count -> assertEquals(2, count.count()));
}
```

Without `until(...)` the projection runs to the head of the store. `inBatchesOf(n)` sets the projector's batch size, `projection()` returns the projection itself and `metrics()` the `ProjectorMetrics` of the run.

## Testing a Custom EventStorage: the TCK

If you implement `EventStorage` against a backend of your own, the same module carries the compliance suite the in-tree backends are held to. Running it is one dependency and one line of surefire configuration.

### Declaring Your Backend

Implement `EventStoreBackend` — a name, how to create a storage, and which optional capabilities you support:

```java
public class MyBackend implements EventStoreBackend {

    @Override
    public String name ( ) {
        return "mystorage";
    }

    @Override
    public EventStorage createEventStorage ( StorageOptions options ) {
        return MyEventStorage.newBuilder()
            .prefix(options.prefix())
            .resultLimit(options.resultLimit())
            .shreddableValuePlacement(options.placement())
            .build();
    }

    @Override
    public boolean supports ( Capability capability ) {
        return switch ( capability ) {                        // exhaustive on purpose
            case TABLE_PREFIX, RESULT_LIMIT, LEASE  -> true;
            case IMPORT, RAW_STORAGE_ACCESS, REOPEN -> false; // importEvents not implemented
        };
    }
}
```

The default implementation of `supports` is an exhaustive `switch` too, and that is deliberate: adding a capability to the enum breaks compilation in every backend that overrides it the same way, forcing a decision rather than letting a backend claim support it does not have. Capabilities whose SPI methods default to throwing are `false` by default (`LEASE`, `REOPEN`), so a backend that does not implement them *skips* those scenarios instead of failing them.

Backends are discovered with the `ServiceLoader`, so register it:

```
src/test/resources/META-INF/services/org.sliceworkz.eventstore.testing.EventStoreBackend
```
```
com.example.MyBackend
```

If your backend has somewhere durable to keep encryption keys, override `shreddingKeyStore(EventStorage)` so the [shredding](/posts/eventstore-erasing-personal-data/) scenarios exercise *your* key store rather than the in-memory one five times over:

```java
@Override
public ShreddingKeyStore shreddingKeyStore ( EventStorage storage ) {
    return new MyShreddingKeyStore(storage);
}
```

The default is `InMemoryShreddingKeyStore`, which every backend can use, so a backend that does not override this still runs the scenarios.

`destroyEventStorage(storage)` defaults to `storage.close()` — the SPI contract already requires that to release everything the storage created and to block until it has, so override it only to release something *you* handed the storage, such as a pool it deliberately will not close.

### Running the Suite

The TCK scenarios are main classes of the testing module, not test classes of your project, so surefire has to be told to scan that artifact:

```xml
<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-surefire-plugin</artifactId>
    <configuration>
        <dependenciesToScan>
            <dependency>org.sliceworkz:sliceworkz-eventstore-testing</dependency>
        </dependenciesToScan>
    </configuration>
</plugin>
```

Every scenario now runs against your backend. Among what it pins down: basic append and query semantics, tag round-tripping over the full legal character set, the `notAfter` read bound (`NotAfterBoundaryTest`), per-item `after`/`until` bounds and how a union of differently bounded items reads (`ItemBoundsTest`), query limits and paging (`EventPageTest`), `head()` (`HeadTest`), the stream scope each wildcard reads (`StreamScopeTest`), raw streams, sealed-interface type filters, `@EventName`, upcast chains, event timestamps as instants, concurrent optimistic locking, idempotent batches at the stream and the SPI level, payloads that are not JSON documents, append-notification granularity, subscription and storage lifecycle — including that a stream whose last subscription closed becomes unreachable — serde failure reporting, bookmark rejection of a reference the store never stored and bookmarks answered with the store's own coordinates — for the read position as for the reference — per-batch projector durability, how a projector keeps its read position (`ProjectorReadPositionTest`), what each operation reports to an observer (`ObservationTest`), crypto-shredding and reader entitlement against your own key store — with protected values embedded and detached alike — and — where supported — importing and leases.

Several SPI methods have defaults, so a storage need not implement everything to compile: `head()` has a default over `query()`, `unsubscribe` a no-op default, the four-argument `bookmark(reader, reference, readUpTo, tags)` a default that drops the read position, `bookmarkReadPosition(reader, readUpTo, tags)` a default that records nothing, `findBookmark` a default over `getBookmarks()`, the lease methods defaults that throw (`requestLeases` one that asks `requestLease` once per request), and the [detached personal data](/posts/eventstore-erasing-personal-data/#where-the-ciphertext-is-kept-embedded-or-detached) methods defaults for a storage that never detaches: `shreddableValuePlacement()` answers `EMBEDDED`, `eraseDetachedValues` deletes nothing and `detachedValueAudit()` is empty. The TCK is what tells you a default is not good enough — `EventStreamSubscriptionLifecycleTest` catches a backend relying on the no-op `unsubscribe` by asserting a closed stream is released.

### Capabilities

Not every backend supports every optional part of the contract. Scenarios that need one declare it, and are **skipped rather than failed** where it is absent:

| Capability | Meaning |
|---|---|
| `IMPORT` | `importEvents(...)` is implemented |
| `TABLE_PREFIX` | several independent stores can coexist, kept apart by a prefix |
| `RESULT_LIMIT` | a store can be built with an absolute cap on query result size |
| `RAW_STORAGE_ACCESS` | a test can reach the underlying storage directly (e.g. a `DataSource`) |
| `LEASE` | `requestLease(...)`, `requestLeases(...)`, `releaseLease(...)` and `getLeases()` are implemented — see [Leader Election with Leases](/posts/eventstore-leader-election/) |
| `REOPEN` | the backend can close a storage and open another on the data it held, under other options (`reopenEventStorage`) — what a process restarted with a changed configuration does; the plain in-memory backend, whose data goes with its storage, cannot |

### Writing Your Own Scenarios

Your own tests extend `AbstractEventStoreTest` and annotate scenarios `@ForEachBackend` instead of `@Test`, so each runs once per registered backend and is reported under its own name (`testQueryOneEvent [mystorage]`):

```java
class MyStorageQuirksTest extends AbstractEventStoreTest {

    @ForEachBackend
    void appendsAndReadsBack ( ) {
        EventStream<CustomerEvent> stream =
            eventStore().getEventStream(EventStreamId.forContext("customer"), CustomerEvent.class);

        stream.append(Event.of(new CustomerRegistered("John"), Tags.none()));

        assertEquals(1, stream.query(EventFilter.matchAll()).size());
    }

    @ForEachBackend(requires = Capability.IMPORT)
    void importsEventsPreservingIds ( ) {
        // skipped, not failed, on a backend without IMPORT
    }
}
```

`AbstractEventStoreTest` provides:

- `eventStore()` / `eventStorage()` — the store under test, fresh and empty per test method
- `storageOptions()` — override to ask the backend for a store with a result limit, a table prefix, or protected values kept [detached](/posts/eventstore-erasing-personal-data/#where-the-ciphertext-is-kept-embedded-or-detached) (`StorageOptions.defaults().withShreddableValuePlacement(ShreddableValuePlacement.DETACHED)`); a backend honours the placement it is handed, `options.placement()`
- `createEventStorage()` — override to supply a storage directly instead of going through a backend
- `waitBecauseOfEventualConsistency(BooleanSupplier)` — an Awaitility helper for asynchronous listener assertions
- `eventStoreWithShredding()` — a store over the same storage that can protect and erase personal data, built on the key store this backend supplies; `eventStoreWithShredding(ShreddingKeyStore)` takes one of your own, for asserting what an erasure recorded or standing in a key store that fails; `eventStoreWithShredding(ShreddingCodec)` takes a whole codec — a [restricted or withholding](/posts/eventstore-erasing-personal-data/#readers-that-may-not-see-personal-data) one, say
- `dataSource()` — direct database access, where the backend is SQL-backed

`@ForEachBackend(excludingBackends = "...")` opts a backend out for **cost**, not capability — a scenario too slow to run against a particular store. It is also reported as skipped, so the gap stays visible. It is not allowed inside the TCK: a compliance scenario that skips a backend proves nothing about it, so a TCK scenario declares a capability with `requires` instead.

### Narrowing a Local Run

A full run starts every registered backend, which for containerised ones is most of the wall-clock time. Restrict it while iterating:

```bash
mvn test -Deventstore.testing.backends=mystorage
```

The same property partitions a CI run across separate JVMs, which is the supported way to parallelise: in-JVM parallelism is not an option while per-test isolation works by dropping and recreating a store's objects, since two scenarios sharing a backend concurrently would tear down each other's state mid-test.

## Asserting What the Store Reports: RecordingObserver

`RecordingObserver` is an [`EventStoreObserver`](/posts/eventstore-observability-micrometer-prometheus-grafana/) that keeps everything it is told, published for application tests as much as for storage authors:

```java
RecordingObserver observer = new RecordingObserver();
EventStore store = EventStore.on(storage).observer(observer).build();

stream.head();

Recording head = observer.last(Observation.Head.class);
assertInstanceOf(Outcome.HeadRead.class, head.outcome().orElseThrow());
```

Every operation is a `Recording`: what was started, what it answered or failed with, whether it was closed, and the recording it was started inside of — so a test can check that a projector's page query nests under its batch. Lifecycle and health signals — channels going up or down, visibility stalls — are kept as `Signal`s. It also checks the contract a store owes an observer — a scope completed twice, or both completed and failed, or closed twice — and keeps what it finds in `violations()`, so a test asserting that list is empty has checked the store along the way.

## What Cannot Be Asserted

**Timestamps.** Events are stamped by the JVM clock in memory and by the server clock on PostgreSQL, with no `Clock` seam in either. The stamp is an `Instant`, so compare it against the instants either side of the append, as the TCK's `EventTimestampTest` does, or not at all. The one path that writes a chosen timestamp is `importEvents`, which bypasses `append()` — see [Importing Events Between Stores](/posts/eventstore-importing-events/).

**Positions as absolute numbers.** A position is unique across a storage, not per stream, so a test that seeds two streams cannot predict the numbers. Compare references with `happenedBefore` / `happenedAfter` instead of comparing positions.

**Notification timing.** Append listeners are eventually consistent by construction. Use `waitBecauseOfEventualConsistency(...)` rather than a sleep, and never assert that a projection has *not yet* advanced.
