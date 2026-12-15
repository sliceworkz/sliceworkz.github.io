---
title: "Security and supply chain"
description: "How to report a vulnerability privately, how supported releases are kept free of known vulnerabilities, and how to verify the SBOM of a release."
library: site
section: releases
order: 1
related:
  - /releases/
  - /project/contributing/
  - /eventstore/reference/modules-and-artifacts/
---

This page covers what to do when you find a security problem in Eventstore or Eventmodeling, how the
supported releases are watched for known vulnerabilities in their dependencies, and how to check that a
release's software bill of materials (SBOM) really belongs to the jars you use.

## Report a vulnerability privately

Do not report a security vulnerability in a public GitHub issue, discussion or pull request. Report it
privately through GitHub's security advisories instead. Only the maintainers see the report.

| Library | Where to report |
|---|---|
| Eventstore | [github.com/sliceworkz/eventstore/security/advisories/new](https://github.com/sliceworkz/eventstore/security/advisories/new) |
| Eventmodeling | [github.com/sliceworkz/eventmodeling/security/advisories/new](https://github.com/sliceworkz/eventmodeling/security/advisories/new) |

You can also open the repository's **Security** tab and choose **Report a vulnerability**. Include what you
can of:

- the affected modules and versions
- what an attacker can do, and under which conditions
- the steps or the code to reproduce it
- a suggested fix, if you have one

If you are not sure which library is affected, report it to the one you use directly.

## What happens after a report

The maintainers acknowledge the report, keep you informed while they look into it, and agree with you on
when the fix and the advisory are published. You are credited in the advisory unless you prefer otherwise.
The policies in [SECURITY.md for Eventstore](https://github.com/sliceworkz/eventstore/blob/v0.16.0/SECURITY.md)
and [for Eventmodeling](https://github.com/sliceworkz/eventmodeling/blob/v0.13.0/SECURITY.md) state the
process; they do not set fixed response times.

A vulnerability in a library that Eventstore or Eventmodeling depends on belongs with that library's
maintainers. Report it there. The scans below pick up the fix once it is published.

## Which releases get fixes

We support the latest release and the release before it. Older releases have reached end of life.

| Library | Supported releases |
|---|---|
| Eventstore | 0.16.0 (latest), 0.15.0 |
| Eventmodeling | 0.13.0 (latest), 0.12.0 |

The [releases page](/releases/) shows which Eventstore release each Eventmodeling release is built on. If
you run an older release, move to a supported one to receive fixes.

## How dependencies are watched

Both libraries depend on third-party components (SLF4J, Jackson, HikariCP and others; each repository's
`NOTICE` file lists them). Every build writes an SBOM listing every component with its exact version, and
scans it against a database of known vulnerabilities:

- **Every build is scanned.** A High or Critical vulnerability for which a fix exists stops the build, and
  stops a release before its version is tagged. A vulnerability nobody has fixed yet is reported but does
  not block, since no upgrade can remove it.
- **Released versions are scanned again every day.** A vulnerability published after a release could not
  have been caught when it was built. Each morning the latest patch release of each supported release line
  is scanned again with that day's vulnerability data. A blocking finding is followed up on that line,
  with a patch release or a recorded decision that it does not apply.
- **Dependencies are kept current.** Updates of the Maven dependencies are proposed and tested
  continuously, so patch releases go out regularly.

A finding that does not apply to the libraries is recorded with its reason in an
[OpenVEX](https://openvex.dev) file in the repository (`.vex/openvex.json`), so it is never silently
ignored. [SUPPLY-CHAIN.md](https://github.com/sliceworkz/eventstore/blob/v0.16.0/SUPPLY-CHAIN.md) in each
repository describes the whole process.

## The SBOM of a release

Every release publishes its SBOM in the CycloneDX format (version 1.6, JSON) in two places:

- **On the GitHub release**, one file for the library and one for its test kit:

  | Library | Files |
  |---|---|
  | Eventstore | `sliceworkz-eventstore-<version>.cdx.json`, `sliceworkz-eventstore-testing-<version>.cdx.json` |
  | Eventmodeling | `sliceworkz-eventmodeling-<version>.cdx.json`, `sliceworkz-eventmodeling-testing-<version>.cdx.json` |

- **On Maven Central**, next to each module's jar, as the `cyclonedx` file of that module
  (`<module>-<version>-cyclonedx.json`).

The test kit has an SBOM of its own so that its test dependencies (JUnit, Testcontainers) are not counted
as dependencies of the library.

An SBOM is plain JSON. To list what one contains:

```bash
jq -r '.components[] | "\(.name) \(.version)"' sliceworkz-eventstore-<version>.cdx.json | sort
```

## Verify a release

The release workflow signs two things with a GitHub artifact attestation: that each SBOM file was made by
the repository's release workflow from the tagged commit, and that each SBOM describes the jars it belongs
to. GitHub signs these through Sigstore and records them in a public transparency log, so anyone can check
them with the [GitHub CLI](https://cli.github.com/).

Check that an SBOM describes a jar you use:

```bash
gh attestation verify sliceworkz-eventstore-api-<version>.jar \
    --repo sliceworkz/eventstore --predicate-type https://cyclonedx.org/bom

gh attestation verify sliceworkz-eventmodeling-api-<version>.jar \
    --repo sliceworkz/eventmodeling --predicate-type https://cyclonedx.org/bom
```

Check that an SBOM file was built by the release workflow:

```bash
gh attestation verify sliceworkz-eventstore-<version>.cdx.json --repo sliceworkz/eventstore

gh attestation verify sliceworkz-eventmodeling-<version>.cdx.json --repo sliceworkz/eventmodeling
```

Replace `<version>` with the release you use, for example `0.16.0` for Eventstore or `0.13.0` for
Eventmodeling. The same commands work for every other module's jar.

To scan an SBOM yourself, feed it to any scanner that reads CycloneDX, such as
[Grype](https://github.com/anchore/grype) (`grype sbom:sliceworkz-eventstore-<version>.cdx.json`).
