---
title: "Core types"
description: "The public types an application codes against, with every method and what it does."
library: eventstore
kind: reference
order: 1
related:
  - /eventstore/how-to/append-events/
  - /eventstore/how-to/query-events/
  - /eventstore/how-to/project-events/
  - /eventstore/reference/exceptions/
---

This page lists the types of `sliceworkz-eventstore-api` that application code uses day to day, with their
public methods as they are in release 0.16.0. Every type lives under `org.sliceworkz.eventstore`; the package
column gives the rest. The storage builders are on [Storage builders and db.properties](/eventstore/reference/storage-builders-and-db-properties/),
the exceptions on [Exceptions](/eventstore/reference/exceptions/), and the observer and health types on
[Health checks and observations](/eventstore/reference/health-checks-and-observations/).

| Type | Package | Kind | Purpose |
|---|---|---|---|
| [`EventStore`](#eventstore) | (root) | interface | Entry point: opens streams, erases personal data |
| [`EventSource`](#eventsource) | `stream` | interface | Reading a stream, bookmarks, subscriptions |
| [`EventSink`](#eventsink) | `stream` | interface | Appending to a stream |
| [`EventStream`](#eventstream) | `stream` | interface | A typed stream: `EventSource` plus `EventSink` |
| [`EventStreamId`](#eventstreamid) | `stream` | record | Names a stream by context and purpose |
| [`EventPage`](#eventpage) | `stream` | record | One page of a paged read |
| [`AppendCriteria`](#appendcriteria) | `stream` | record | The consistency boundary of a conditional append |
| [`AppendListener`, `BookmarkListener`](#appendlistener-and-bookmarklistener) | `stream` | interface | Notified after appends and bookmark placements |
| [`Subscription`](#subscription) | `stream` | interface | Ends one listener's subscription |
| [`Event`](#event) | `events` | record | A stored event with its metadata |
| [`EphemeralEvent`](#ephemeralevent) | `events` | record | An event not yet appended |
| [`EventReference`, `EventId`](#eventreference-and-eventid) | `events` | record | Points at one event, in the store's total order |
| [`EventType`, `@EventName`](#eventtype-and-eventname) | `events` | record, annotation | The stored name of an event class |
| [`Tag`, `Tags`](#tag-and-tags) | `events` | record | Key-value labels on an event |
| [`Tagged`, `TagRequirement`](#tagged-and-tagrequirement) | `events` | interface, record | Tags an event states itself, and how many it must carry |
| [`Bookmark`](#bookmark) | `events` | record | A reader's recorded progress |
| [`EventFilter`, `EventFilterItem`, `EventTypesFilter`](#eventfilter) | `query` | record | Which events are relevant |
| [`EventQuery`, `Limit`](#eventquery-and-limit) | `query` | record | How a filter is read |
| [`EventHandler`, `Projection`, `BatchAwareProjection`](#eventhandler-projection-and-batchawareprojection) | `events`, `projection` | interface | What a projector feeds events into |
| [`Projector`](#projector) | `projection` | class | Runs a projection over a stream, with bookmarking |

## EventStore

`org.sliceworkz.eventstore.EventStore`, `AutoCloseable`. Built on a storage with `EventStore.on(storage).build()`,
or by a storage builder's `buildStore()`.

| Method | Meaning |
|---|---|
| `static Builder on(EventStorage storage)` | Starts a builder for a store on the storage. `null` is `IllegalArgumentException`. |
| `static EventStore owning(EventStore store, EventStorage storage)` | A store that also closes the storage when it is closed. |
| `<E> EventStream<E> getEventStream(EventStreamId id, Class<E> root)` | A stream typed by one event root class, usually a sealed interface. |
| `<E> EventStream<E> getEventStream(EventStreamId id, Class<E> root, Class<?> legacyRoot)` | The same, plus a root of `@LegacyEvent` types upcast on the read. |
| `<E> EventStream<E> getEventStream(EventStreamId id, Set<Class<?>> roots)` | A stream over several root classes. Not constrained by the type parameter. |
| `<E> EventStream<E> getEventStream(EventStreamId id, Set<Class<?>> roots, Set<Class<?>> legacyRoots)` | The same, with legacy roots. An empty `roots` set opens the stream raw. |
| `EventSource<String> getRawEventStream(EventStreamId id)` | Read-only stream; each event's data is its stored JSON text, not upcast, not decrypted. |
| `SubjectErasureReport erase(String subjectType, String subjectId, ErasureReason reason)` | Destroys every key of a data subject, in every category. |
| `ErasureReport eraseCategory(DataSubject subject, ErasureReason reason)` | Destroys the keys of one category of a data subject. |
| `Optional<ShreddingAudit> shreddingAudit()` | Read-only report on protected subjects and erasures; empty without shredding. |
| `void close()` | Closes the store and its streams. Never closes a storage handed to it. |

`erase` and `eraseCategory` throw `UnsupportedOperationException` on a store without a shredding codec.

**`EventStore.Builder`**

| Method | Default | Meaning |
|---|---|---|
| `observer(EventStoreObserver)` | the storage's `observer()` | Observer for this store's operations. `null` is refused. |
| `shredding(ShreddingCodec)` | the storage's `shreddingCodec()` | Codec for `Shreddable` values. `null` is refused. |
| `build()` | | Builds a store through the `EventStoreFactory` on the classpath; `EventStorageException` when there is none. May be called more than once. |

## EventSource

`org.sliceworkz.eventstore.stream.EventSource<E>`, `AutoCloseable`. The read side of a stream.

| Method | Meaning |
|---|---|
| `List<Event<E>> query(EventFilter filter)` | Reads the filter forward, in full. |
| `List<Event<E>> query(EventFilter filter, EventReference cursor)` | Reads the filter forward, after the cursor. |
| `List<Event<E>> query(EventQuery query)` | Reads the query (direction, limit, `notAfter`), in full. |
| `List<Event<E>> query(EventQuery query, EventReference cursor)` | Reads the query after the cursor. |
| `EventPage<E> page(EventQuery query, EventReference cursor)` | Reads one page: the events, the stored events read and the last stored reference. |
| `Optional<List<Event<E>>> getEventById(EventId id)` | Empty: this stream does not hold it. Present and empty: held, upcasts into nothing. |
| `Optional<EventReference> head()` | Reference of the newest stored event, read without deserializing. Empty for an empty stream. |
| `Optional<StreamObservation> observation()` | The observer and stream description a `Projector` reports through. |
| `Subscription subscribe(AppendListener listener)` | Notified after appends to this stream. |
| `Subscription subscribe(BookmarkListener listener)` | Notified after bookmark placements. |
| `void placeBookmark(String reader, EventReference reference, Tags tags)` | Records the last event the reader handled. |
| `void placeBookmark(String reader, EventReference reference, EventReference readUpTo, Tags tags)` | Records the last handled event and how far the reader has read. |
| `void placeReadPosition(String reader, EventReference readUpTo, Tags tags)` | Records a read position only; never clears a handled reference. |
| `Optional<Bookmark> findBookmark(String reader)` | The reader's whole bookmark. The resume point is `findBookmark(r).flatMap(Bookmark::reference)`. |
| `Optional<EventReference> removeBookmark(String reader)` | Removes the bookmark; answers the handled event it named, if any. |
| `List<Bookmark> getBookmarks()` | Snapshot of every bookmark in the store, not scoped to this stream. |
| `void close()` | Ends this stream's subscriptions. Not terminal: query, append and subscribe keep working. |

A query returns a `List` read in full into heap. Bound it with `EventQuery.limit(n)`, or page with `page(...)`
or a `Projector`.

## EventSink

`org.sliceworkz.eventstore.stream.EventSink<E>`. The write side of a stream. Every form returns the appended
events, typed, with their assigned references; an append swallowed as an idempotent retry returns an empty list.

| Method | Meaning |
|---|---|
| `append(EphemeralEvent<? extends E> event)` | Unconditional append of one event. |
| `append(List<? extends EphemeralEvent<? extends E>> events)` | Unconditional append of a batch, stored atomically. |
| `append(AppendCriteria criteria, EphemeralEvent<? extends E> event)` | Conditional append of one event. |
| `append(AppendCriteria criteria, List<? extends EphemeralEvent<? extends E>> events)` | Conditional append of a batch. The method an implementor overrides. |

An unconditional append is the same as `append(AppendCriteria.none(), ...)`.

## EventStream

`org.sliceworkz.eventstore.stream.EventStream<E>` extends `EventSource<E>` and `EventSink<E>`.

| Method | Meaning |
|---|---|
| `EventStreamId id()` | The id the stream was opened with. |

A stream opened on a wildcard id (`anyContext()`, `anyPurpose()`) reads across every stream it covers and
refuses `append` with `IllegalArgumentException`.

## EventStreamId

`record EventStreamId(String context, String purpose)` in `stream`.

| Member | Meaning |
|---|---|
| `DEFAULT_PURPOSE` | `"default"` |
| `static forContext(String context)` | A stream of that context with the default purpose. |
| `static anyContext()` | Wildcard: every stream of the storage. Read-only. |
| `withPurpose(String purpose)` | Same context, given purpose. |
| `anyPurpose()` | Same context, every purpose. Read-only. |
| `defaultPurpose()` | Same context, purpose `"default"`. |
| `isAnyContext()`, `isAnyPurpose()` | Whether the id is a wildcard on that part. |
| `covers(EventStreamId stream)` | Whether this id matches the given stream. |
| `toString()` | `context#purpose`. |

## EventPage

`record EventPage<E>(List<Event<E>> events, long storedEventCount, Optional<EventReference> lastStoredEventReference)` in `stream`.

| Member | Meaning |
|---|---|
| `events()` | The events read, after upcasting. |
| `storedEventCount()` | How many stored events the page read. |
| `lastStoredEventReference()` | Reference of the last stored event read: the cursor for the next page. |
| `isExhausted()` | True when no stored event was read. An empty `events()` is not the same: those stored events may upcast into nothing. |

A page shorter than its limit is the last one.

## AppendCriteria

`record AppendCriteria(EventFilter eventFilter, Optional<EventReference> expectedLastEventReference)` in `stream`.
An append under criteria fails with `OptimisticLockingException` when an event matching the filter was stored
after the reference.

| Member | Meaning |
|---|---|
| `static none()` | No check: the filter matches nothing. Same as an unconditional append. |
| `static of(EventFilter filter, EventReference reference)` | Check the filter after the reference; `null` reference means "I decided on an empty boundary". |
| `static of(EventQuery query, EventReference reference)` | Takes the query's filter only, never its read bound. |
| `isNone()` | True only when the filter is match-none. |

The canonical constructor prunes filter items against the reference: an item bounded `until` the reference or
earlier is removed, an `after` at or before it is dropped. With no reference nothing is pruned.

## AppendListener and BookmarkListener

Both in `stream`. Notified after the commit, on a notification thread, never inside a transaction.

| Method | Meaning |
|---|---|
| `EventReference AppendListener.eventsAppended(EventReference atLeastUntil)` | Events up to at least this reference were appended. Return how far you processed; `null` counts as caught up. |
| `void BookmarkListener.bookmarkUpdated(String reader, EventReference processedUntil)` | A reader placed a bookmark. |
| `default void BookmarkListener.readPositionUpdated(String reader, EventReference readUpTo)` | A reader moved its read position only. |

`Projector` implements `AppendListener`.

## Subscription

`org.sliceworkz.eventstore.stream.Subscription`, `AutoCloseable`. Returned by `subscribe(...)`.

| Method | Meaning |
|---|---|
| `void close()` | Ends this one subscription. Idempotent. The last one closed releases the stream from the storage. |
| `boolean isActive()` | False once closed, or once the stream or store ended it. |

## Event

`record Event<E>(EventStreamId stream, EventType type, EventType storedType, EventReference reference, E data, Tags tags, Instant timestamp)` in `events`.

| Member | Meaning |
|---|---|
| `stream()` | The stream the event is stored in. |
| `type()` | The current type of `data`. |
| `storedType()` | The type it is stored under; differs from `type()` only for an upcast event. |
| `reference()` | Its position in the store's order. |
| `data()` | The domain event. |
| `tags()` | The stored tags. |
| `timestamp()` | When the store persisted it, on the storage's clock. |
| `withTags(Tags tags)` | A copy with other tags. |
| `static of(E data, Tags tags)` | Makes an `EphemeralEvent` to append. |
| `static of(EventStreamId, EventReference, EventType, EventType, E, Tags, Instant)` | Makes a full `Event`; for backends and tests. |

## EphemeralEvent

`record EphemeralEvent<E>(EventType type, E data, Tags tags, String idempotencyKey)` in `events`. An event with no
stream, reference or timestamp yet.

| Member | Meaning |
|---|---|
| `static of(E data, Tags tags)` | An event with its type taken from the data's class. Same as `Event.of(data, tags)`. |
| `withTags(Tags tags)` | A copy with other tags. |
| `withIdempotencyKey(String key)` | A copy carrying an idempotency key, scoped to the stream it is appended to. |

## EventReference and EventId

`record EventReference(EventId id, long position, long tx, int index)` in `events`, `Serializable`. The total
order is `(tx, position, index)`; `index` tells apart the events one stored event upcasts into.

| Member | Meaning |
|---|---|
| `happenedBefore(EventReference other)` | Earlier in `(tx, position, index)` order. |
| `happenedAfter(EventReference other)` | Later in `(tx, position, index)` order. |
| `storedEventHappenedAfter(EventReference other)` | Later over `(tx, position)` only: compares stored events. |
| `withIndex(int index)` | Same stored event, other index. |
| `static of(EventId id, long position, long tx, int index)` | Builds a reference. |
| `static of(EventId id, long position, long tx)` | Builds a reference with index 0. |
| `static create(long position, long tx)` | A reference with a new random id; used when appending. |
| `toString()` | `<id>:<tx>:<position>[:<index>]`, index left out when 0. |
| `static fromString(String value)` | Parses that form. `IllegalArgumentException` on bad input. |

`record EventId(String value)`, `Serializable`:

| Member | Meaning |
|---|---|
| `static create()` | A new id from a random UUID. |
| `static of(String value)` | An id from a string; `null` or blank is `IllegalArgumentException`. |

## EventType and @EventName

`record EventType(String name)` in `events`, `Serializable`. The stored name of an event: the class's simple name,
or the value of `@EventName` on the class. It is wire format and global to a storage.

| Member | Meaning |
|---|---|
| `static of(Class<?> clazz)` | The stored name of the class. |
| `static named(String name)` | A type from a stored name, literal. |

| Annotation | Element | Meaning |
|---|---|---|
| `@EventName` | `String value()` | The name instances of the class are stored under. Not inherited. |
| `@LegacyEvent` | `Class<? extends Upcaster<?,?>> upcaster()` | Marks a stored shape that is upcast on the read. |

`Upcaster<LEGACY, TARGET>` has one abstract method, `List<TARGET> upcast(LEGACY legacyEvent)`, and
`Set<Class<? extends TARGET>> targetTypes()`, which defaults to the `TARGET` type argument when it names one
event class.

## Tag and Tags

`record Tag(String key, String value)` in `events`. Stored as `key:value`.

| Member | Meaning |
|---|---|
| `SEPARATOR` | `':'` |
| `static of(String key)` | A flag tag with no value. |
| `static of(String key, String value)` | A tag. A `':'` in the key, surrounding whitespace or empty parts are `IllegalArgumentException`. |
| `static of(String key, int value)`, `of(String key, long value)` | A tag with a numeric value. |
| `static parse(String string)` | Parses `key:value`, splitting on the first `':'`. Lenient. |
| `toString()` | `key:value`, the wire format. |

`record Tags(Set<Tag> tags)` in `events`. A set: repeats are removed, a `null` tag is refused.

| Member | Meaning |
|---|---|
| `static none()` | No tags. |
| `static of(Tag... tags)` | From tags. |
| `static of(String key, String value)` | One tag. |
| `static of(String key, String value, String... more)` | Alternating keys and values; an odd count is refused. |
| `static of(String key, int value)`, `of(String key, long value)` | One numeric tag. |
| `static parse(String... values)` | Parses `key:value` strings. |
| `tag(String key)` | The one tag with that key. `IllegalStateException` when several carry it. |
| `tags(String key)` | Every tag with that key. |
| `containsAll(Tags other)` | Whether every tag of `other` is here. |
| `merge(Tags other)` | Union of both. |
| `toStrings()` | The tags in wire format. |

Matching is exact containment: `Tag.of("customer")` does not match `Tag.of("customer", "123")`.

## Tagged and TagRequirement

`interface Tagged` in `events`, implemented by event data that states its own tags. At append, the stored tags
are the caller's merged with `eventTags()`, and every requirement is checked before anything is written.

| Member | Meaning |
|---|---|
| `Tags eventTags()` | Tags the payload states. Never `null`; `Tags.none()` for none. |
| `default Set<TagRequirement> tagRequirements()` | How many distinct tags per key the stored event must carry. Default: none. |
| `static Tags tagsStatedBy(Object data)` | The tags data states, or none if it is not `Tagged`. |
| `static Optional<String> unmetTagRequirements(Object data, Tags tags)` | A description of what the tags fail, or empty. |

`record TagRequirement(String key, int min, int max)`:

| Member | Meaning |
|---|---|
| `UNBOUNDED` | `Integer.MAX_VALUE` |
| `static of(String key)` | One or more. |
| `exactlyOne()`, `exactly(int n)`, `between(int min, int max)`, `atMostOne()` | Narrow the count. |
| `isMetBy(Tags tags)` | Whether the tags meet it. |
| `occurrence()` | The count in words, for messages. |

## Bookmark

`record Bookmark(String reader, Optional<EventReference> reference, Optional<EventReference> readUpTo, Tags tags, Instant updatedAt)` in `events`.

| Member | Meaning |
|---|---|
| `reference()` | Last event the reader handled. Empty for a reader that has read but handled nothing. The resume point. |
| `readUpTo()` | How far the reader has read, relevant events or not. Never a resume point. |
| `readUpToOrReference()` | The later position to count lag from. |
| `tags()` | Metadata given when the bookmark was placed. |
| `updatedAt()` | When it was last placed, on the storage's clock. |

## EventFilter

`record EventFilter(List<EventFilterItem> items)` in `query`. Which events are relevant: a union of items, each
naming event types, tags and optional bounds. A filter carries no direction, limit or read bound.

**Factories**

| Method | Meaning |
|---|---|
| `matchAll()` | Every event. |
| `matchNone()` | No event. |
| `forTypes(Class<?>... classes)` | Events of these classes. A sealed interface stands for every type under it; a non-sealed interface is refused. |
| `forTypes(EventType... types)` | Events with these stored names, literal. |
| `forTags(Tags tags)`, `forTags(Tag... tags)`, `forTags(String key, String value)` | Events carrying all these tags, any type. |
| `of(EventTypesFilter types, Tags tags)` | One item. |
| `of(EventFilterItem... items)` | A union of items. |

**Narrowing and combining** (each applies to every item)

| Method | Meaning |
|---|---|
| `tagged(Tags tags)`, `tagged(Tag... tags)`, `tagged(String key, String value)` | Also require these tags. |
| `after(EventReference after)` | Exclusive lower bound; replaces one, `null` removes it. |
| `until(EventReference until)` | Inclusive upper bound; replaces one, `null` removes it. |
| `afterIfLater(EventReference after)` | Raises the lower bound only if later. |
| `untilIfEarlier(EventReference until)` | Lowers the upper bound only if earlier. |
| `or(EventFilter other)` | Union; each item keeps its own bounds. |

**Inspection**

| Method | Meaning |
|---|---|
| `matches(Event<?> event)`, `matches(StoredEvent event)`, `matches(EventType, Tags, EventReference)` | Whether an event matches. |
| `isMatchNone()`, `isMatchAll()` | Whether the filter is one of the two extremes. |
| `isBounded()` | Whether any item carries a bound. |

Bounds compare stored events in `(tx, position)` order, the same forwards and backwards.

`record EventFilterItem(EventTypesFilter eventTypes, Tags tags, EventReference after, EventReference until)`
has `matches(...)`, `withinBounds(EventReference)`, `isBounded()` and `withBounds(after, until)`.

`record EventTypesFilter(Set<EventType> eventTypes)` has `any()`, `of(Class<?>...)`, `of(List<Class<?>>)`,
`of(Set<EventType>)` and `matches(EventType)`.

## EventQuery and Limit

`record EventQuery(EventFilter filter, Direction direction, Limit limit, EventReference notAfter)` in `query`.
How a filter is read.

| Member | Meaning |
|---|---|
| `static of(EventFilter filter)` | Forward, unlimited, no read bound. |
| `backwards()` | Read newest first. |
| `limit(long n)`, `limit(Limit limit)` | Read at most n stored events; pushed into storage. |
| `notAfter(EventReference ref)` | Inclusive read bound; replaces one. Never part of a consistency boundary. |
| `isBackwards()` | Whether the direction is `BACKWARD`. |
| `filter()`, `direction()`, `limit()`, `notAfter()` | The components. |

`enum EventQuery.Direction`: `FORWARD`, `BACKWARD`.

`record Limit(Long value)`:

| Member | Meaning |
|---|---|
| `static none()` | No limit. |
| `static to(long value)`, `to(int value)` | A limit. |
| `isSet()`, `isNotSet()` | Whether a value is set. |
| `orIfLower(long value)`, `orIfLower(Limit limit)` | The lower of the two. |

## EventHandler, Projection and BatchAwareProjection

| Type | Package | Method | Meaning |
|---|---|---|---|
| `EventHandler<E>` | `events` | `void when(Event<E> event)` | Handles one event. The only handler method. |
| `Projection<E>` extends `EventHandler<E>` | `projection` | `EventFilter eventFilter()` | Which events the projection reads. Abstract. |
| | | `default EventQuery eventQuery()` | `EventQuery.of(eventFilter())`. Override only for a read that is not forward and unlimited. |
| | | `default EventQuery initQuery()` | Savepoint read run first; match-none by default. Ignored when the projector bookmarks. |
| `BatchAwareProjection<E>` extends `Projection<E>` | `projection` | `void beforeBatch()` | A batch starts. |
| | | `void afterBatch(Optional<EventReference> lastEventReference)` | Commit the batch; the bookmark is placed after it returns. |
| | | `void cancelBatch()` | The batch failed; roll back. Not called after an `afterBatch` that threw. |

## Projector

`class Projector<E> implements AppendListener` in `projection`. Reads a source in batches and hands each event to
a projection.

| Method | Meaning |
|---|---|
| `static Builder<E> from(EventSource<E> source)` | Starts a builder. `null` is `IllegalArgumentException`. |
| `ProjectorMetrics run()` | Projects everything after the current position, in batches. |
| `ProjectorMetrics runSingleBatch()` | Projects one batch. |
| `ProjectorMetrics runUntil(EventReference until)` | Projects up to a stored event, inclusive. |
| `Projector<E> readBookmark()` | Reads the bookmark now; no bookmark resets to the start. |
| `Optional<Duration> deferredReadUpToDueIn()` | When a held-back read-position move is due. |
| `EventQuery eventQuery()` | The projection's query. |
| `ProjectorMetrics accumulatedMetrics()` | Totals across runs; safe to read from another thread. |
| `EventReference eventsAppended(EventReference atLeastUntil)` | The `AppendListener` callback; runs the projector. |

Every run failure is a `ProjectorException`; see [Exceptions](/eventstore/reference/exceptions/#projectorexception).

`record ProjectorMetrics(long eventsStreamed, long eventsHandled, long queriesDone, EventReference lastEventReference, EventReference mostRecentEventReference)`,
with `add(ProjectorMetrics)`, `empty()` and `skipUntil(EventReference)`.

**`Projector.Builder`**

| Method | Default | Meaning |
|---|---|---|
| `into(Projection<E> projection)` | required | The projection to feed. `build()` without one is `IllegalStateException`. |
| `startingAfter(EventReference after)` | the beginning | Where to start when there is no bookmark to resume from. |
| `inBatchesOf(int n)` | `DEFAULT_MAX_EVENTS_PER_QUERY` = 500 | Stored events per page; at least 1. |
| `subscribe()` | off | Subscribe to the source and run on every append. Lives until the source is closed. |
| `bookmarkAs(String reader)` | no bookmark | Record progress as this reader's bookmark after every batch. |
| `bookmarkAs(String reader, Tags tags)` | | The same, with tags on the bookmark. |
| `readBookmarkOnce()` | read before every run | Read the bookmark before the first run only. Needs a reader. |
| `readBookmarkOnRequest()` | | Never read it unless `readBookmark()` is called. Needs a reader. |
| `resumeAfterReadPosition()` | off | While the bookmark names no handled event, resume after its read position. |
| `idleBookmarkInterval(Duration)` | `DEFAULT_IDLE_BOOKMARK_INTERVAL` = 2s | How often a run that handled nothing may move the read position. `Duration.ZERO` for every run. |
| `named(String name)` | the projection's simple class name | Name its `ProjectorBatch` observations carry. Plays no part in bookmarking. |
| `build()` | | Builds the projector. |
