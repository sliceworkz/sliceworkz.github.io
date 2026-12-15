---
title: "Back up and restore PostgreSQL"
description: "Back an event store up physically, recognise a logical restore the store refuses, repair it, and move a store to another cluster with the importer, its bookmarks and its keys."
library: eventstore
kind: how-to
order: 10
related:
  - /eventstore/how-to/configure-postgresql-storage/#backup-and-restore
  - /eventstore/how-to/import-and-migrate-events/#moving-a-store-to-another-cluster
  - /eventstore/concepts/ordering-and-visibility-on-postgresql/
  - /eventstore/how-to/erase-personal-data/
---

This guide is the runbook for backing up a PostgreSQL event store and getting it back, and for moving one to another
cluster. The short version is in [Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/#backup-and-restore).
In one line: back up the cluster physically, and move a store with `EventStoreImporter`, never with `pg_dump`.

## Why the backup method matters

Every event row carries the id of the transaction that wrote it, in the `event_tx` column (type `xid8`). The store
orders events by `(event_tx, event_position)`, and it reads only events whose transaction id is below the oldest
transaction still running in the cluster (`pg_snapshot_xmin`). That barrier is what keeps a reader from passing an
event that has not committed yet. [Ordering and visibility on PostgreSQL](/eventstore/concepts/ordering-and-visibility-on-postgresql/)
explains both.

Both rules assume the stored transaction ids came from the cluster's own counter, so every stored id is below the
next id the cluster will hand out. A backup has to keep that true:

| Method | Transaction counter after restore | Usable for this store |
|---|---|---|
| `pg_basebackup` with WAL archiving, pgBackRest, Barman | restored with the data | yes |
| filesystem or managed-service snapshot of the whole cluster | restored with the data | yes |
| promoted replica | carried over | yes |
| `pg_dump` / `pg_restore` into a fresh cluster | starts from a few hundred | no: the store refuses to start |

A physical restore needs nothing from this library: the counter travels with the data files.

`pg_dump` is harmless as a *reader*: it never writes, so it never holds up the visibility barrier. The problem is only
with restoring from one.

## Back up physically

Use the backup tooling your platform already runs for PostgreSQL. With plain PostgreSQL, a base backup plus continuous
WAL archiving gives point-in-time recovery:

```bash
pg_basebackup -h db.internal -U replicator -D /backups/base-$(date +%F) -X stream -c fast
```

On a managed service, its automated backups and snapshots are physical and are the right choice.

Back up the whole store, which is more than the events table:

| Table | What it holds | Lose it and |
|---|---|---|
| `<prefix>events` | the events | you lose your history |
| `<prefix>bookmarks` | how far each projector has read | projectors replay from the start |
| `<prefix>shredding_keys` | the keys that protect personal data | every protected value becomes unreadable |
| `<prefix>detached_values` | personal data kept beside its event | those values cannot be read |
| `<prefix>leases`, `<prefix>lease_contenders` | leader election | nothing: leases expire and are contended again |

A physical backup of the database includes them all. If the key table lives elsewhere (a KMS, Vault), its backup is a
separate job, and it has to be restorable together with the events: an event sealed under a key the restored key
store does not hold cannot be read, and the store reports that as an error rather than as erased data.

### Check a restore

After restoring, start the application. A store that starts is in order: the check described next runs on every
start. You can also compare the two numbers by hand:

```sql
SELECT pg_snapshot_xmax(pg_current_snapshot())              AS next_transaction_id,
       (SELECT max(event_tx) FROM events)                   AS highest_stored_event_tx;
```

The first must be above the second. Do not run the `max(...)` on a large production table as routine monitoring: no
index serves it, so it scans the table.

## What a logical restore does

`pg_dump` copies `event_tx` as plain data. Restored into a fresh cluster, the events keep the old cluster's
transaction ids, while the new cluster hands out ids from a few hundred. Because `xid8` includes the epoch, the old ids
on a cluster that has run for a while are in the billions. Two things then go wrong, and neither throws:

- **The history reads as absent.** Every read, `head()`, projection and consistency check sits behind the visibility
  barrier. Restored events carry ids above the new counter, so they fail the barrier test until the counter passes
  them, which is years away. Meanwhile `SELECT count(*)` in `psql` shows every row.
- **New events sort before all of history.** A new append gets a low id and orders before every restored event. A
  restored bookmark then points past every new event, so projectors never advance, and a consistency check whose
  reference lies in the restored history sees nothing after it and admits every conflict.

## The store refuses to start after a logical restore

`build()` checks for exactly this state, under every `DatabaseInitMode`, before it starts listening for appends: it
compares the newest stored event in the `(event_tx, event_position)` order with the next transaction id the cluster
will assign. It reads one entry off the end of the global order index, so the check costs well under a millisecond on
any store size. No append can produce a stored id at or above the next id, so a hit cannot be a false alarm. The
storage is closed and `build()` throws an `EventStorageException`:

```text
event storage 'psql' holds events whose transaction id (up to 1785, on 9 event(s) across 1 stream(s)) is at or above
the next id this PostgreSQL cluster will assign (777). No append can produce that: it is the signature of events
restored logically (pg_dump/pg_restore, a copied table) into a cluster whose transaction counter is younger than the
data. Started anyway, those events would sit above the visibility barrier and read as absent, and anything appended
would be ordered before all of them. Either restore from a physical backup (pg_basebackup, WAL archive, a snapshot),
which keeps the counter; or, if nothing has been appended yet, stop this cluster and move its counter past 1785 with
pg_resetwal -x/-e; or copy the events into a fresh store with EventStoreImporter, which reassigns the ordering.
```

That message came from a small store dumped from one PostgreSQL 16 cluster and restored into a fresh one. On a
production store the ids are larger; the remedies are the same. In the order to prefer them:

1. Restore from a physical backup instead, if you have one. Nothing else is needed.
2. If nothing has been appended to the restored store yet, [move the counter](#move-the-counter-with-pg_resetwal).
3. Otherwise, or on a managed service, [copy the events with the importer](#move-a-store-to-another-cluster-with-the-importer).

The check cannot help once a store restored this way has been written to and its counter later moved past the
history: the events appended in between stay ordered before everything else, and nothing tells them apart from
ordinary events any more. That is why the store refuses on the first start.

## Move the counter with `pg_resetwal`

This works only on a restored cluster that nothing has appended to, and only where you can run `pg_resetwal` (not on
a managed service). It sets the cluster's next transaction id above the highest stored one.

`xid8` is `epoch × 2³² + xid`. `pg_resetwal` takes the two halves separately: `-e` for the epoch, `-x` for the xid.
Take the highest id from the error message and split it. For example, for `up to 4564383641`:

```text
4564383641 = 1 × 2³² + 269416345        epoch 1, xid 269416345 = 0x100EF799
```

Round the xid up to the next multiple of `0x100000`, as the `pg_resetwal` documentation prescribes for a safe value:
`0x100EF799` lies in segment `0x100`, so the next boundary is `0x10100000`. Then, with the cluster stopped:

```bash
pg_ctl stop -D <datadir>
pg_resetwal -e 1 -x 0x10100000 -D <datadir>
pg_ctl start -D <datadir>
```

Give both flags. A fresh cluster is at epoch 0, and `-x` alone would leave the counter at `0 × 2³² + 0x10100000`,
still below the stored ids. For the small example above (`up to 1785`), the epoch is 0 and the next boundary is
`0x100000`, so `pg_resetwal -e 0 -x 0x100000`.

Check the result once the cluster is up; it must be above the highest stored id:

```sql
SELECT pg_snapshot_xmax(pg_current_snapshot());
```

Then start the application. The check passes and the restored events are visible again.

## Move a store to another cluster with the importer

To move a store between clusters (a cloud migration, a change of hosting, a major-version upgrade done by dump and
restore), copy the events with `EventStoreImporter`. It inserts them without `event_tx` and `event_position`, so the
target cluster assigns both in source order, and the ordering is the target's own. It keeps each event's id,
timestamp, type, tags, payload and idempotency key. See [Import and migrate events](/eventstore/how-to/import-and-migrate-events/)
for everything the importer does.

The full move has five steps.

### 1. Prepare the target

Create the target database and let the store create its schema: start a storage on it once with the default
`DatabaseInitMode.ENSURE`. That also creates the `btree_gin` extension, which needs `CREATE` on the database. If the
application role may not do that, have a DBA run `CREATE EXTENSION btree_gin;` first, or create the schema from the
DDL as described in [Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/#database-initialization-modes).

### 2. Copy the events

Stop the application or put it in a mode that appends nothing, then run the import. Both ends are storages, and both
are configured with their own `db.properties`:

```java
import java.nio.file.Path;

import org.sliceworkz.eventstore.infra.postgres.PostgresEventStorage;
import org.sliceworkz.eventstore.migration.EventStoreImporter;
import org.sliceworkz.eventstore.migration.ImportReport;
import org.sliceworkz.eventstore.spi.EventStorage;
import org.sliceworkz.eventstore.spi.EventStorage.ImportMode;

try ( EventStorage source = PostgresEventStorage.newBuilder()
            .configuration(Path.of("source.properties"))
            .validateDatabase()
            .build();
      EventStorage target = PostgresEventStorage.newBuilder()
            .configuration(Path.of("target.properties"))
            .build() ) {

    ImportReport report = EventStoreImporter.from(source).to(target)
        .mode(ImportMode.SKIP_EXISTING_ID)
        .batchSize(1000)
        .onProgress(r -> System.out.println("progress: " + r))
        .run();

    System.out.println(report);
}
```

`.validateDatabase()` on the source only checks its schema and changes nothing. `SKIP_EXISTING_ID` makes a run that
failed halfway safe to start again: events already copied are skipped by id. Keep `report.sourceTo()`: it is where
this run stopped reading the source.

If the application could not be stopped, copy again just before the switch, starting after the previous run:

```java
EventStoreImporter.from(source).to(target)
    .mode(ImportMode.SKIP_EXISTING_ID)
    .after(report.sourceTo())
    .run();
```

### 3. Copy the bookmarks

A bookmark stores only event ids, the importer keeps event ids, and the target answers a bookmark's position from its
own events. So the bookmarks table can be copied as it is. Copy it after the events, because its foreign keys point at
them:

```bash
psql -h source-db -U app -d store -c "\copy bookmarks to 'bookmarks.csv' with (format csv)"
psql -h target-db -U app -d store -c "\copy bookmarks from 'bookmarks.csv' with (format csv)"
```

Add your table prefix to the table names if you use one. Use `\copy` rather than `pg_dump --data-only` for this:
a data-only dump runs with an empty `search_path`, and the trigger on the bookmarks table refers to the events table
without a schema, so the restore fails on the first row.

### 4. Copy the shredding keys

If the store holds personal data in `Shreddable` values, copy the key table the same way, every row:

```bash
psql -h source-db -U app -d store -c "\copy shredding_keys to 'shredding_keys.csv' with (format csv)"
psql -h target-db -U app -d store -c "\copy shredding_keys from 'shredding_keys.csv' with (format csv)"
```

The rows of erased keys come too: they have no key material, and they are what makes an erased value read as erased.
A key the target never held does not read as erased; it fails the read, since it means the events were sealed against
another store. Treat the CSV as what it is, every key to your personal data, and delete it when the move is done.

Values kept detached (`ShreddableValuePlacement.DETACHED`) need no copy of their own: the importer moves them with
their events, and the target stores them by its own setting.

Both tables were created by the same library version on both sides, so their columns are in the same order and
`\copy` without a column list is safe. Keys held outside the database, in a KMS or Vault, are not in these tables at
all; point the target store at the same key store.

### 5. Switch over, and rebuild what holds references

Point the application at the target and start it. Leases are not copied: they expire, and the instances contend for
them again.

Anything outside the store that holds event references holds the source's ordering numbers, which the target does not
share. An SQL read model that keeps its own position, for example, would resume from a position that means nothing on
the target. Rebuild such read models from the beginning on the target instead of resuming them.

## Restoring from a dump anyway

If all you have is a logical dump, do not restore it into the cluster the application will use. Restore it into a
scratch cluster you control, where nothing will ever append. The store refuses to start there too, under every
initialization mode, so the importer cannot read it yet. Move the scratch cluster's counter with
[`pg_resetwal`](#move-the-counter-with-pg_resetwal), which is safe because nothing has been appended, and then
[import from it](#move-a-store-to-another-cluster-with-the-importer) into a fresh store on the target, copying
bookmarks and keys as above.

## Checklist

- Routine backups are physical, and cover the whole database (events, bookmarks, keys, detached values).
- A key store outside the database is backed up on the same schedule and restored together with the events.
- After any restore, the application starts: the store has checked the transaction counter.
- A move between clusters uses the importer, then copies bookmarks and keys with `\copy`, then rebuilds read models
  that keep their own positions.
