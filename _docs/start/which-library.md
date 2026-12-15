---
title: "Which library do I need?"
description: "Choose between Eventstore on its own and Eventmodeling on top of it, and find where to start with each."
library: site
section: start
order: 1
related:
  - /concepts/how-the-libraries-fit-together/
  - /eventstore/tutorials/your-first-event-store/
  - /eventmodeling/tutorials/your-first-bounded-context/
---

Sliceworkz is two open source Java libraries. **Eventstore** stores events and implements the
[Dynamic Consistency Boundary (DCB)](https://dcb.events/specification/) specification: you tag events,
read the facts a decision needs, and append only if none of those facts changed meanwhile. **Eventmodeling**
is a framework for applications designed with Event Modeling. It gives each element of an event model a
type and each slice of the model a package, and it runs on Eventstore.

Both are on Maven Central under the groupId `org.sliceworkz`, both run on Java 21 or later, and both are
licensed under LGPL-3.0. Eventmodeling depends on Eventstore, so choosing Eventmodeling gives you both.

## The two side by side

| | Eventstore | Eventmodeling |
|---|---|---|
| What it is | An event store library | An application framework on top of the event store |
| You write | Event records, queries, appends with `AppendCriteria`, projections | Commands, decision models, read models, automations, policies, translators, publishers, dispatchers, one feature slice per package |
| Structure of your application | Yours to decide | Bounded contexts made of vertical feature slices |
| Consistency boundaries | You read the facts and pass the boundary to `append` | A command reads its decision models; the framework pins the boundary and checks it on append |
| Background work | You run `Projector`s and subscribe to appends | Read models, to-do lists, automations, policies and dispatchers run on processors with bookmarks, retries and leader election |
| Storage | PostgreSQL, in-memory, in-memory persisted to files | The same storages, through Eventstore |
| Testing support | `EventStoreFixture` (given/when/then on a stream) and a compliance kit for storages | A given/when/then base class per kind of part: `CommandTest`, `LiveModelTest`, `AutomationTest`, `PolicyTest` and more |
| Main artifacts | `sliceworkz-eventstore-bom`, `-impl`, `-infra-postgres`, `-infra-inmem` | `sliceworkz-eventmodeling-bom`, `-impl`, `-testing` |

## Pick Eventstore if

- You want DCB, tag-based queries and conditional appends, and you design the rest of the application
  yourself.
- You already have an architecture (hexagonal, aggregates, your own command handlers) and need a place to
  store its events. Eventstore works with classic aggregates as well as with per-decision boundaries; see
  [DCB and aggregates](/eventstore/concepts/dcb-and-aggregates/).
- You are building tooling that reads or moves events: an importer, an archive, a projection into another
  system.
- You are writing your own framework, or a storage backend, and want the contract and its compliance tests.

## Pick Eventmodeling if

- You design with [Event Modeling](/concepts/event-modeling-and-slices/) and want each slice of the model to
  become one package in the code.
- You want commands, read models and automations as types, with the wiring, the projections, the retries
  and the bookkeeping done for you.
- You run several instances of the application and want background work to run on one of them, with
  failover.
- You want a structure the whole team follows the same way, and tests stated in the terms of the model.

Eventmodeling still exposes the store's concepts where they matter: events are records under sealed
interfaces, tags carry entity ids, and a read model declares an `EventFilter`. What you learn on the
Eventstore side carries over.

## Where to start

**With Eventstore**, follow [Your first event store](/eventstore/tutorials/your-first-event-store/): an
in-memory store, a stream, appends and queries. Then
[Make a decision with DCB](/eventstore/tutorials/make-a-decision-with-dcb/) shows the conditional append
that the library is built around, and
[From in-memory to PostgreSQL](/eventstore/tutorials/from-in-memory-to-postgresql/) moves the same code
onto a database.

**With Eventmodeling**, follow [Your first bounded context](/eventmodeling/tutorials/your-first-bounded-context/):
a bounded context with a command and a read model. Then
[Add a read model and an automation](/eventmodeling/tutorials/add-a-read-model-and-an-automation/) and
[Test a slice, then run on PostgreSQL](/eventmodeling/tutorials/test-a-slice-then-run-on-postgresql/).

If you are new to event sourcing itself, read [Event sourcing in one page](/concepts/event-sourcing/)
first. [How the libraries fit together](/concepts/how-the-libraries-fit-together/) explains what
Eventmodeling uses from Eventstore, and [Releases](/releases/) lists which Eventstore release each
Eventmodeling release is built on.
