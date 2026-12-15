---
title: "About"
description: "Who publishes the Sliceworkz libraries, under which license, what that license means for your application, and how to get in touch."
library: site
section: project
order: 1
related:
  - /project/contributing/
  - /releases/security/
  - /releases/
---

Sliceworkz Eventstore and Sliceworkz Eventmodeling are two Java libraries for event-sourced applications:
an event store that implements the [Dynamic Consistency Boundary](https://dcb.events/specification/)
specification, and a framework for applications designed with Event Modeling that runs on it. This page
says who publishes them, under which license, and how to reach the people behind them.

## Who publishes them

The libraries are developed and open sourced by **XTi** (Xtreme-Integrations NV), a software company in
Belgium. Sliceworkz is a trademark of XTi.

| | |
|---|---|
| Company | XTi, Xtreme-Integrations NV |
| Address | Veldkant 33A, 2550 Kontich, Belgium |
| Website | [www.xt-i.com](https://www.xt-i.com) |
| Project contact | [info@sliceworkz.org](mailto:info@sliceworkz.org) |
| Source | [github.com/sliceworkz/eventstore](https://github.com/sliceworkz/eventstore), [github.com/sliceworkz/eventmodeling](https://github.com/sliceworkz/eventmodeling) |

## Status

Both libraries are release candidates, on the way to a first stable release. They are published on Maven
Central under the groupId `org.sliceworkz` and run on Java 21 or later. Every change is listed in the
release notes of each repository on GitHub, and the [releases page](/releases/) shows which releases are
supported.

## License

Both libraries are licensed under the **GNU Lesser General Public License, version 3 (LGPL-3.0)**. The
copyright notice is "Copyright (C) 2025-2026 Sliceworkz / XTi". The full texts are in each repository:

- Eventstore: [LICENSE](https://github.com/sliceworkz/eventstore/blob/v0.16.0/LICENSE),
  [NOTICE](https://github.com/sliceworkz/eventstore/blob/v0.16.0/NOTICE)
- Eventmodeling: [LICENSE](https://github.com/sliceworkz/eventmodeling/blob/v0.13.0/LICENSE),
  [NOTICE](https://github.com/sliceworkz/eventmodeling/blob/v0.13.0/NOTICE)

### Using the libraries in your application

The LGPL is written for libraries. In short, and as a summary only (the license text is what applies):

- You may use the published jars as dependencies of your own application, including a closed-source or
  commercial one, without publishing your application's source code.
- Your application stays under the license you choose. The LGPL covers the libraries, not code that only
  uses them.
- When you distribute your application together with the libraries, you include the LGPL text and the
  libraries' copyright notice, and the recipient must be able to replace the libraries with a modified
  version of them. Depending on the unmodified jars from Maven Central, as a normal dependency, keeps that
  possible.
- If you modify the libraries themselves and distribute the modified version, you make the source of your
  modifications available under the LGPL as well.

If your situation needs a definite answer, read the license with your legal adviser. This summary is not
legal advice.

### Third-party components

The jars do not bundle third-party code. Their dependencies, such as SLF4J, Jackson and HikariCP, are
resolved from Maven Central as separate artifacts, each under its own license. The `NOTICE` file of each
repository lists them with their licenses.

### The name

The LGPL grants rights to the software only. It grants no right to use the Sliceworkz name or logo.

## Get in touch

- Questions and ideas: open an issue in the repository of the library concerned, or write to
  [info@sliceworkz.org](mailto:info@sliceworkz.org).
- Security problems: report them privately, as described in
  [Security and supply chain](/releases/security/).
- Contributions: see [Contributing](/project/contributing/).
