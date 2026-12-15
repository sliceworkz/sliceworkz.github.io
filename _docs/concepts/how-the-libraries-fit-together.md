---
title: "How the libraries fit together"
description: "What Eventstore provides as the storage layer, how Eventmodeling builds on each part of it, and how the two are released together."
library: site
section: concepts
order: 3
related:
  - /start/which-library/
  - /eventmodeling/concepts/commands-and-the-consistency-boundary/
  - /eventmodeling/concepts/leader-election-and-failure-handling/
  - /releases/
---

Eventmodeling is built on Eventstore and uses nothing underneath it but Eventstore's public API and its
storage SPI. Every bounded context runs on an `EventStorage` you hand it, and everything the framework does
with events goes through the store. This page lists what each layer is responsible for, so you know which
library's documentation answers a question.

## Eventstore: the storage layer

Eventstore holds events and answers questions about them. Its parts:

| Part | What it does |
|---|---|
| **Storage** (`EventStorage`) | The backend: PostgreSQL, in-memory, or in-memory persisted to files. Built with a builder, closed by its owner. |
| **Store and streams** (`EventStore`, `EventStream<E>`) | A typed view on the storage. A stream is identified by an `EventStreamId`: a context and a purpose. |
| **Queries** (`EventFilter`, `EventQuery`) | Which events are relevant (types, tags, bounds) and how they are read (direction, limit, the read bound `notAfter`). |
| **DCB** (`AppendCriteria`, `head()`) | A conditional append, refused with `OptimisticLockingException` when a matching event was stored after the reference. `head()` is the reference of the newest stored event. |
| **Projector** | Replays a query into a projection in batches, resumes from a bookmark, and keeps running on new appends. |
| **Bookmarks** | A reader's position in a stream, stored by the storage. |
| **Leases** | Named leases with a heartbeat and a fencing token, so that one instance among several holds each one. |
| **Shredding** | `Shreddable<T>` fields encrypted per data subject; erasing a subject destroys its keys. |
| **Upcasting** | `@LegacyEvent` upcasters that read old stored events into current classes, and `@EventName` to keep a stored name. |
| **Observation and health** | An observer SPI for metrics and tracing, and a health report per storage. |

You can use all of this directly. The [Eventstore documentation](/eventstore/) covers each part.

## Eventmodeling: built on those parts

### A bounded context is three streams

A bounded context keeps its events in three streams of one store, named after the context:
`BoundedContextStreams.domain(name)`, `inbound(name)` and `outbound(name)`. Each is an ordinary
`EventStreamId` with context `name` and purpose `domain`, `inbound` or `outbound`. The domain stream holds
the facts the context recorded, the inbound stream what other systems told it, and the outbound stream what
it publishes.

The context builds its own `EventStore` over the storage you give it, and closes that store when it is
terminated. The storage stays yours, because one storage can serve several bounded contexts and usually
outlives them:

```java
EventStorage storage = PostgresEventStorage.newBuilder().build();

Banking banking = BoundedContext.newBuilder(Banking.class)
    .name("banking")
    .eventStorage(storage)
    .features()
        .rootPackage(BankingDomain.class.getPackage())
        .done()
    .build();
banking.start();
// ...
banking.terminate();   // closes the store the context built
storage.close();       // yours to close, after every context on it
```

Application code does not open these streams itself. Commands, read models, automations, translators and
dispatchers reach the events for it, each with a bookmark, retries and a lease where it needs one.

### A command is a DCB decision

A command reads decision models, each of which declares an `EventFilter`. Before reading them, the framework
takes the domain stream's `head()` and bounds every read with `notAfter(head)`. When the command raises
events, they are appended with `AppendCriteria` built from the union of the decision models' filters and
that head. This is the DCB loop from [Make a decision with DCB](/eventstore/tutorials/make-a-decision-with-dcb/),
written once so that every command gets it right. A conflict surfaces as the store's
`OptimisticLockingException`, and `Execution.retrying()` reads and decides again. See
[Commands and the consistency boundary](/eventmodeling/concepts/commands-and-the-consistency-boundary/).

### Processors run on projectors

A read model projected in the background, a to-do list, a translator, a publisher, a policy and a
dispatcher each run on a processor that drives an Eventstore `Projector`, bookmarked under the component's
name. A live read model and a decision model are projected per read, also with a `Projector`. The
framework adds what an application needs around it: retries with backoff when a projection fails, events
that report whether a processor is running, and an operator's way to stop and restart one.

### Leader election runs on leases

When several instances of an application run, an automation, a policy, a publisher, a translator, a
dispatcher and a read model with shared storage must run on one of them. Each such processor contends for
an Eventstore lease named after it. The instance that holds the lease runs the processor; the others stand
by and take over when the lease expires or is released. A storage without lease support makes every
instance run everything, with a warning. See
[Leader election and failure handling](/eventmodeling/concepts/leader-election-and-failure-handling/) and
[Elect a leader](/eventstore/how-to/elect-a-leader/).

### The rest is passed through

- **Shredding:** `shredding(ShreddingKeyStore)` on the bounded context builder, or the codec the storage
  was built with. `erase(...)` on the context calls the store's erasure. See
  [Erase a person's data](/eventmodeling/how-to/erase-a-persons-data/).
- **Upcasting:** `legacyEventTypes(...)` on the builder (and on `inbound()` and `outbound()`) registers your
  legacy event roots on the context's streams.
- **Observation:** `eventStoreObserver(...)` on the builder reports the store's own operations; the
  framework's operations go to a `BoundedContextObserver`.
- **Tags:** an Eventmodeling `Entity` makes the store's `Tag`s, so `ACCOUNT.tag(accountId)` is an ordinary
  Eventstore tag. See [Tag events with entities](/eventmodeling/how-to/tag-events-with-entities/).

## Releases go together

Each Eventmodeling release is built on one Eventstore release. Eventmodeling 0.13.0 is built on Eventstore
0.16.0, and Eventmodeling 0.12.0 on Eventstore 0.15.0. The Eventmodeling BOM imports the Eventstore BOM
of that release, so importing `sliceworkz-eventmodeling-bom` pins both and you add the storage artifact
without a version:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.sliceworkz</groupId>
            <artifactId>sliceworkz-eventmodeling-bom</artifactId>
            <version>0.13.0</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>

<dependencies>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventmodeling-impl</artifactId>
    </dependency>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventstore-infra-postgres</artifactId>
    </dependency>
    <!-- plus the PostgreSQL JDBC driver (org.postgresql:postgresql), which the application provides -->
</dependencies>
```

Do not pin a different Eventstore version beside it. The framework is tested against the Eventstore release
its BOM names, and the two share types in their public API. [Releases](/releases/) lists the supported
pairs.
