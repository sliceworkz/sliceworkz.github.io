---
title: "Examples, talks and articles"
description: "The runnable examples in the two repositories, what each one shows and how to run it; talks and articles are added here as they are published."
library: site
section: project
order: 3
related:
  - /eventstore/tutorials/your-first-event-store/
  - /eventmodeling/tutorials/your-first-bounded-context/
  - /project/contributing/
---

Both repositories have an examples module with small programs you can run and read. This page lists them,
says what each one shows, and how to run it. Talks and articles about the libraries will be listed here
as they are published.

## Running an example

Clone the repository, build it once without the tests, and run an example's main class from the examples
module. For Eventmodeling:

```bash
git clone https://github.com/sliceworkz/eventmodeling.git
cd eventmodeling
git checkout v0.13.0
mvn install -DskipTests
cd sliceworkz-eventmodeling-examples
mvn compile exec:java -Dexec.mainClass="org.sliceworkz.eventmodeling.examples.banking.BankingExample"
```

For Eventstore the steps are the same, with tag `v0.16.0`, the module `sliceworkz-eventstore-examples`, and
a main class from the package `org.sliceworkz.eventstore.examples`. Every example is a plain class with a
`main` method, so you can also run it from your IDE. All of them run in memory, except one that needs a
PostgreSQL database and says so.

## Eventmodeling examples

In [sliceworkz-eventmodeling-examples](https://github.com/sliceworkz/eventmodeling/tree/v0.13.0/sliceworkz-eventmodeling-examples),
package `org.sliceworkz.eventmodeling.examples`. They are built on two domains: banking and payments.

| Main class | What it shows |
|---|---|
| `banking.BankingExample` | A bounded context built from feature slices, executing commands, a command that returns what it decided (`CommandWithResult`), live and eventually consistent read models, and narrowing the context to the surface an application needs. |
| `banking.BankingClosingTheBooksExample` | Keeping reads cheap on a long history in two ways: closing the books per month, so a statement replays one month, and a seeded read model that starts from a background projection and reads only what it has not reached. |
| `banking.BankingBusinessRulesExample` | Business rules at every enforcement level: a strictly enforced maximum, pre-authorized, post-justified and explained overrides, deferred enforcement and a guideline. It evaluates a command before executing it, the way a front end previews a request. |
| `payments.PaymentsExample` | An automation that calls an external payment gateway through a port, and every way that call can end: a payment that works, one rejected outright, one declined and retried later while the others proceed, and the gateway going down and coming back. |

The examples module also holds tests that show how each part is tested, on the published base classes:

| Test | What it tests |
|---|---|
| `FreezeAccountCommandTest`, `DepositCommandTest`, `WithdrawCommandTest`, `IssueCardCommandTest`, `CloseAccountCommandTest`, `JustifyWithdrawalCommandTest` | Commands and their business rules, with given / when / then |
| `BlockCardsOfAccountPolicyTest` | A policy: whenever an account is frozen or closed, block its cards |
| `ExecutePaymentAutomationTest`, `PaymentsToExecuteTodoListTest` | An automation and its to-do list, every failure path, without waiting or sleeping |
| `ReportExcessBalanceAutomationTest` | An automation following up a rule enforced after the fact |
| `CachedBalanceReadModelTest`, `InboundTrafficReadModelTest` | Read models, including one over the inbound stream |

## Eventstore examples

In [sliceworkz-eventstore-examples](https://github.com/sliceworkz/eventstore/tree/v0.16.0/sliceworkz-eventstore-examples),
package `org.sliceworkz.eventstore.examples`.

| Main class | What it shows |
|---|---|
| `AppendAndQueryAllExample` | An in-memory store, a stream, three appends and a query of everything, with and without the event metadata. |
| `OptimisticLockExample` | Queries by event type and by tag, and the DCB loop: pin the head, read the facts, append with `AppendCriteria`, and the `OptimisticLockingException` when a new fact arrived. Also a uniqueness check on an empty boundary. |
| `ProjectionExample` | A `Projection` per customer, run with a `Projector` over a shared stream. |
| `SavepointProjectionExample` | The savepoint pattern: a stock count summarises the stock level, and the projection starts from the newest count with `initQuery()`. |
| `NotifiedProjectionExample` | A projection driven by append notifications, with a bookmark, batches, and recovery from a batch that fails. |
| `TaggedEventsExample` | Events that state their own tags and the tags they require, role tags beside entity tags, and an append refused for a missing tag. |
| `UpcastingExample` | Reading stored events into new event classes with upcasters. |
| `AggregateExample` | An event-sourced aggregate with optimistic locking done the DCB way, and a decision on outdated information being refused. |
| `AggregateAndDCBExample` | Classic aggregates combined with DCB, with one filter shared by the read and the append's boundary. |
| `DocumentVersionsExample` | Versions of a document that branch from a point in its history and merge again, using tags and bounded filter items, with a conflicting merge refused. |
| `SubscribeToAppendsExample` | Following appends made by another process through PostgreSQL's LISTEN/NOTIFY. This one needs a database and a `db.properties`; its class comment says how to set them up. |

The two aggregate examples are deliberately minimal: they show the mechanism, and their class comments
say they are not a template for production code. The [tutorials](/eventstore/tutorials/your-first-event-store/)
on this site build the same ideas step by step.

## Talks and articles

None are listed yet. Talks, articles and other material about the libraries will appear here once they are
published.
