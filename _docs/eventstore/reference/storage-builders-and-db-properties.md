---
title: "Storage builders and db.properties"
description: "Every setting of the three storage builders with its default, the db.properties format and where it is looked up, and the shredding key stores."
library: eventstore
kind: reference
order: 2
related:
  - /eventstore/how-to/configure-postgresql-storage/
  - /eventstore/how-to/start-and-close-a-store/
  - /eventstore/how-to/erase-personal-data/
---

A storage is obtained from its builder only; the implementation classes are not public. Every builder ends in
`build()`, which returns the storage, or `buildStore()`, which returns an `EventStore` that owns the storage and
closes it when the store is closed. An observer and a shredding codec given to a storage builder travel with the
storage, so `EventStore.on(storage).build()` picks them up the same way `buildStore()` does.

| Backend | Artifact | Entry point | `build()` returns |
|---|---|---|---|
| In memory | `sliceworkz-eventstore-infra-inmem` | `InMemoryEventStorage.newBuilder()` | `EventStorage` |
| In memory, persisted to JSON files | `sliceworkz-eventstore-infra-inmem-fs` | `InMemoryFsEventStorage.newBuilder()` | `EventStorage` |
| PostgreSQL | `sliceworkz-eventstore-infra-postgres` | `PostgresEventStorage.newBuilder()` | `PostgresEventStorage` |

## InMemoryEventStorage.Builder

`org.sliceworkz.eventstore.infra.inmem.InMemoryEventStorage`. Correct like PostgreSQL, but an unindexed linear
scan: use it for development and tests, never to size an application.

| Method | Default | Meaning |
|---|---|---|
| `name(String name)` | `inmem-<identity hash>` | Name in logs and observations. Must not be null or blank. |
| `resultLimit(int absoluteLimit)` | none | Hard ceiling on the events any query may return; above it the query throws `EventStorageException`. Must be positive. |
| `observer(EventStoreObserver observer)` | `EventStoreObserver.NOOP` | Observer of the storage and of stores built on it. `null` is refused. |
| `shredding(ShreddingKeyStore keyStore)` | no shredding | Protect `Shreddable` values with AES-256-GCM, keys in this store. |
| `shredding(ShreddingCodec codec)` | no shredding | Protect `Shreddable` values with your own codec. |
| `shreddableValuePlacement(ShreddableValuePlacement placement)` | `EMBEDDED` | Where new ciphertext is written: in the payload, or beside the event (`DETACHED`). |
| `detachedValueStore(DetachedValueStore store)` | a map in memory | Where detached values are kept. |
| `initialEvents(List<StoredEvent> events)` | none | Events to preload at construction. |
| `initialBookmarks(Map<String, Bookmark> bookmarks)` | none | Bookmarks to preload at construction. |
| `onEventsStored(Consumer<List<StoredEvent>> listener)` | none | Told of the events of every append and import as they are stored, for a storage that persists them. |
| `build()` | | The storage. |
| `buildStore()` | | A store that owns the storage. |

Without `resultLimit`, a query that carries no limit of its own reads every matching event into heap.

## InMemoryFsEventStorage.Builder

`org.sliceworkz.eventstore.infra.inmem.fs.InMemoryFsEventStorage`. The in-memory backend, with every event and
bookmark also written to a file as it happens and loaded again at start. Events go under `<directory>/events/`,
bookmarks under `<directory>/bookmarks/`. Each file is written whole to a `.tmp` beside it and renamed into place.

| Method | Default | Meaning |
|---|---|---|
| `directory(Path directory)`, `directory(String directory)` | `eventstore-data` | Base directory, created if missing. |
| `name(String name)` | `inmem-fs-<identity hash>` | Name in logs and observations. |
| `resultLimit(int absoluteLimit)` | none | As for the in-memory builder. |
| `observer(EventStoreObserver observer)` | `EventStoreObserver.NOOP` | As for the in-memory builder. |
| `shredding(ShreddingKeyStore keyStore)` | no shredding | AES-256-GCM with keys in this store. Use `InMemoryFsShreddingKeyStore` so keys survive a restart too. |
| `shredding(ShreddingCodec codec)` | no shredding | Your own codec. |
| `shreddableValuePlacement(ShreddableValuePlacement placement)` | `EMBEDDED` | As for the in-memory builder. `null` is `IllegalArgumentException`. |
| `build()` | | The storage. |
| `buildStore()` | | A store that owns the storage. |

