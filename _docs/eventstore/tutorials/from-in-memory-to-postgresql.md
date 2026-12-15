---
title: "From in-memory to PostgreSQL"
description: "Run the course enrollment from the previous tutorial on PostgreSQL, look at the tables it creates, and close everything in the right order."
library: eventstore
kind: tutorial
order: 3
related:
  - /eventstore/tutorials/make-a-decision-with-dcb/
  - /eventstore/how-to/configure-postgresql-storage/
  - /eventstore/how-to/start-and-close-a-store/
  - /eventstore/concepts/ordering-and-visibility-on-postgresql/
---

The enrollment you built in [Make a decision with DCB](/eventstore/tutorials/make-a-decision-with-dcb/) keeps its
events in memory, so every run starts empty. In this lesson you run the same code on PostgreSQL. Only the storage
changes: the events, the decision and the conflict handling stay exactly as they are. At the end the events survive a
restart, and you will have looked at how they are stored.

You need the project from the previous tutorial, Java 21, Maven, and Docker to run PostgreSQL.

## Step 1: start PostgreSQL

Start a PostgreSQL 18 server in a container, with a password and the default port:

```bash
docker run --name eventstore-pg -e POSTGRES_PASSWORD=secret -p 5432:5432 -d postgres:18
```

Check that it answers:

```bash
docker exec -it eventstore-pg psql -U postgres -c "select version()"
```

The library supports PostgreSQL 16 and later. 18 is the version it is built around: it generates event ids with the
server's own `uuidv7()` function. On 16 or 17 the ids are generated in Java, which needs one more dependency; step 2
shows it.

## Step 2: swap the dependency

In `pom.xml`, replace the in-memory backend with the PostgreSQL one and add the JDBC driver. The backend declares the
driver `provided`, so you choose its version; the BOM manages the Eventstore modules only.

```xml
<dependency>
    <groupId>org.sliceworkz</groupId>
    <artifactId>sliceworkz-eventstore-infra-postgres</artifactId>
</dependency>
<dependency>
    <groupId>org.postgresql</groupId>
    <artifactId>postgresql</artifactId>
    <version>42.7.15</version>
</dependency>
```

Remove `sliceworkz-eventstore-infra-inmem`. Keep `sliceworkz-eventstore-api` and `slf4j-simple`. The connection pool,
HikariCP, comes with the backend.

If you started PostgreSQL 16 or 17 instead of 18, add the UUIDv7 generator as well:

```xml
<dependency>
    <groupId>com.github.f4b6a3</groupId>
    <artifactId>uuid-creator</artifactId>
    <version>6.1.1</version>
</dependency>
```

## Step 3: tell the store where the database is

The store needs two connections to the database: a pool for reads and appends, and a small one for the monitors that
listen for new events with PostgreSQL's `LISTEN/NOTIFY`. Describe both in a file called `db.properties` in the
project directory, next to `pom.xml`:

```properties
db.pooled.url=jdbc:postgresql://localhost:5432/postgres
db.pooled.username=postgres
db.pooled.password=secret
db.pooled.maximumPoolSize=10
db.pooled.datasource.sslmode=disable

db.nonpooled.url=jdbc:postgresql://localhost:5432/postgres
db.nonpooled.username=postgres
db.nonpooled.password=secret
db.nonpooled.maximumPoolSize=2
db.nonpooled.datasource.sslmode=disable
```

Keys in a `db.pooled.` or `db.nonpooled.` section are HikariCP settings (`url`, `username`, `password`,
`maximumPoolSize`, …). Keys under `datasource.` go to the JDBC driver; here, `sslmode=disable` because the local
container has no TLS certificate.

> Keep at least one `datasource.` line in each section. In 0.16.0 a section is recognised only when it holds a key
> under `datasource.`; a `db.pooled.` section without one makes `build()` fail with "database configuration holds no
> 'db.pooled.' section".
{: .prompt-warning }

