---
title: "Javadoc"
description: "Links to the Javadoc of every published Eventstore artifact for 0.16.0, with the packages each one holds."
library: eventstore
kind: reference
order: 6
related:
  - /eventstore/reference/modules-and-artifacts/
  - /eventstore/reference/core-types/
---

Every published Eventstore jar ships with a Javadoc jar on Maven Central, and javadoc.io serves it. The links below
point at release 0.16.0. The BOM is a `pom` and has no Javadoc.

## Per artifact

| Artifact | Javadoc | Packages |
|---|---|---|
| `sliceworkz-eventstore-api` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventstore-api/0.16.0) | `org.sliceworkz.eventstore`, `.events`, `.stream`, `.query`, `.projection`, `.shredding`, `.observability`, `.migration`, `.spi` |
| `sliceworkz-eventstore-impl` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventstore-impl/0.16.0) | `org.sliceworkz.eventstore.impl`, `.impl.serde` |
| `sliceworkz-eventstore-infra-inmem` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventstore-infra-inmem/0.16.0) | `org.sliceworkz.eventstore.infra.inmem`, `.infra.inmem.shredding` |
| `sliceworkz-eventstore-infra-inmem-fs` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventstore-infra-inmem-fs/0.16.0) | `org.sliceworkz.eventstore.infra.inmem.fs`, `.infra.inmem.fs.shredding` |
| `sliceworkz-eventstore-infra-postgres` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventstore-infra-postgres/0.16.0) | `org.sliceworkz.eventstore.infra.postgres`, `.infra.postgres.shredding` |
| `sliceworkz-eventstore-serialization-json` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventstore-serialization-json/0.16.0) | `org.sliceworkz.eventstore.serialization.json` |
| `sliceworkz-eventstore-testing` | [javadoc.io](https://javadoc.io/doc/org.sliceworkz/sliceworkz-eventstore-testing/0.16.0) | `org.sliceworkz.eventstore.testing`, `.testing.backend`, `.testing.fixture`, `.testing.tck` and its sub-packages |

## The api packages

Most of what an application needs is in `sliceworkz-eventstore-api`:

| Package | What is in it |
|---|---|
| `org.sliceworkz.eventstore` | `EventStore` and its builder, `EventStoreFactory` |
| `org.sliceworkz.eventstore.events` | `Event`, `EphemeralEvent`, `EventReference`, `EventId`, `EventType`, `@EventName`, `Tag`, `Tags`, `Tagged`, `TagRequirement`, `Bookmark`, `EventHandler`, `@LegacyEvent`, `Upcaster`, `Lease`, the serialization exceptions |
| `org.sliceworkz.eventstore.stream` | `EventStream`, `EventSource`, `EventSink`, `EventStreamId`, `AppendCriteria`, `EventPage`, `AppendListener`, `BookmarkListener`, `Subscription`, `OptimisticLockingException`, `IdempotencyKeyConflictException` |
| `org.sliceworkz.eventstore.query` | `EventFilter`, `EventFilterItem`, `EventTypesFilter`, `EventQuery`, `Limit` |
| `org.sliceworkz.eventstore.projection` | `Projection`, `BatchAwareProjection`, `Projector`, `ProjectorException` |
| `org.sliceworkz.eventstore.shredding` | `Shreddable`, `DataSubject`, `ShreddingCodec`, `AesGcmShreddingCodec`, `ShreddingKeyStore`, `ShreddingAudit`, erasure reports, `ShreddingException` |
| `org.sliceworkz.eventstore.observability` | `EventStoreObserver`, `Observation`, `Outcome`, `StorageHealth`, `HealthCheck`, `HealthStatus` |
| `org.sliceworkz.eventstore.migration` | `EventStoreImporter`, `ImportReport` |
| `org.sliceworkz.eventstore.spi` | `EventStorage` (the interface a backend implements), `EventToImport`, the storage exceptions |

The source of each type is on GitHub at the release tag, for example
[`EventStore.java`](https://github.com/sliceworkz/eventstore/blob/v0.16.0/sliceworkz-eventstore-api/src/main/java/org/sliceworkz/eventstore/EventStore.java).
The [core types](/eventstore/reference/core-types/) page summarises the methods of the types used most.
