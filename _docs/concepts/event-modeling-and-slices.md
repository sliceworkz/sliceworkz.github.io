---
title: "Event Modeling and slices"
description: "The four Event Modeling patterns, the elements of an event model, and how a vertical slice becomes a feature-slice package in Eventmodeling."
library: site
section: concepts
order: 2
related:
  - /eventmodeling/concepts/bounded-contexts-and-feature-slices/
  - /eventmodeling/reference/slice-types-and-members/
  - /concepts/event-sourcing/
---

[Event Modeling](https://eventmodeling.org) describes a system as a timeline: what a user sees, what they
do, which facts that records, and what happens next. The model is cut into **slices**, each one a small,
complete piece of behaviour. Eventmodeling turns each slice of such a model into one package of Java code.
This page explains the patterns a slice follows, the elements it is made of, and how a slice maps onto the
framework.

## The four patterns

Every slice in an event model follows one of four patterns.

| Pattern | Flow | Example |
|---|---|---|
| **State change** | trigger → command → domain event | A clerk freezes an account; `AccountFrozen` is recorded |
| **State view** | domain events → read model → screen or API | The account details screen shows the balance and whether the account is frozen |
| **Automation** | domain events → to-do list → processor → command → domain event | At month end, every open account is closed for the month |
| | *or as a policy:* domain event → command → domain event | Whenever an account is frozen, block its cards |
| **Translation** | external event → command → domain event | A payment provider reports a settled payment; the payment is recorded as settled |

A state change is where rules are checked: the command reads the facts it needs and refuses what history
does not permit. A state view only reads. An automation is work the system does by itself. A translation
brings in what another system says, in this system's own terms.

An automation comes in two forms. A **to-do list** is a read model of outstanding work, which a processor
works through item by item; it suits work that depends on time, collects several facts, calls out to
another system, or must be retried while the rest goes on. A **policy** reacts to one event directly:
whenever this happens, issue that command. It suits the common case of one reaction per occurrence of an
event.

A fifth flow is not a pattern of its own in the model: telling other systems what happened. In the model
it is an integration event attached to the slice whose domain event it reports.

## The elements

| Element | What it is |
|---|---|
| **Command** | A request to change something, made by a user, a processor or another system. It is accepted or refused. |
| **Domain event** | A fact this bounded context recorded, in the past tense: `AccountOpened`, `MoneyDeposited`. |
| **Read model** | Information projected from domain events for someone to see or for a decision to use. |
| **Integration event** | A fact exchanged with another system: *inbound* when it comes in, *outbound* when this system publishes it. |
| **Automation** | Work done without a user: a processor working through a to-do list, or a policy reacting to an event. |
| **Actor** | Who triggers a command or reads a read model: a person, a processor or an external system. |
| **Bounded context** | The part of the system within which these names have one meaning. It owns its events. |

## A slice is a package

In Eventmodeling each slice of the model is a **feature slice**: a class annotated `@FeatureSlice` that
implements `Slice<C>`, where `C` is the bounded context it belongs to, plus the classes it registers, all
in one package. From the framework's banking example:

```text
banking/features/
  freezeaccount/          state change
    FreezeAccountFeatureSlice.java
    FreezeAccountCommand.java
  accountdetails/         state view
    AccountDetailsFeatureSlice.java
    AccountDetailsReadModel.java
  closemonth/             automation with a to-do list
    CloseMonthFeatureSlice.java
    AccountsToCloseTodoList.java
    MonthEndClosingAutomation.java
    CloseMonthCommand.java
  blockcardsofaccount/    automation as a policy
    BlockCardsOfAccountFeatureSlice.java
    BlockCardsOfAccountPolicy.java
    BlockCardsOfAccountCommand.java
```

The slice class registers its parts on the bounded context. A state change only declares its command:

```java
@FeatureSlice(chapter = "Accounts")
public class FreezeAccountFeatureSlice implements Slice<Banking> {

    @Override
    public void configureCommand ( BoundedContextBuilder<Banking> builder ) {
        builder.command(FreezeAccountCommand.class);
    }
}
```

The framework finds every feature slice under a root package when the bounded context is built. A slice
holds everything it needs, including the decision models its command reads, and nothing another slice can
reach into. Changing one slice therefore touches one package.

Each element has a type in the code:

| Model element | In Eventmodeling |
|---|---|
| Command | `Command<D>`, deciding on `DecisionModel`s and raising domain events (`CommandWithResult<D,R>` when the caller needs what it decided) |
| Domain event | a record under the bounded context's sealed domain event interface |
| Read model | `ReadModel<D>`, projected per read (live) or in the background (eventually consistent) |
| To-do list and processor | `TodoListReadModel` and `Automation` |
| Policy | `Policy<D>`, answering the command to issue for an event |
| Inbound integration event | a record under the inbound event interface, turned into domain events by a `Translator` |
| Outbound integration event | a record under the outbound event interface, mapped from domain events by a `Publisher` and sent by a `Dispatcher` |
| Bounded context | an interface extending `BoundedContext<D,I,O>` |

## The type of a slice is derived

A slice does not state which pattern it follows. The framework derives its type from what it registers: a
command raising events is a state change, read models alone are a state view, a to-do list with an
automation or a policy is an automation, a translator is a translation. A command beside a read model is
also an automation, because that is how the model reads it: a slice that changes state and also shows a
view is two slices in Event Modeling.

The rule is the same one a modelling tool applies to the model, so a slice in the code and the same slice
in the model come out as the same type. [Slice types and members](/eventmodeling/reference/slice-types-and-members/)
lists the rule in full.

## Aspects: where each part runs

A slice registers its parts in up to four hooks, one per aspect: `configureCommand`, `configureQuery`,
`configureAutomation` and `configureProjection`, with a matching `start...` hook to wire an endpoint. A
deployment chooses which aspects an instance runs, so one bounded context can be split over a process that
serves requests and a process that runs the automations, without changing any slice. See
[Bounded contexts and feature slices](/eventmodeling/concepts/bounded-contexts-and-feature-slices/).

## Where to go next

- [Your first bounded context](/eventmodeling/tutorials/your-first-bounded-context/) builds a state change
  and a state view step by step.
- [Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/)
  covers the two forms of automation.
- [Translate, publish and dispatch](/eventmodeling/how-to/translate-publish-and-dispatch/) covers the edges.
- The [glossary](/concepts/glossary/) defines every term on this page.
