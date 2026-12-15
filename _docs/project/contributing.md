---
title: "Contributing"
description: "How to report an issue, build the libraries, run their tests, and send a pull request that can be merged."
library: site
section: project
order: 2
related:
  - /project/about/
  - /releases/security/
  - /eventstore/how-to/test-against-every-backend/
---

Contributions to Eventstore and Eventmodeling are welcome: bug reports, documentation fixes, tests and
code. This page summarises what each repository's `CONTRIBUTING.md` asks, and how to build and test the
libraries locally. The rules are the same in both repositories:
[CONTRIBUTING.md for Eventstore](https://github.com/sliceworkz/eventstore/blob/v0.16.0/CONTRIBUTING.md),
[for Eventmodeling](https://github.com/sliceworkz/eventmodeling/blob/v0.13.0/CONTRIBUTING.md).

## Report an issue

Open an issue in the repository of the library concerned:

- [github.com/sliceworkz/eventstore/issues](https://github.com/sliceworkz/eventstore/issues)
- [github.com/sliceworkz/eventmodeling/issues](https://github.com/sliceworkz/eventmodeling/issues)

Say which release you use, which storage (PostgreSQL and its version, in-memory, or in-memory persisted to
files), what you did, what you expected and what happened instead. A failing test or a small program that
reproduces the problem helps most.

A security vulnerability does not go in a public issue. Report it privately, as described in
[Security and supply chain](/releases/security/).

## Build the libraries

You need JDK 21 and Maven 3.6.3 or later. The build targets Java release 21.

```bash
git clone https://github.com/sliceworkz/eventstore.git
cd eventstore
mvn clean install
```

`mvn package` builds the jars; `mvn install` also generates the javadoc and source jars and installs
everything in your local Maven repository. Eventmodeling is built the same way. It depends on the
Eventstore release named in its root `pom.xml` (the `sliceworkz.eventstore.version` property), which Maven
resolves from Maven Central.

## Run the tests

`mvn test` runs every test. Many scenarios run once per storage backend: in-memory, in-memory persisted to
files, and several PostgreSQL versions. The PostgreSQL backends start containers with Testcontainers, so a
full run needs Docker.

To run against the in-memory store only, without containers:

```bash
mvn test -Deventstore.testing.backends=inmem
```

To run one test class:

```bash
mvn test -Dtest=EventStoreBasicTest
```

A test that should hold on every storage is annotated `@ForEachBackend` instead of `@Test`, and runs once per
registered backend. A test about the library's own behaviour, independent of storage, stays a plain
`@Test`, which runs once against the in-memory store. See
[Test against every backend](/eventstore/how-to/test-against-every-backend/).

## Send a pull request

Work on a branch of your fork and open the pull request against the `develop` branch. The CI workflow
builds and tests every pull request, and scans its dependencies for known vulnerabilities.

### Sign off every commit

Every commit must be signed off, certifying the
[Developer Certificate of Origin](https://github.com/sliceworkz/eventstore/blob/v0.16.0/DCO): that you wrote
the change, or otherwise have the right to submit it under the project's license (LGPL-3.0). Commit with
`-s`:

```bash
git commit -s -m "Describe the change"
```

That adds a line made from your git name and email at the end of the commit message:

```text
Signed-off-by: Jane Developer <jane@example.com>
```

### Add the license header

Every Java source file carries the LGPL-3.0 license header. After creating or changing Java files, add
any missing headers:

```bash
mvn license:format
```

To check that every file has one:

```bash
mvn license:check
```

### Keep the change in step with its tests and documentation

- Add or change tests with the code. A change to storage behaviour belongs in a test that runs on every
  backend.
- Each repository's `CLAUDE.md` and the files under `docs/design/` record why each mechanism is the way it
  is, and the alternatives that were turned down. Read the section about the part you change, and update it
  when your change alters a rule.
- Describe in the pull request what changes for a user of the library.

## Documentation

This site is built from the repository
[sliceworkz/sliceworkz.github.io](https://github.com/sliceworkz/sliceworkz.github.io). Corrections are
welcome there as issues or pull requests.