`InMemoryFsEventStorage.HEALTH_DIRECTORIES` is the name of its extra health check; see
[Health checks and observations](/eventstore/reference/health-checks-and-observations/#health-checks-per-backend).

## PostgresEventStorage.Builder

`org.sliceworkz.eventstore.infra.postgres.PostgresEventStorage`. Requires PostgreSQL 16 or later with the
`btree_gin` extension. The JDBC driver `org.postgresql:postgresql` is a `provided` dependency: add it yourself.

| Method | Default | Meaning |
|---|---|---|
| `name(String name)` | `psql` | Name in logs and observations. |
| `dataSource(DataSource dataSource)` | built from `db.properties` | The main pool. A `DataSource` you pass is never closed by the storage. |
| `monitoringDataSource(DataSource dataSource)` | the main `DataSource` | Connections for the two LISTEN/NOTIFY monitors. Must not go through a transaction pooler such as pgbouncer. |
| `configuration(Properties properties)` | | The `db.properties` content directly. Ignored when a `dataSource` is set. |
| `configuration(Path file)` | | This file, consulting none of the default locations. |
| `prefix(String prefix)` | `""` | Table name prefix, so several stores share one schema (`tenant1_events`, `tenant1_bookmarks`). Folded to lower case. |
| `resultLimit(int absoluteLimit)` | none | Hard ceiling on the events any query may return; above it the query throws `EventStorageException`. |
| `databaseInitMode(DatabaseInitMode mode)` | `ENSURE` | How the schema is handled at start; see below. `null` is refused. |
| `ensureDatabase()` | | Same as `databaseInitMode(ENSURE)`. |
| `validateDatabase()` | | Same as `databaseInitMode(VALIDATE)`. |
| `recreateDatabase()` | | Same as `databaseInitMode(RECREATE)`. Drops data. |
| `notificationStartupTimeout(Duration timeout)` | `DEFAULT_NOTIFICATION_STARTUP_TIMEOUT` = 10s | How long `build()` waits for LISTEN/NOTIFY before closing the storage and throwing `EventStorageException`. |
| `lockTimeout(Duration timeout)` | `DEFAULT_LOCK_TIMEOUT` = 10s | How long an append waits for its stream's advisory lock (also the per-lease lock). Expiry fails the append with SQLSTATE `55P03`, nothing written. |
| `notificationProbeInterval(Duration interval)` | `DEFAULT_NOTIFICATION_PROBE_INTERVAL` = 30s | Silence on a monitoring connection before it is probed and, if it does not answer, replaced. |
| `shreddableValuePlacement(ShreddableValuePlacement placement)` | `EMBEDDED` | Where new ciphertext is written. Both forms are read whatever the setting. |
| `observer(EventStoreObserver observer)` | `EventStoreObserver.NOOP` | Observer of the storage, its notification channels, and stores built on it. |
| `poolMetrics(MetricsTrackerFactory factory)` | none | HikariCP's own metrics tracker, applied to the main and monitoring pool when they are HikariCP pools. |
| `shredding()` | no shredding | AES-256-GCM with keys in `<prefix>shredding_keys` on the main `DataSource`. |
| `shredding(ShreddingKeyStore keyStore)` | no shredding | AES-256-GCM with keys elsewhere. You own and close the key store. |
| `shredding(ShreddingCodec codec)` | no shredding | Your own codec, for example one that keeps keys in an HSM. |
| `build()` | | Builds, initialises the schema, checks the store was not restored into a younger cluster, starts the monitors and waits for them. |
| `buildStore()` | | A store that owns the storage and the pools the builder created. |

`build()` detects the server version: from PostgreSQL 18 on, ids come from the server's `uuidv7()`; on older
servers they are generated in Java and need `com.github.f4b6a3:uuid-creator` on the classpath (an optional
dependency of the artifact).

The returned `PostgresEventStorage` adds `boolean isNotificationsAvailable()`: true while both monitors hold a live
`LISTEN`.

### DatabaseInitMode

`org.sliceworkz.eventstore.infra.postgres.DatabaseInitMode`.

| Value | What `build()` does |
|---|---|
| `NONE` | Assumes the schema exists. No validation, no creation. For a schema managed elsewhere. |
| `VALIDATE` | Checks every required object exists and is correctly defined; `EventStorageException` if not. Changes nothing. |
| `ENSURE` | Creates missing objects, brings functions and triggers up to date, then validates. The default; safe to run repeatedly and concurrently. Not a migration tool. |
| `RECREATE` | Drops every event store object and creates them again. Test environments only. |

### Constants

| Constant | Value |
|---|---|
| `PostgresEventStorage.Builder.DEFAULT_NOTIFICATION_STARTUP_TIMEOUT` | `Duration.ofSeconds(10)` |
| `PostgresEventStorage.Builder.DEFAULT_LOCK_TIMEOUT` | `Duration.ofSeconds(10)` |
| `PostgresEventStorage.Builder.DEFAULT_NOTIFICATION_PROBE_INTERVAL` | `Duration.ofSeconds(30)` |
| `PostgresEventStorage.HEALTH_*` | Health check names; see [Health checks and observations](/eventstore/reference/health-checks-and-observations/#health-checks-per-backend). |

## db.properties

Read when the PostgreSQL builder is given neither a `dataSource` nor a `configuration`. The builder takes the
first of these it finds, and never walks into parent directories:

| Order | Location |
|---|---|
| 1 | The file named by the system property `eventstore.db.config` (`-Deventstore.db.config=/path/to/db.properties`) |
| 2 | The file named by the environment variable `EVENTSTORE_DB_CONFIG` |
| 3 | `./db.properties` in the working directory |
| 4 | `db.properties` at the root of the classpath (`src/main/resources/db.properties` in Maven) |

When nothing is found, `build()` throws `EventStorageException` naming every location it tried. A location named
by the system property or the environment variable that does not exist is an error too.

The file holds two sections, each turned into a HikariCP pool:

| Section | Used for | Required |
|---|---|---|
| `db.pooled.*` | The main pool: queries, appends, bookmarks, leases | yes; without it `build()` fails |
| `db.nonpooled.*` | The LISTEN/NOTIFY monitor connections | no; defaults to the pooled one |

Within a section, a key is a HikariCP property set through its setter (`url` maps to `jdbcUrl`); a key under
`datasource.` is handed to the PostgreSQL JDBC driver as is. A property's value never appears in an error message
or log line, only its key.

```properties
db.pooled.url=jdbc:postgresql://<host>/<db>
db.pooled.username=<user>
db.pooled.password=<password>
db.pooled.leakDetectionThreshold=2000
db.pooled.maximumPoolSize=25
db.pooled.datasource.sslmode=require
db.pooled.datasource.channelBinding=require

db.nonpooled.url=jdbc:postgresql://<host>/<db>
db.nonpooled.username=<user>
db.nonpooled.password=<password>
db.nonpooled.leakDetectionThreshold=70000
db.nonpooled.maximumPoolSize=2
db.nonpooled.datasource.sslmode=require
db.nonpooled.datasource.channelBinding=require
```

Pools the builder creates from this file belong to the storage and are closed with it.

## Shredding key stores

A key store holds the keys that seal `Shreddable` values; destroying a subject's keys erases its data. Pass one to
a builder's `shredding(ShreddingKeyStore)`, or wrap it yourself with `AesGcmShreddingCodec.over(keyStore)`. A key
store you construct is yours to close.

| Class | Artifact | Construction | Keeps keys |
|---|---|---|---|
| `org.sliceworkz.eventstore.infra.inmem.shredding.InMemoryShreddingKeyStore` | `infra-inmem` | `new InMemoryShreddingKeyStore()` | In memory; gone with the process |
| `org.sliceworkz.eventstore.infra.inmem.fs.shredding.InMemoryFsShreddingKeyStore` | `infra-inmem-fs` | `new InMemoryFsShreddingKeyStore(Path directory)`, `new InMemoryFsShreddingKeyStore(String directory)` | In `<directory>/keys.jsonl` (`KEYS_FILE_NAME`) |
| `org.sliceworkz.eventstore.infra.postgres.shredding.PostgresShreddingKeyStore` | `infra-postgres` | see below | In `<prefix>shredding_keys` |

**`PostgresShreddingKeyStore`**

| Factory or constructor | Meaning |
|---|---|
| `static on(DataSource dataSource)` | Key store with no table prefix. |
| `static on(DataSource dataSource, String prefix)` | Key store using the storage's table prefix. |
| `new PostgresShreddingKeyStore(DataSource, String prefix)` | Same as `on(dataSource, prefix)`. |
| `new PostgresShreddingKeyStore(DataSource, String prefix, Duration cacheTtl)` | With a key cache time-to-live. |
| `new PostgresShreddingKeyStore(DataSource, String prefix, Duration cacheTtl, int maxCachedKeys)` | With a cache size bound too. |
| `cacheTtl()`, `maxCachedKeys()` | The cache settings in force. |
| `close()` | Releases the key store; the `DataSource` stays open. |

| Constant | Value | Meaning |
|---|---|---|
| `DEFAULT_CACHE_TTL` | `Duration.ofHours(1)` | How long a resolved key is cached: the bound on how long an erasure takes to reach another instance. |
| `DEFAULT_MAX_CACHED_KEYS` | `10_000` | Most keys cached at once, least recently used evicted. |

### Codecs

`org.sliceworkz.eventstore.shredding`.

| Factory | Meaning |
|---|---|
| `AesGcmShreddingCodec.over(ShreddingKeyStore keyStore)`, `new AesGcmShreddingCodec(keyStore)` | The shipped codec: AES-256-GCM (`ALGORITHM` = `"A256GCM"`, `KEY_BITS` = 256). |
| `ShreddingCodec.withholdingAll()` | Holds no keys: every protected value reads as `Withheld`, sealing fails with `ShreddingException`, erasure is `UnsupportedOperationException`. For a reader of typed events that needs none of the personal data. |
| `codec.restrictedTo(Set<String> categories)` | Seals and opens only the given categories: a value of another category reads as `Withheld`, and appending one fails. Erasure and audit pass through whole. |

### ShreddableValuePlacement

`EventStorage.ShreddableValuePlacement`, in `org.sliceworkz.eventstore.spi`.

| Value | Meaning |
|---|---|
| `EMBEDDED` | The ciphertext is part of the event's payload and stays there, unreadable, after an erasure. |
| `DETACHED` | The payload holds a label and a reference; the ciphertext is stored beside the event in the same transaction and deleted on erasure. |

A storage reads both forms whatever its setting, so changing it needs no migration.
