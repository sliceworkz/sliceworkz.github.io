---
title: "Benchmarks"
description: "What the eventstore benchmark suite measures, the conclusions that matter for an application, how far to trust its figures, and how to run it yourself."
library: eventstore
kind: concept
order: 5
related:
  - /eventstore/concepts/stream-design-and-performance/
  - /eventstore/concepts/ordering-and-visibility-on-postgresql/
  - /eventstore/how-to/query-events/
---

The Eventstore repository contains a benchmark suite, the `sliceworkz-eventstore-benchmark` module. Its job is to
answer capacity questions with numbers that can be reproduced: how does the store behave at a given number of events,
with a given number of concurrent writers, for a given query shape, in a database that also holds other data? Catching
regressions is a side effect.

This page explains how the suite works, summarises the conclusions an application author needs, and shows how to run
it. [Stream design and performance](/eventstore/concepts/stream-design-and-performance/) turns the same measurements
into design advice for stream layout and consistency checks.

> Read every figure here for direction and rough size. Unless a figure is said to come from an external server, it was
> measured on PostgreSQL in Testcontainers on a developer machine: good for "clearly faster" and "about ten times",
> not for a third digit. Two runs of the same profile on the same machine an hour apart differ by 10 to 15 percent,
> so a difference smaller than that between two runs is not a finding.
{: .prompt-info }

## How the suite measures

The suite has two runners over one catalogue of workloads (an append with a type-and-tag boundary, a query by tag,
a page of a stream, a decide-then-append, and so on):

- **JMH** for operation-level numbers: throughput and time per operation, single- and multi-threaded.
- **A load runner** for sustained load against a store that keeps growing, and for live latency from an append to a
  subscriber and to a committed read-model row. Its results carry correctness checks: events in must equal events
  out, and nothing may be projected twice. A run that fails one is reported as unsound.

### Corpora

Workloads run against a **corpus**: a store generated from a specification (volume, stream layout, what else shares
the table, payload shape, number of entities, random seed). Corpora come in three sizes, 10³, 10⁵ and 10⁷ events.
A corpus is named after a hash of its specification, which doubles as its table prefix, so profiles asking for the
same corpus share one provisioning. Ten million events take minutes to import and can then be measured against for
days. A corpus is rebuilt unless its manifest was written by the current generator and its event count matches the
table, because a wrongly reused corpus produces numbers that look right and describe the wrong data.

Append benchmarks grow the store. At the two smaller sizes the corpus is restored from a template before every
iteration; at ten million it is restored once per trial and the growth is measured and reported.

### Profiles come in pairs

A **profile** is a YAML file naming one corpus, the targets (in-memory, PostgreSQL in Testcontainers, or an external
PostgreSQL) and the workloads. Most profiles exist in pairs that differ in one property, so the difference between
them can be attributed to that property:

| Profile(s) | The question |
|---|---|
| `smoke`, `smoke-postgres` | does the harness work |
| `stream-design-tagged` ⇄ `stream-design-per-entity` | one stream per context, or one per entity |
| `write-contention-spread` / `-one-stream` / `-one-boundary` | where throughput saturates, and how much is the lock versus conflicts |
| `read-shapes` ⇄ `crowded-store` ⇄ `crowded-database` | what sharing a table, or only a database, with other data costs |
| `dcb-cost-curve` | what the consistency check costs, and how it grows with OR-ed facts |
| `dcb-boundary-staleness` | what the age of the reference does to the check |
| `large-tier` ⇄ `read-shapes`, `large-tier-writes` | the same reads, and appends, at ten million events on an external server |
| `shredding-cost` ⇄ `shredding-cost-detached` | what crypto-shredding costs, embedded and detached |
| `upcasting-cost`, `item-bounds`, `replay-throughput`, `live-latency`, `ingest-saturation` | upcasting, bounded filters, rebuilds, latency, sustained ingest |

Every workload is measured with no observer attached. What an observer costs is a property of that observer.

### Numbers with a manifest

Every run writes a report with a manifest: the PostgreSQL version and about twenty-five of its settings, CPU model,
core count, memory and JVM. Two comparison commands use it, with opposite rules:

- `report --baseline` asks "did this change?". It wants everything equal except time, and refuses when the corpus,
  the targets or the environment differ.
