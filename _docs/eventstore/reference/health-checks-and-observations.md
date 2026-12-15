---
title: "Health checks and observations"
description: "The storage health checks each backend reports, and every observer callback, observation and outcome the store reports."
library: eventstore
kind: reference
order: 4
related:
  - /eventstore/how-to/monitor-with-prometheus-and-grafana/
  - /eventstore/how-to/start-and-close-a-store/
  - /eventstore/concepts/ordering-and-visibility-on-postgresql/
---

Two separate things tell an application how a store is doing. A **health check** answers "how is the storage
now", when asked: `EventStorage.health()`. An **observer** is told of every operation as it happens:
`EventStoreObserver`. Both live in `org.sliceworkz.eventstore.observability`, in `sliceworkz-eventstore-api`. The
library names no metrics or tracing library; an observer turns observations into whatever the application uses.

## Health

### EventStorage.health

| Method | Meaning |
|---|---|
| `StorageHealth health()` | `health(DEFAULT_HEALTH_TIMEOUT)`. |
| `StorageHealth health(Duration timeout)` | Checks now, waiting at most `timeout` for any check that leaves the process. A timeout that is not positive is `IllegalArgumentException`. |
| `EventStorage.DEFAULT_HEALTH_TIMEOUT` | `Duration.ofSeconds(2)` |

Rules every backend keeps:

- It never throws on account of the storage. A closed storage answers `DOWN` under `open` and asks nothing else.
- It returns within its timeout. A database probe still running is waited on again by the next call, never
  joined by a second probe.
- It is not observed and not cached. Pacing, caching and mapping a status to an HTTP code are the caller's.
- A third-party storage that does not implement it answers one check named `health`, status `UNKNOWN`.

### StorageHealth, HealthCheck and HealthStatus

`record StorageHealth(String storage, List<HealthCheck> checks)`

| Member | Meaning |
|---|---|
| `storage()` | The storage's name. |
| `checks()` | One check per aspect the backend can judge, in order. |
| `status()` | The worst status of the checks; `UNKNOWN` when there are none. Derived, never stored. |
| `check(String name)` | The check with that name, if reported. |

`record HealthCheck(String name, HealthStatus status, String message, Map<String, Object> details)`

| Member | Meaning |
|---|---|
| `OPEN` | `"open"`, the name of the check every backend reports. |
| `static open(boolean open)` | `UP` while open, `DOWN` once closed. |
| `static up(String name, Map<String, Object> details)` | A check that found nothing wrong. |
| `static of(String name, HealthStatus status, String message, Map<String, Object> details)` | Any check. Details must be JSON scalars; order is kept. |

`enum HealthStatus`, ordered from best to worst:

| Value | Meaning |
|---|---|
| `UP` | Working as it should. |
| `UNKNOWN` | The storage does not say: it reports no health, or a check could not be made. |
| `DEGRADED` | Reads and writes work; something the application relies on does not. A restart fixes none of it. |
| `DOWN` | The storage cannot serve reads or writes: closed, or its database does not answer. |

`isWorseThan(HealthStatus other)` compares two statuses; `static worst(Collection<HealthStatus>)` picks the worst.

### Health checks per backend

| Backend | Constant | Name | `UP` | Not up |
|---|---|---|---|---|
| all | `HealthCheck.OPEN` | `open` | open | `DOWN` once closed |
| in memory, file-backed | `InMemoryFsEventStorage.HEALTH_DIRECTORIES` | `directories` | both directories writable; details `events`, `bookmarks` (paths) | `DOWN` when the events or bookmarks directory is missing or not writable |
| PostgreSQL | `PostgresEventStorage.HEALTH_DATABASE` | `database` | a pooled connection answered `SELECT 1`; detail `roundTripMicros` | `DOWN` when it fails (details `error`, `sqlState`) or does not answer in time (`timeoutMillis`, `inFlightMillis`); `UNKNOWN` when interrupted |
| PostgreSQL | `PostgresEventStorage.HEALTH_EVENT_APPENDED_NOTIFICATIONS` | `eventAppendedNotifications` | the append monitor holds a live `LISTEN` | `DEGRADED` while it does not: appends succeed, no subscriber is woken |
| PostgreSQL | `PostgresEventStorage.HEALTH_BOOKMARK_PLACED_NOTIFICATIONS` | `bookmarkPlacedNotifications` | the bookmark monitor holds a live `LISTEN` | `DEGRADED` while it does not: bookmarks are placed, none is announced |
| PostgreSQL | `PostgresEventStorage.HEALTH_VISIBILITY` | `visibility` | no append notification withheld past 10 seconds; detail `withheldStreams` | `DEGRADED` once one has been withheld for 10 seconds because an older writing transaction is open in the cluster; details `withheldStreams`, `withheldForMillis` |
| PostgreSQL | `PostgresEventStorage.HEALTH_CONNECTION_POOL` | `connectionPool` | nobody waits for a connection; details `active`, `idle`, `total`, `max`, `waiting` | `DEGRADED` while anyone waits for a connection |
| PostgreSQL | `PostgresEventStorage.HEALTH_MONITORING_CONNECTION_POOL` | `monitoringConnectionPool` | as `connectionPool`, for the monitors' own pool | as `connectionPool` |

The pool checks are reported only for a started HikariCP pool, whoever created it; the monitoring one only when
the monitors have a pool of their own. The database check runs on a virtual thread of its own and touches none of
the store's tables, so it is no schema check.

`PostgresEventStorage.isNotificationsAvailable()` is the two notification checks as one boolean.

## Observer

### EventStoreObserver

`interface EventStoreObserver`. Given to a storage builder's `observer(...)` or to `EventStore.on(storage).observer(...)`.
`EventStoreObserver.NOOP` is the default wherever none is given, and allocates nothing.

