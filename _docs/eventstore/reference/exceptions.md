---
title: "Exceptions"
description: "Every exception the library throws, where it comes from, what it carries and whether retrying helps."
library: eventstore
kind: reference
order: 3
related:
  - /eventstore/how-to/handle-errors/
  - /eventstore/reference/core-types/
  - /eventstore/how-to/append-events/
---

Every exception the library defines is unchecked and extends `RuntimeException`. There is no common root type:
the failures need opposite responses, so each is caught by its own name. Every one is `Serializable`, and the
values it carries (`EventReference`, `EventId`, `EventType`) are too, so a failure arrives intact across a process
boundary.

## Overview

| Exception | Package | Parent | Thrown by | Retry? |
|---|---|---|---|---|
| [`OptimisticLockingException`](#optimisticlockingexception) | `stream` | `RuntimeException` | a conditional `append` | Yes, after reading again and deciding again |
| [`IdempotencyKeyConflictException`](#idempotencykeyconflictexception) | `stream` | `RuntimeException` | `append` | No |
| [`EventSerializationException`](#eventserializationexception) | `events` | `RuntimeException` | `append` | No |
| [`EventDeserializationException`](#eventdeserializationexception) | `events` | `RuntimeException` | `query`, `page`, `getEventById`, `append` | No |
| [`ProjectorException`](#projectorexception) | `projection` | `RuntimeException` | `Projector.run...` | Depends on the cause |
| [`EventStorageException`](#eventstorageexception) | `spi` | `RuntimeException` | any storage operation, builders | Yes, with backoff |
| [`EventStorageClosedException`](#eventstorageclosedexception) | `spi` | `EventStorageException` | any operation on a closed storage or store | No |
| [`EventImportConflictException`](#eventimportconflictexception) | `spi` | `EventStorageException` | `importEvents`, `EventStoreImporter` | No; resolve, then re-run |
| [`ShreddingException`](#shreddingexception) | `shredding` | `RuntimeException` | reading or sealing a `Shreddable` value | Yes, once the key store answers |
| [`JsonCodecException`](#jsoncodecexception) | `serialization.json` | `RuntimeException` | the JSON event and bookmark codecs | No |

All packages are under `org.sliceworkz.eventstore`.

## OptimisticLockingException

`org.sliceworkz.eventstore.stream.OptimisticLockingException`.

| | |
|---|---|
| When | An event matching the append's `AppendCriteria` filter was stored after the expected reference. Nothing of the batch is stored. Raised before idempotency keys are looked at. |
| Carries | `getFilter()`: the boundary as the caller gave it (`transient`, so `null` after crossing a process boundary). `getExpectedLastEventReference()`: an `Optional<EventReference>`, never `null`. The cause is the storage's own exception where a backend raised one. |
| Retry | Yes. Query again, decide again, append with the new reference. Retrying the same decision unchanged is the mistake the check exists to catch. |

## IdempotencyKeyConflictException

`org.sliceworkz.eventstore.stream.IdempotencyKeyConflictException`.

| | |
|---|---|
| When | A batch carries idempotency keys of which some are already stored on the stream and others are not. It is not a retry of a stored batch, so nothing is stored. A batch whose every key was stored before is swallowed as a retry and throws nothing. |
| Carries | `stream()`: the stream as text. `storedKeys()`: keys already held. `newKeys()`: keys the stream does not hold. |
| Retry | No. The keys and the history are the same on the next attempt. The usual cause is a key reused across commands. |

A batch that repeats one key is refused with `IllegalArgumentException` instead, before anything is written.

## EventSerializationException

`org.sliceworkz.eventstore.events.EventSerializationException`.

| | |
|---|---|
| When | An appended payload cannot be written: Jackson fails on it, `Tagged.eventTags()` throws or returns `null`, or a `Shreddable` value cannot be sealed. Nothing is stored. |
| Carries | `getEventType()`: the type of the event that failed. The cause is the underlying failure. |
| Retry | No. It is a property of the payload and the mappings. |

## EventDeserializationException

`org.sliceworkz.eventstore.events.EventDeserializationException`.

| | |
|---|---|
| When | A stored event cannot be read with this stream's type mappings: no class claims its stored type, the stored JSON carries a component the record does not declare, an upcaster throws or produces a type it did not declare. The storage read succeeded; this is a poison event. `query()` and `page()` read their result in full, so they fail and return nothing. `append` reads back what it wrote, so a payload that serializes but cannot be read back fails there, with the event already stored. |
| Carries | `getEventType()`: the type name in storage. `getReference()`: an `Optional<EventReference>` naming the stored event, so it can be fetched with `getEventById` on a raw stream. `withReference(EventReference)` returns a copy carrying one. |
| Retry | No. |

## ProjectorException

`org.sliceworkz.eventstore.projection.ProjectorException`.

| | |
|---|---|
| When | A projector run fails for any reason: `when(...)` throws, `beforeBatch` or `afterBatch` throws, a page cannot be read. The projector calls `cancelBatch()` on a `BatchAwareProjection` and takes its cursor back to the start of the failed batch, so the next run offers the same events again. |
| Carries | `getCause()`: the original exception. `getEventReference()`: the last event handed to the projection, which is not necessarily the failing one. For a poison event, the cause's `EventDeserializationException.getReference()` names it. |
| Retry | Decide on the cause. An `EventStorageException` cause is worth retrying; an `EventDeserializationException` cause is not. |

## EventStorageException

`org.sliceworkz.eventstore.spi.EventStorageException`.

| | |
|---|---|
| When | The storage could not do what was asked: a dropped connection, a statement that failed, a lock wait past `lockTimeout` (SQLSTATE `55P03`), a query over the builder's `resultLimit`, a bookmark naming an event the storage never stored, a payload that is not a JSON document on the SPI path, a file the file-backed store cannot write or read. Also from builders: no `db.properties` found, notifications not established within `notificationStartupTimeout`, a store restored into a younger cluster, a schema that fails `VALIDATE`, no `EventStore` implementation on the classpath. |
| Carries | A message and, usually, the underlying cause. |
| Retry | Yes, with backoff, for an operation on a running store. A builder failure is configuration and needs fixing. |

## EventStorageClosedException

`org.sliceworkz.eventstore.spi.EventStorageClosedException`, extends `EventStorageException`.

| | |
|---|---|
| When | Any read or write on a closed storage, or on a stream of a closed `EventStore`. `name()` and `close()` keep working. |
| Carries | A message naming the storage and the operation where possible. |
| Retry | No. Closing is terminal. It means a storage was closed too early or a reference outlived its owner. |

Catch it before `EventStorageException` when the two need different handling.

## EventImportConflictException

`org.sliceworkz.eventstore.spi.EventImportConflictException`, extends `EventStorageException`.

| | |
|---|---|
| When | An import meets an event the target already holds. The batch is rolled back; earlier batches stay committed. |
| Carries | `kind()`: `DUPLICATE_EVENT_ID` (an event with that id exists; only under `ImportMode.FAIL_ON_EXISTING_ID`) or `DUPLICATE_IDEMPOTENCY_KEY` (a different event holds that key on the stream; under every mode). `eventId()`, `stream()`, `idempotencyKey()`: the conflicting values where the backend could determine them. |
| Retry | Not as is. Resolve the conflict, then re-run under `ImportMode.SKIP_EXISTING_ID` to continue. |

## ShreddingException

`org.sliceworkz.eventstore.shredding.ShreddingException`.

| | |
|---|---|
| When | The key store cannot be reached, a key id the key store never held is asked for, an envelope is corrupt or names an algorithm the codec does not implement, or a value cannot be sealed (a `withholdingAll()` codec, a category outside `restrictedTo(...)`). A destroyed key is never reported this way: it reads as `Shreddable.Shredded`. |
| Carries | A message and the underlying cause. The serde rethrows it unwrapped, so it never arrives as an `EventDeserializationException`; on append it arrives wrapped in an `EventSerializationException`. |
| Retry | Yes, for an unreachable key store. Do not let a projection record the value as erased meanwhile. |

## JsonCodecException

`org.sliceworkz.eventstore.serialization.json.JsonCodecException`, in `sliceworkz-eventstore-serialization-json`.

| | |
|---|---|
| When | `JsonEventCodec` or `JsonBookmarkCodec` cannot read or write the JSON form of a stored event or bookmark. The file-backed store reports a file it cannot read as an `EventStorageException` naming the file. |
| Carries | A message and the cause. |
| Retry | No. |

## Standard exceptions

The library also throws JDK exceptions for misuse. They are bugs or configuration errors, never worth retrying.

| Exception | Typical causes |
|---|---|
| `IllegalArgumentException` | Appending to a wildcard stream; a batch repeating an idempotency key; an unmet `TagRequirement`; an invalid `Tag`; an odd number of strings to `Tags.of`; a filter naming a `@LegacyEvent` type; a non-sealed interface in a type filter; at `getEventStream`: duplicate stored names, a `@LegacyEvent` registered as current, an upcaster that cannot be instantiated or names a target the stream does not register, a cycle of upcasters; a `null` passed to a builder setter. |
| `IllegalStateException` | `Tags.tag(key)` when several tags carry the key; `Projector.Builder.build()` without a projection, or with a bookmark setting and no reader. |
| `UnsupportedOperationException` | `erase` or `eraseCategory` on a store without a shredding codec; `importEvents` or the lease methods on a storage that does not support them. |
| `NullPointerException` | A `null` reader passed to the bookmark methods of `EventSource`. |