The builder reads the first of these it finds: the file named by the system property `eventstore.db.config`, the file
named by the environment variable `EVENTSTORE_DB_CONFIG`, `db.properties` in the working directory, and
`db.properties` at the root of the classpath. Maven runs your program with the project directory as its working
directory, so the file you just wrote is the one it finds. Other ways to pass the configuration, including your own
`DataSource`, are in [Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/#configuring-an-eventstore-managed-datasource-dbproperties).

## Step 4: change one line of code

In `Main.java`, swap the in-memory builder for the PostgreSQL one. Replace the import

```java
import org.sliceworkz.eventstore.infra.inmem.InMemoryEventStorage;
```

with

```java
import org.sliceworkz.eventstore.infra.postgres.PostgresEventStorage;
```

and the line that builds the store with:

```java
try ( EventStore store = PostgresEventStorage.newBuilder().buildStore() ) {
```

That is the whole change. `Enrollment.java` and the rest of `Main.java` do not change, because they only know
`EventStore` and `EventStream`.

## Step 5: run it

```bash
mvn compile exec:java -Dexec.mainClass=demo.Main
```

Before your own output you now see the library start. Among the log lines:

```text
INFO org.sliceworkz.eventstore.infra.postgres.DataSourceFactory - reading database configuration from working directory (.../db.properties)
INFO org.sliceworkz.eventstore.infra.postgres.PostgresEventStorage$Builder - PostgreSQL major version 18 detected — using native server-side uuidv7() via PostgresEventStorageImpl
INFO org.sliceworkz.eventstore.infra.postgres.PostgresEventStorageImpl - Ensuring database schema for prefix ''
INFO ...NewEventsAppendedMonitor - event append notifications are available for event storage 'psql'
INFO ...BookmarkPlacedMonitor - bookmark notifications are available for event storage 'psql'
```

In order: the configuration was found, the server version decided how event ids are made, the schema was created
(the default mode creates what is missing and leaves existing data alone), and the two listeners are up. Then the
program prints the same lines as on the in-memory store:

```text
course java-101 already exists
-- one decider at a time
enrolled alice in java-101
enrolled bob in java-101
refused carol: java-101 is full (2/2)
refused alice: alice is already enrolled
-- two deciders at once
enrolled alice in sql-101
bob may enroll: true, carol may enroll: true
bob appended
carol conflicted: a matching event was appended after position 6
refused carol: sql-101 is full (2/2)
-- an unrelated append in between
dave appended, the new course did not get in the way
```

The conflict is the same conflict. On PostgreSQL, a conditional append takes a lock for its stream, checks for
matching events after the reference, and inserts, as one step, so two deciders on two machines get the same answer
as two deciders in one process.

Now run it a second time:

```bash
mvn compile exec:java -Dexec.mainClass=demo.Main
```

```text
course java-101 already exists
course sql-101 already exists
course go-101 already exists
course java-101 already exists
-- one decider at a time
refused alice: alice is already enrolled
refused bob: bob is already enrolled
refused carol: java-101 is full (2/2)
refused alice: alice is already enrolled
-- two deciders at once
refused alice: alice is already enrolled
bob may enroll: false, carol may enroll: false
-- an unrelated append in between
course rust-101 already exists
refused dave: dave is already enrolled
```

Every decision read the facts the first run stored. Nothing in your code loaded state at startup: each decision reads
what it needs when it needs it.

## Step 6: look at the tables

Open `psql` in the container:

```bash
docker exec -it eventstore-pg psql -U postgres
```

List the tables:

```sql
\dt
```

```text
 Schema |       Name       | Type  |  Owner
--------+------------------+-------+----------
 public | bookmarks        | table | postgres
 public | detached_values  | table | postgres
 public | events           | table | postgres
 public | lease_contenders | table | postgres
 public | leases           | table | postgres
 public | shredding_keys   | table | postgres
```

Your events are in `events`; the other tables serve bookmarks, leader election and personal-data erasure, and stay
empty until you use those features. Look at the first events in the order the store reads them:

```sql
SELECT event_position, event_tx, stream_context, event_type, event_tags, event_data
FROM events
ORDER BY event_tx, event_position
LIMIT 5;
```

```text
 event_position | event_tx | stream_context |   event_type    |           event_tags            |                   event_data
----------------+----------+----------------+-----------------+---------------------------------+------------------------------------------------
              1 |      754 | learning       | CourseDefined   | {course:java-101}               | {"capacity": 2, "courseId": "java-101"}
              2 |      755 | learning       | CourseDefined   | {course:sql-101}                | {"capacity": 2, "courseId": "sql-101"}
              3 |      756 | learning       | CourseDefined   | {course:go-101}                 | {"capacity": 10, "courseId": "go-101"}
              4 |      757 | learning       | StudentEnrolled | {student:alice,course:java-101} | {"courseId": "java-101", "studentId": "alice"}
              5 |      758 | learning       | StudentEnrolled | {course:java-101,student:bob}   | {"courseId": "java-101", "studentId": "bob"}
```

Your transaction ids will differ. A few things to notice:

- **`event_type` is the record's simple name.** It is stored data: rename the record class and its old events no
  longer find a class. [Upcast or rename an event](/eventstore/how-to/upcast-or-rename-an-event/) shows how to rename
  safely.
- **`event_tags` is a text array of `key:value` strings**, indexed so that a query for one course finds its events
  without reading the others.
- **`event_data` is the record as JSON.**
- **Each event carries two ordering numbers**: a position and the id of the transaction that wrote it. The store
  orders by both, transaction first. Why both are needed, and what that means for reads, is in
  [Ordering and visibility on PostgreSQL](/eventstore/concepts/ordering-and-visibility-on-postgresql/).

Leave `psql` with `\q`.

## Step 7: close in the right order

The `try ( EventStore store = ... buildStore() )` block already closes everything. `buildStore()` creates the storage
and hands back only the store, so the store owns the storage: closing the store stops the two listener threads and
closes the connection pools the builder made from `db.properties`.

When you build the pieces yourself, you own them, and you close them in the reverse order you made them. A common
reason is an application that brings its own connection pool:

```java
import javax.sql.DataSource;

import org.sliceworkz.eventstore.EventStore;
import org.sliceworkz.eventstore.infra.postgres.PostgresEventStorage;
import org.sliceworkz.eventstore.spi.EventStorage;

import com.zaxxer.hikari.HikariDataSource;

HikariDataSource pool = new HikariDataSource();
pool.setJdbcUrl("jdbc:postgresql://localhost:5432/postgres");
pool.setUsername("postgres");
pool.setPassword("secret");

EventStorage storage = PostgresEventStorage.newBuilder()
    .dataSource(pool)
    .build();
EventStore store = EventStore.on(storage).build();

// ... use the store ...

store.close();     // the store does not close a storage it was given
storage.close();   // stops the listeners; leaves a DataSource you passed in alone
pool.close();      // yours, so closed last
```

Closing the pool first would leave the storage's listeners retrying against a dead pool, which they cannot tell apart
from a database outage. With a pool you pass in, the listeners use it too unless you give them their own with
`.monitoringDataSource(...)`; a connection pooler such as PgBouncer in transaction mode breaks `LISTEN/NOTIFY`, so the
monitoring connection must reach PostgreSQL directly.

When you are done with the tutorial, remove the container:

```bash
docker rm -f eventstore-pg
```

## What you did

- Moved an application from the in-memory store to PostgreSQL by changing a dependency and one builder call.
- Configured the two connections in `db.properties`.
- Saw the schema created on first start, and the events persist across runs.
- Read the `events` table and its two ordering columns.
- Closed a store built by `buildStore()`, and a storage and pool you built yourself, in the right order.

## Next steps

- For production settings (schema modes and privileges, a role without DDL rights, timeouts, table prefixes), read
  [Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/).
- Before your first backup, read [Back up and restore PostgreSQL](/eventstore/how-to/back-up-and-restore-postgresql/):
  a logical dump does not restore into a fresh cluster.
- To keep testing on both backends with one test suite, see
  [Test against every backend](/eventstore/how-to/test-against-every-backend/).
- For the full lifecycle rules, see [Start and close a store](/eventstore/how-to/start-and-close-a-store/).