| Callback | When |
|---|---|
| `<O extends Outcome> Observation.Scope<O> start(Observation<O> observation)` | An operation starts, on the caller's thread, before it does anything. Returns the operation's scope. The one abstract method. |
| `default void storageStarted(String storage)` | A backend finished its builder's `build()`. A storage that fails to start reports nothing. |
| `default void storageClosed(String storage)` | A storage was closed. Its notification channels are reported down first. |
| `default void subscriptionOpened(StreamInfo stream)` | A listener subscribed to a stream. |
| `default void subscriptionClosed(StreamInfo stream)` | A subscription ended. Opened minus closed is the live count. |
| `default void notificationChannelChanged(String storage, NotificationChannel channel, boolean listening)` | A notification channel went up or down. Down is reported from construction, so an observer knows the channel before it first works. |
| `default void visibilityStallChanged(String storage, boolean stalled)` | Appended events stayed unreadable past the threshold, or became readable again. Cleared on close. |
| `default void streamOpened(StreamInfo stream)` | A stream handle was opened. There is no `streamClosed`: a handle used only to query and append holds nothing. |
| `static EventStoreObserver contained(EventStoreObserver observer)` | Wraps an observer so what it throws is caught and logged (ERROR once, DEBUG after). The library applies it to every observer. |

`enum NotificationChannel`: `EVENT_APPENDED` (what wakes subscribed streams and projectors), `BOOKMARK_PLACED`
(what announces a reader's progress).

`record StreamInfo(String storage, EventStreamId stream, boolean typed)` describes the stream an operation runs
through; `typed` is false for a raw stream. `record StreamObservation(EventStoreObserver observer, StreamInfo stream)`
is what `EventSource.observation()` answers, and how a `Projector` reports.

### Observation.Scope

Started by `start(...)`. The store calls exactly one of `completed` and `failed`, then `close()` in a `finally`, all
on the thread that started the operation, so a span made current in `start` has everything the operation does
beneath it.

| Method | Meaning |
|---|---|
| `void completed(O outcome)` | The operation answered. A DCB conflict and a swallowed retry are answers. |
| `void failed(Throwable failure)` | The operation could not answer: a storage error, an unreadable event, a key store that is down, an `IdempotencyKeyConflictException`, a projection that threw. The throwable is the one the caller receives. |
| `void close()` | The scope ends. |

Argument refusals (a wildcard append, a repeated idempotency key, a filter naming a legacy type) happen before an
observation starts and are not reported.

### Observations

`sealed interface Observation<O extends Outcome>`. Every one except `Erase` implements `Observation.OnStream`, which
adds `stream()` and `storage()`.

| Observation | Components | Reported for | Outcome |
|---|---|---|---|
| `Append` | `stream`, `submittedPerType`, `conditional`, `idempotencyKeys` | an append of a batch | `AppendResult` |
| `Query` | `stream`, `filter`, `limit`, `direction`, `after`, `notAfter` | a query or a page, a projector's pages included | `Read` |
| `GetEvent` | `stream`, `id` | `getEventById` | `Found` |
| `Head` | `stream` | `head()` | `HeadRead` |
| `PlaceBookmark` | `stream`, `reader`, `reference`, `readUpTo` | placing a bookmark or a read position | `Done` |
| `GetBookmark` | `stream`, `reader` | reading a bookmark | `Found` |
| `ListBookmarks` | `stream` | `getBookmarks()` | `Counted` |
| `ProjectorBatch` | `stream`, `projection`, `reader`, `phase`, `batchSize`, `after` | one batch of a `Projector`; its `Query` nests beneath it | `Projected` |
| `Erase` | `storage`, `subjectType`, `subjectId`, `category`, `reason` | `erase` (empty category) or `eraseCategory` | `Erased` |

`ProjectorBatch.projection` is the projection's simple class name, or the name given to `Projector.Builder.named(...)`.
`enum ProjectorBatch.Phase`: `INIT` (the `initQuery()` savepoint read, once before the first batch), `BATCH` (a page
of `eventQuery()`).

### Outcomes

`sealed interface Outcome`. `storageTime` is the share of the operation spent inside the `EventStorage`; the rest
of the scope is serialization, upcasting and unsealing.

| Outcome | Components | Meaning |
|---|---|---|
| `Appended` (an `AppendResult`) | `storageTime`, `stored`, `storedPerType`, `last` | The batch was stored. |
| `Conflicted` (an `AppendResult`) | `storageTime`, `boundary`, `expected` | New facts matched the boundary; nothing stored. The caller receives `OptimisticLockingException`. |
| `Duplicated` (an `AppendResult`) | `storageTime`, `events` | Every idempotency key was stored before: a retry, swallowed whole. |
| `Read` | `storageTime`, `storedEventsRead`, `readPerStoredType`, `eventsReturned` | A read completed. |
| `HeadRead` | `storageTime`, `head` | A head lookup completed. |
| `Found` | `storageTime`, `found` | A lookup of one thing completed. |
| `Counted` | `storageTime`, `count` | A listing completed. |
| `Done` | `storageTime` | A write with nothing more to report completed. |
| `Projected` | `storedEventsRead`, `eventsHandled`, `last`, `bookmarked` | A projector batch was committed and, for a bookmarked projector, bookmarked. |
| `Erased` | `keysShredded`, `categories` | An erasure completed. |

The lock check runs before the idempotency check, so a stale retry answers `Conflicted`.

### Testing an observer

`RecordingObserver` in `sliceworkz-eventstore-testing` (`org.sliceworkz.eventstore.testing`) records every scope
and checks that each was completed or failed exactly once and closed in order.