- `compare --a --b` asks "which configuration is better?". It wants the corpus or targets to differ, refuses when the
  environment does, and says what varied.

Both refuse rather than guess, because a percentage between runs on two machines says nothing about the store.

Curated runs are published into the repository under `sliceworkz-eventstore-benchmark/results/<version>/<profile>/`,
so a figure quoted in documentation has a report behind it. Publishing refuses a Testcontainers run, a run whose store
grew past the profile's limit, a measurement with a relative error above 10%, and (under any flag) a run that failed a
correctness check. Plans are captured from the server's own log where it can be read, so a report shows the plan
PostgreSQL actually ran for the store's statements, not a reconstruction.

## What the measurements say

### Deserialization is most of an ordinary read

The library spends roughly 2 µs per event turning rows into typed events. Subtracting the server's own execution time
from the measured operation:

| Read | Events returned | Server | Measured | Per event |
|---|---|---|---|---|
| one hot entity's history | 6,876 | 5.68 ms | 21.32 ms | 2.27 µs |
| one 500-event page | 500 | 0.42 ms | 1.05 ms | 1.25 µs (a lower bound) |

So a 500-event page spends 60 to 83% of its time in JDBC and deserialization rather than in PostgreSQL. The figure
held at ten million events on an external server: about 3 µs per event, linear in the rows returned and not in the
size of the store. Two consequences: bounding a read with `EventQuery.of(filter).limit(n)` is worth more than it
looks, and tuning the database is the wrong first step for a read that returns thousands of events.

### Volume barely moves a read

