---
title: "Event sourcing in one page"
description: "What event sourcing is, how state is derived from events, how decisions are made on facts, and what it costs."
library: site
section: concepts
order: 1
related:
  - /concepts/event-modeling-and-slices/
  - /eventstore/concepts/dcb-and-aggregates/
  - /eventmodeling/concepts/choosing-a-read-model/
---

An event-sourced application stores what happened, as a sequence of events, and derives everything else
from that sequence. This page explains the idea in the terms both Sliceworkz libraries use, and links to
the pages that cover each part in depth.

## Events are the record

An event is a fact the application recorded: `CustomerRegistered`, `MoneyDeposited`, `AccountFrozen`. It
is named in the past tense, because it describes something that has already happened, and it is never
changed or deleted afterwards. In Java an event is a record under a sealed interface:

```java
sealed interface CustomerEvent {
    record CustomerRegistered ( String id, String name ) implements CustomerEvent { }
    record CustomerNameChanged ( String id, String name ) implements CustomerEvent { }
    record CustomerChurned ( String id ) implements CustomerEvent { }
}
```

The store keeps each event with its type name, its payload, the moment it was stored, a reference that
gives it a place in the order of the log, and **tags**: key-value pairs such as `customer:123` that say what
the event is about. Tags are how you find events across types, and how you draw a consistency boundary
around the facts a decision depends on. See [Define events](/eventstore/how-to/define-events/) and
[Append events](/eventstore/how-to/append-events/).

Because events are immutable, their names and shapes are a format your history is written in. A class
rename or a changed field does not rewrite the events already stored, so the store gives you tools to read
old events into new classes: [Upcast or rename an event](/eventstore/how-to/upcast-or-rename-an-event/).

## State is derived by projection

There is no table holding "the current customer". To know a customer's name, you read that customer's
events in order and fold them into a value: registered as John, renamed to Jane, so the name is Jane. That
fold is a **projection**.

A projection can be run when it is needed, over just the events it asks for. Or it can run in the
background, keep its result in memory or in a database table, and remember how far it got with a
**bookmark**, so that a restart continues where it stopped. Both answer from the same events, and you can
build a new projection at any time by reading history again from the beginning. A screen that needs a new
view of the data gets a new projection; nothing is migrated.

The cost of the background kind is lag: its answer reflects the events it has read so far. Choosing
between "read now, always current" and "read ahead, slightly behind" is a decision you make per view. See
[Project events](/eventstore/how-to/project-events/) and, in Eventmodeling,
[Choosing a read model](/eventmodeling/concepts/choosing-a-read-model/).

## Decisions are made on facts

Before an application records a new event, it checks the rules that apply: an account can only be frozen
once, a course cannot take more students than it has seats. The check reads the relevant past events,
decides, and appends.

Between the read and the append, another request may record a fact that changes the answer. An event
store must detect that, or two requests can both pass a rule that only one of them should. The classic
answer is a stream per aggregate (one stream per order, per account), with a version number checked on
append. Its limit is that every rule has to fit inside one aggregate.

Eventstore implements the [Dynamic Consistency Boundary](https://dcb.events/specification/) instead. A
decision describes the facts it read as a filter (these event types, with these tags), and the append
carries that filter and the position the decision was made at. The store refuses the append if any event
matching the filter was stored after that position. The boundary is chosen per decision, so a rule that
spans two customers, or a customer and a course, needs no new aggregate. See
[Make a decision with DCB](/eventstore/tutorials/make-a-decision-with-dcb/) and
[DCB and aggregates](/eventstore/concepts/dcb-and-aggregates/).

A refused append is the normal outcome under contention. The answer is to read again and decide again,
because the new fact may change the decision. Eventmodeling does that for you with
`Execution.retrying()`: [Retry a command on a conflict](/eventmodeling/how-to/retry-a-command-on-a-conflict/).

## What you get

- **The history is kept.** You can answer questions about the past that nobody planned for, and audit
  who did what and when.
- **Views are cheap to add and to rebuild.** A new read model is a new projection over the same events.
- **Reactions are natural.** "Whenever an account is frozen, block its cards" is a component that reads
  new events and issues a command. In Eventmodeling that is a [policy or an automation](/eventmodeling/how-to/automate-with-todo-lists-and-policies/).
- **Integration goes through facts.** What another system needs to know is published from the events you
  already record.

## What it costs

- **Event design is a commitment.** Names and shapes of stored events are permanent. A validation added
  later must not reject events already stored; [Where a validation goes](/eventmodeling/concepts/where-validations-go/)
  explains how to keep the two apart.
- **Background views lag.** A caller that just wrote and immediately reads a background projection may not
  see its own write yet. Either read from a projection run on demand, or check that the view includes your
  write.
- **History grows.** Reads must be bounded or paged, and a long-lived entity needs a way to start a fold
  from a summary. See [Use the savepoint pattern](/eventstore/how-to/use-the-savepoint-pattern/) and
  [Stream design and performance](/eventstore/concepts/stream-design-and-performance/).
- **Personal data cannot simply be deleted** from an immutable log. Both libraries support crypto-shredding:
  personal fields are encrypted per person, and erasing the person destroys the key. See
  [Crypto-shredding](/eventstore/concepts/crypto-shredding/).
- **More moving parts.** Projections, bookmarks and background processors need monitoring. Eventmodeling
  reports what each one does; see [Observe a bounded context](/eventmodeling/how-to/observe-a-bounded-context/).

## Where to go next

[Which library do I need?](/start/which-library/) helps you choose between the store and the framework.
[Event Modeling and slices](/concepts/event-modeling-and-slices/) explains the design method Eventmodeling
is built for, and the [glossary](/concepts/glossary/) defines the terms used across the site.
