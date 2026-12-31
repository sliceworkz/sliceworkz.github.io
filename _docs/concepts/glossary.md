---
title: "Glossary"
description: "Short definitions of the terms used across the Sliceworkz documentation, each with the page that covers it."
library: site
section: concepts
order: 4
related:
  - /concepts/event-sourcing/
  - /concepts/event-modeling-and-slices/
  - /eventstore/reference/core-types/
---

The terms used on this site, in alphabetical order. **ES** marks a term from Eventstore, **EM** one from
Eventmodeling; a term without a mark is general. Each links to the page that covers it.

| Term | Definition |
|---|---|
| **Actor** | Who triggers a command or reads a read model in an event model: a person, a processor or an external system. See [Event Modeling and slices](/concepts/event-modeling-and-slices/#the-elements). |
| **Aggregate** | A cluster of state with one consistency boundary, loaded from its events and appended to as a whole. Eventstore supports aggregates beside DCB (ES); Eventmodeling has an `Aggregate` type (EM). See [DCB and aggregates](/eventstore/concepts/dcb-and-aggregates/). |
| **Append criteria** (ES) | `AppendCriteria`: an event filter and the reference a decision was made at. The append is refused with `OptimisticLockingException` when an event matching the filter was stored after that reference. See [Append events](/eventstore/how-to/append-events/). |
| **Automation** (EM) | Work the system does without a user: an `Automation` working through a to-do list, or a policy. See [Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/). |
| **Bookmark** (ES) | A reader's stored position in a stream: the last event it handled, and how far it has read. A projector resumes from it after a restart. See [Bookmark a reader](/eventstore/how-to/bookmark-a-reader/). |
| **Bounded context** | The part of a system within which names have one meaning and which owns its events. In Eventmodeling, an interface extending `BoundedContext<D,I,O>`, built from feature slices (EM). See [Bounded contexts and feature slices](/eventmodeling/concepts/bounded-contexts-and-feature-slices/). |
| **Business rule** (EM) | A `BusinessRule` people may break under conditions, with an enforcement level from strictly enforced to guideline. See [Business rules and enforcement levels](/eventmodeling/concepts/business-rules-and-enforcement-levels/). |
| **Business capability** (EM) | A `BusinessCapability`: what a slice offers to people, integrations and AI agents outside the application's own screens. See [Offer a slice outside the application](/eventmodeling/how-to/offer-a-slice-outside/). |
| **Business message** (EM) | A `BusinessMessage`: what the domain tells a person, as a code, typed arguments and an English fallback, so a front end words it in their language. See [Word messages in the reader's language](/eventmodeling/how-to/word-messages-in-the-readers-language/). |
| **Command** | A request to change something, accepted or refused. In Eventmodeling a `Command<D>` that reads decision models and raises domain events (EM). See [Write a command](/eventmodeling/how-to/write-a-command/). |
| **Consistency boundary** | The set of facts a decision depends on, which must not change between reading them and recording the decision. See [Commands and the consistency boundary](/eventmodeling/concepts/commands-and-the-consistency-boundary/). |
| **Correlation id** (EM) | An `x-correlation-id` tag naming the flow an event belongs to, carried from a command through automations and translators. See [Observe a bounded context](/eventmodeling/how-to/observe-a-bounded-context/). |
| **Crypto-shredding** (ES) | Erasing personal data by destroying the key it was encrypted with, so the event log is never rewritten. See [Crypto-shredding](/eventstore/concepts/crypto-shredding/). |
| **Data subject** (ES) | `DataSubject`: the person (type, id and category) a `Shreddable` value is encrypted for. See [Erase personal data](/eventstore/how-to/erase-personal-data/). |
| **DCB** | Dynamic Consistency Boundary: a [specification](https://dcb.events/specification/) in which each decision chooses its own consistency boundary as a filter over tagged events. See [Make a decision with DCB](/eventstore/tutorials/make-a-decision-with-dcb/). |
| **Decision model** (EM) | A `DecisionModel` a command reads to decide: it declares the events it needs and folds them into the state the decision uses. Its filter becomes part of the command's consistency boundary. See [Write a command](/eventmodeling/how-to/write-a-command/). |
| **Dispatcher** (EM) | A `Dispatcher` that reads the outbound stream and sends each outbound event to an external system. See [Translate, publish and dispatch](/eventmodeling/how-to/translate-publish-and-dispatch/). |
| **Domain event** | A fact a bounded context recorded, named in the past tense, as a record under a sealed interface. See [Define events](/eventstore/how-to/define-events/). |
| **Entity** (EM) | `Entity`: a kind of thing with identity that events are about. Its name is the tag key, and it mints and reads typed ids. See [Tag events with entities](/eventmodeling/how-to/tag-events-with-entities/). |
| **Entry** (EM) | `Entry`: the application a flow came in through (a user interface, an API or an MCP server), kept on every event of the flow. See [Observe a bounded context](/eventmodeling/how-to/observe-a-bounded-context/#where-a-flow-came-in). |
| **Event filter** (ES) | `EventFilter`: which events are relevant, as a union of items of event types, tags and optional bounds. See [Query events](/eventstore/how-to/query-events/). |
| **Event query** (ES) | `EventQuery`: how a filter is read: forwards or backwards, with a limit, up to a read bound. See [Query events](/eventstore/how-to/query-events/). |
| **Event stream** (ES) | `EventStream<E>`: a typed view on the events of one `EventStreamId` (a context and a purpose). See [Your first event store](/eventstore/tutorials/your-first-event-store/). |
| **Eventually consistent read model** (EM) | A read model projected in the background, from a bookmark, and read as it stands. See [Choosing a read model](/eventmodeling/concepts/choosing-a-read-model/). |
| **Feature slice** (EM) | A class annotated `@FeatureSlice` implementing `Slice<C>`, with the parts it registers in one package: one slice of the event model. See [Event Modeling and slices](/concepts/event-modeling-and-slices/#a-slice-is-a-package). |
| **Fencing token** (ES) | A number that grows on every acquisition of a lease, so writes by a holder that lost its lease can be recognised. See [Elect a leader](/eventstore/how-to/elect-a-leader/). |
| **Head** (ES) | The reference of the newest stored event of a stream, read with `head()`. A decision pins its boundary at the head before reading. See [Make a decision with DCB](/eventstore/tutorials/make-a-decision-with-dcb/). |
| **Idempotency key** (ES) | A key on an event that makes an append safe to retry: an event whose key is already stored on the stream is not stored again. See [Append events](/eventstore/how-to/append-events/). |
| **Inbound event** (EM) | An integration event received from another system, stored on the bounded context's inbound stream and turned into domain events by a translator. See [Translate, publish and dispatch](/eventmodeling/how-to/translate-publish-and-dispatch/). |
| **Integration event** | A fact exchanged with another system: inbound or outbound. See [Event Modeling and slices](/concepts/event-modeling-and-slices/#the-elements). |
| **Lease** (ES) | A named lease held by one instance at a time, renewed by heartbeat and taken over when it expires. Eventmodeling elects the instance that runs each background processor with it. See [Elect a leader](/eventstore/how-to/elect-a-leader/) and [Leader election and failure handling](/eventmodeling/concepts/leader-election-and-failure-handling/). |
| **Legacy event** (ES) | A stored event class annotated `@LegacyEvent`, read into a current class by an upcaster. See [Upcast or rename an event](/eventstore/how-to/upcast-or-rename-an-event/). |
| **Live model** (EM) | A read model projected for each read, so it is always current. See [Choosing a read model](/eventmodeling/concepts/choosing-a-read-model/). |
| **Optimistic locking** (ES) | Detecting a conflicting change at append time instead of locking up front. A conflict is an `OptimisticLockingException`; the answer is to read and decide again. See [Retry a command on a conflict](/eventmodeling/how-to/retry-a-command-on-a-conflict/). |
| **Outbound event** (EM) | An integration event this bounded context publishes, written to its outbound stream by a publisher. See [Translate, publish and dispatch](/eventmodeling/how-to/translate-publish-and-dispatch/). |
| **Policy** (EM) | A `Policy` that reacts to an event by answering the command to issue: whenever this happens, do that. See [Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/). |
| **Port** (EM) | An interface a slice calls to reach outside its bounded context, bound to an adapter by the application. See [Call the outside world through ports](/eventmodeling/how-to/call-the-outside-world-through-ports/). |
| **Projection** (ES) | A `Projection`: an event filter and a handler that folds events into state. See [Project events](/eventstore/how-to/project-events/). |
| **Projector** (ES) | `Projector`: runs a projection over a stream in batches, optionally from a bookmark and on every new append. See [Project events](/eventstore/how-to/project-events/). |
| **Publisher** (EM) | A `Publisher` that maps domain events into outbound events, the only writer of the outbound stream. See [Translate, publish and dispatch](/eventmodeling/how-to/translate-publish-and-dispatch/). |
| **Read model** | Information projected from events for someone to see or for a decision to use. In Eventmodeling a `ReadModel<D>`, live or eventually consistent (EM). See [Build a read model](/eventmodeling/how-to/build-a-read-model/). |
| **Savepoint** (ES) | An event that summarises state at a point in time, such as a stock count, so a projection starts from the newest one instead of from the beginning. See [Use the savepoint pattern](/eventstore/how-to/use-the-savepoint-pattern/). |
| **Shreddable** (ES) | `Shreddable<T>`: a record component encrypted under its data subject's key, which reads as shredded once the key is erased. See [Erase personal data](/eventstore/how-to/erase-personal-data/). |
| **Slice** | A small, complete piece of behaviour in an event model: a state change, a state view, an automation or a translation. See [Event Modeling and slices](/concepts/event-modeling-and-slices/). |
| **Storage** (ES) | `EventStorage`: the backend that holds the events (PostgreSQL, in-memory, in-memory persisted to files). See [Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/). |
| **Tag** (ES) | A key-value pair on an event, such as `customer:123`, saying what the event is about. Queries and consistency boundaries select events by tag. See [Define events](/eventstore/how-to/define-events/). |
| **To-do list** (EM) | A `TodoListReadModel` that holds outstanding work, item by item, for an automation to work through. See [Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/). |
| **Translator** (EM) | A `Translator` that turns inbound events into domain events. See [Translate, publish and dispatch](/eventmodeling/how-to/translate-publish-and-dispatch/). |
| **Upcaster** (ES) | An `Upcaster` that reads a legacy event into its current form, possibly through several versions. See [Upcast or rename an event](/eventstore/how-to/upcast-or-rename-an-event/). |