On an external PostgreSQL 18, eight of eleven read shapes cost about the same at ten million events as at a hundred
thousand: a page, a lookup by id, a query by type, a cold entity, a cursor walk, the last event of an entity, a needle
tag query, an OR of facts. The indexes do the work. Of the three that did scale, one returned a hundred times more
matches and changed to the plan that suits that, one (a very large entity's history) ran into the server's `work_mem`
and JIT settings, and one is not explained by the plans captured.

### The in-memory store is a linear scan

The in-memory backends hold a list and match in Java. Their cost is how far into the log a query has to walk, not how
many events come back. From a 100,000-event run on one thread, in operations per millisecond:

| Read | Limit | In-memory | PostgreSQL 18 |
|---|---|---|---|
| a cold entity's history | none | 0.146 | 8.674 |
| a needle tag query | none | 0.154 | 3.679 |
| one stream page | 500 | 3.159 | 0.936 |
| by event id | map lookup | 2005 | 44.8 |

In-memory wins exactly where a limit fills before the scan has gone far, and loses by 24 to 59 times on selective
queries, which are what PostgreSQL's tag index exists for. Prototyping query cost against the in-memory store tells you
nothing about production, and points the wrong way. It remains the right backend for tests: it is held to the same
correctness contract as PostgreSQL.

### Where writers meet

One 100,000-event corpus, writers either spread over entities with their own streams, sharing one stream's lock, or
sharing one consistency boundary. Conditional appends per millisecond:

| Writers | Spread | One stream | One boundary | of which useful |
|---|---|---|---|---|
| 1 | 5.45 | 1.30 | 8.15 | 8.15 |
| 8 | 24.06 | 1.39 | 4.66 | 4.02 |
| 16 | 23.59 | 1.34 | 1.24 | 0.22 |

A shared lock does not slow one append down; it stops throughput growing with writers. A shared boundary makes added
writers strictly worse: at sixteen writers 82% of appends conflict, and useful work falls 37-fold. The remedy for a hot
boundary is a narrower boundary (one per basket, not one per coupon), not more instances.

How long the lock is held decides the one-stream ceiling, and so does the network. With about 1.86 ms of round trip
added between client and server, a hot stream reached 1.9 to 2.0 decisions per millisecond with lock, insert and
commit sent as one round trip, against 0.23 to 0.24 when sent as separate calls; next to the server the difference was
about 10%.

### Stream layout

The same corpus laid out as one stream per context and as one stream per entity: the per-entity layout won or tied
everything except reading a whole context in order, most of all conditional appends under eight writers (16.8×),
because writers to different entities take different locks. Reading an entity by tag across a per-entity layout
instead of through its own stream cost 23 to 29 times more. These figures carry large error bars (some 29 to 36%);
[Stream design and performance](/eventstore/concepts/stream-design-and-performance/) weighs them against what each
layout lets you check.

### The cost of a consistency check

On an external PostgreSQL 18 at ten million events, one thread, with an unconditional append at 0.32 ms as the floor:

| Check | Time per append |
|---|---|
| empty boundary (uniqueness) | about 2.3 ms |
| reference from ordinary traffic | about 26 ms |
| reference pinned half the stream back | about 590 ms, about 0.2 µs per event walked |
| a whole decision presenting the head (two bounded reads and the append) | about 4 ms |
| the same decision with unbounded reads and the last relevant event as reference | about 500 ms |

The check walks the stream from the reference it is given, so its average cost under ordinary traffic is about
0.2 µs times the number of entities active in the stream, whatever the volume. Presenting the stream's head as the
reference leaves it almost nothing to walk, and it was the only conditional write that scaled with writers on a
per-context stream (3.0× from one writer to eight). [Ordering and visibility on PostgreSQL](/eventstore/concepts/ordering-and-visibility-on-postgresql/#the-consistency-check-and-what-it-costs)
explains why.

### Sharing a database

Five other bounded contexts in the same table, at five times the volume, left ten of twelve read shapes unmoved. Two
moved, by 5.4× and 3.9×: a tag's selectivity is a property of the whole table, and other contexts using the same tag
key changed the plan of an OR-of-facts read. Three idle million-event stores in the same database under other prefixes
moved nothing. That second result is about coexistence, not contention: those neighbours were idle. A busy neighbour
with a long-running writing transaction stalls this store's reads outright, through PostgreSQL's visibility barrier.

### Crypto-shredding

Keeping sealed personal data beside the event instead of inside it left appends unchanged and slowed reads: a 500-event
page with two sealed values per event went from 0.189 to 0.114 operations per millisecond on PostgreSQL, mostly from
rewriting each payload to put the value back. A first run on Testcontainers, not published.

## What the numbers do not mean

- **The in-memory figures are not a deployment target.** They exist to separate the library's own cost from the
  database's.
- **A conditional append measured faster than an unconditional one is noise.** It does strictly more work.
- **`limit(n)` counts stored events.** Over a corpus with upcasting, a page of 500 stored events can return more.
- **Throughput alone can mislead under contention.** Read the useful-work column beside it.
- **A handful of figures quoted in the repository's notes were measured outside the suite**, such as the uncontended
  overhead of the append lock. The suite's own notes list them as recorded observations, not measurements.

## Run it yourself

The module runs nothing during a normal build, and it is not published to Maven Central. Build it from a checkout of
the release:

```bash
git clone --branch v0.16.0 https://github.com/sliceworkz/eventstore.git
cd eventstore
mvn -q clean install -DskipTests
cd sliceworkz-eventstore-benchmark

java -jar target/sliceworkz-eventstore-benchmark-*.jar list
java -jar target/sliceworkz-eventstore-benchmark-*.jar jmh --profile=smoke
```

`list` shows every profile with its size, estimated run time and whether it needs Docker. `smoke` runs in seconds in
memory and measures nothing worth quoting; it is the check that the harness works on your machine. It ends with a
results table and the path of its report:

```text
Benchmark                                            (workload)   Mode  Cnt      Score   Error   Units
EventStoreBenchmark.operation                       append-none  thrpt          28.820          ops/ms
...
  report   target/benchmark/smoke/report.md
```

Useful next commands:

| Command | What it does |
|---|---|
| `doctor --profile=<name>` | checks whether this machine can run a profile's targets |
| `provision --profile=<name>` | builds or reuses the corpus a profile needs (do this before `large-tier`) |
| `dry-run --profile=<name>` | runs each workload once and checks it measures something |
| `jmh --profile=<name> --out=<dir>` | the operation-level benchmarks |
| `load --profile=<name>` | sustained load and latency |
| `compare --a=<dir> --b=<dir>` | compares two configurations measured on this machine |

Profiles with a Testcontainers target need Docker. An external target reads `db.properties` from the module
directory, or the file named with `-Deventstore.db.config=<path>`; the database needs the `btree_gin` extension.
To measure your own question, add a profile: a YAML file whose base name matches the `name:` inside it, passed by path.
The module's [README](https://github.com/sliceworkz/eventstore/blob/v0.16.0/sliceworkz-eventstore-benchmark/README.md)
documents every subcommand and setting.
