---
title: "Modules and artifacts"
description: "Every published Eventstore artifact, what it contains, its module name and what it puts on your classpath."
library: eventstore
kind: reference
order: 5
related:
  - /eventstore/reference/javadoc/
  - /eventstore/tutorials/your-first-event-store/
  - /eventstore/how-to/test-against-every-backend/
---

Eventstore is published on Maven Central under groupId `org.sliceworkz`. All artifacts of one release share its
version; this page describes 0.16.0. The library is compiled for Java 21 and runs on Java 21 or later.

## Published artifacts

| Artifact | What it contains | `Automatic-Module-Name` |
|---|---|---|
| `sliceworkz-eventstore-bom` | Bill of materials pinning every artifact below. Packaging `pom`. | none |
| `sliceworkz-eventstore-api` | The types you code against (`EventStore`, streams, events, queries, projections, shredding, observability, migration) and the `EventStorage` SPI a backend implements. | `org.sliceworkz.eventstore` |
| `sliceworkz-eventstore-impl` | The implementation behind `EventStore.on(storage)`: streams, serialization, upcasting, shredding, observations. Registered as a `ServiceLoader` provider of `EventStoreFactory`. | `org.sliceworkz.eventstore.impl` |
| `sliceworkz-eventstore-infra-inmem` | The in-memory storage and `InMemoryShreddingKeyStore`. | `org.sliceworkz.eventstore.infra.inmem` |
| `sliceworkz-eventstore-infra-inmem-fs` | The in-memory storage persisted to JSON files, and `InMemoryFsShreddingKeyStore`. | `org.sliceworkz.eventstore.infra.inmem.fs` |
| `sliceworkz-eventstore-infra-postgres` | The PostgreSQL storage, `DatabaseInitMode`, `db.properties` loading and `PostgresShreddingKeyStore`. | `org.sliceworkz.eventstore.infra.postgres` |
| `sliceworkz-eventstore-serialization-json` | JSON codecs for stored events and bookmarks, used by the file-backed store and for writing a file-based backend. | `org.sliceworkz.eventstore.serialization.json` |
| `sliceworkz-eventstore-testing` | The backend harness (`AbstractEventStoreTest`, `@ForEachBackend`, `EventStoreBackend` and the in-tree backends), the compliance test kit every `EventStorage` must pass, the `EventStoreFixture` for application tests, and `RecordingObserver`. | `org.sliceworkz.eventstore.testing` |

The module names are declared in each jar's manifest and are stable across releases. The jars carry no
`module-info.java`: on the module path they are automatic modules.

The examples, the repository's own test module and the benchmark suite are not published.

## What each artifact puts on your classpath

Only compile and runtime dependencies reach a consumer; test, `provided` and optional ones do not.

| Artifact | Brings | Does not bring |
|---|---|---|
| `api` | `org.slf4j:slf4j-api` | Jackson (`com.fasterxml.jackson.core:jackson-annotations` is optional), any metrics library |
| `impl` | `api`, `tools.jackson.core:jackson-databind` (Jackson 3), `slf4j-api` | |
| `serialization-json` | `api`, Jackson 3 `jackson-databind` | |
| `infra-inmem` | `api`, `serialization-json`, `impl` (runtime scope), Jackson 3, `slf4j-api` | |
| `infra-inmem-fs` | `api`, `serialization-json`, `infra-inmem`, `impl` (runtime scope), Jackson 3 | |
| `infra-postgres` | `api`, `serialization-json`, `impl` (runtime scope), `com.zaxxer:HikariCP`, Jackson 3, `slf4j-api` | `org.postgresql:postgresql` (`provided`: add it yourself), `com.github.f4b6a3:uuid-creator` (optional: needed against PostgreSQL 16 and 17) |
| `testing` | `api`, `impl`, `infra-inmem`, `org.junit.jupiter:junit-jupiter`, `org.awaitility:awaitility` | `infra-inmem-fs`, `infra-postgres`, Testcontainers, HikariCP, `uuid-creator` (all optional: add the ones your backends need) |

Notes:

- **A backend brings the implementation.** Depend on `api` and one backend; `EventStore.on(storage).build()`
  finds `impl` through the `ServiceLoader`. Without `impl` on the classpath, `build()` throws
  `EventStorageException`.
- **Jackson 3 is `tools.jackson.*`**, a different groupId and package from Jackson 2. An application on Jackson 2
  runs both side by side without conflict, and its own `ObjectMapper` is untouched.
- **No metrics or tracing library.** The store reports through its own `EventStoreObserver`. The PostgreSQL
  builder's `poolMetrics(...)` takes HikariCP's own `MetricsTrackerFactory`.
- **SLF4J is the logging API.** Add a binding of your choice.
- Add `testing` in `test` scope.

## Importing the BOM

Import the BOM once and leave versions off the individual artifacts:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.sliceworkz</groupId>
            <artifactId>sliceworkz-eventstore-bom</artifactId>
            <version>0.16.0</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>

<dependencies>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventstore-api</artifactId>
    </dependency>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventstore-infra-postgres</artifactId>
    </dependency>
    <dependency>
        <groupId>org.postgresql</groupId>
        <artifactId>postgresql</artifactId>
        <version>42.7.15</version>
    </dependency>
    <dependency>
        <groupId>org.sliceworkz</groupId>
        <artifactId>sliceworkz-eventstore-testing</artifactId>
        <scope>test</scope>
    </dependency>
</dependencies>
```

The BOM manages the eight Eventstore artifacts only; the PostgreSQL driver version above is the one the 0.16.0
build is tested with. For development without a database, use `sliceworkz-eventstore-infra-inmem` instead of
`infra-postgres` and the driver.

## Supply chain

Every release ships a CycloneDX SBOM per module on Maven Central (classifier `cyclonedx`), attested to its jars.
See [Security](/releases/security/) for how to verify a jar with `gh attestation verify`.
