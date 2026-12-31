---
title: "Slice types and members"
description: "The @FeatureSlice annotation, the Slice interface and its configure and start methods, the SliceType values with the rule that derives them, and the members a slice reports."
library: eventmodeling
kind: reference
order: 3
related:
  - /eventmodeling/concepts/bounded-contexts-and-feature-slices/
  - /concepts/event-modeling-and-slices/
  - /eventmodeling/reference/bounded-context-builder/
  - /eventmodeling/reference/monitoring-events-and-management-instructions/
---

A feature slice is a class annotated `@FeatureSlice` that implements `Slice<C>`, found by the package scan
`features().rootPackage(...)` configures. Its type is never declared: the framework derives it from the
components the slice registers. This page lists the annotation, the interface, the type rule and the member
descriptors, as of eventmodeling 0.15.0. The slice types live in `org.sliceworkz.eventmodeling.slices`; the
member types are nested in `org.sliceworkz.eventmodeling.boundedcontext.BoundedContextEvent`.

```java
@FeatureSlice(chapter = "Accounts")
public class OpenAccountFeatureSlice implements Slice<Banking> {

    @Override
    public void configureCommand ( BoundedContextBuilder<Banking> builder ) {
        builder.command(OpenAccountCommand.class);
    }

    @Override
    public void startCommand ( Banking banking ) {
        // wire an endpoint that executes OpenAccountCommand
    }
}
```

## `@FeatureSlice`

Runtime-retained, on a type.

| Element | Default | Meaning |
|---|---|---|
| `chapter()` | `""` | The chapter of the event model the slice belongs to. Empty for a slice in no chapter. |

The annotation carries nothing the code can say. The slice's name, its bounded context and its type are
read off the class.

## `Slice<C extends BoundedContext<?,?,?>>`

`C` decides which context deploys the slice. A scanned slice is deployed only when its declared `C` can
accept the type of the context being built, so a slice declared over a supertype is deployed by every
context that extends it, and a raw `Slice` by every context. A slice of another context in the same package
is skipped and does not appear in either inventory.

All methods have defaults.

| Method | Default | Meaning |
|---|---|---|
| `String name()` | the simple class name without the `FeatureSlice` suffix | The slice's name in every report. |
| `String chapter()` | the annotation's `chapter()`, `""` without one | The slice's chapter. |
| `FeatureSlice meta()` | the annotation on the class, `null` when absent | |
| `void configureCommand(BoundedContextBuilder<C>)` | does nothing | Called during `build()` when commands are enabled. Register commands, the read models the command side reads, business rules. |
| `void configureQuery(BoundedContextBuilder<C>)` | does nothing | Called during `build()` when queries are enabled. Register the read models queries read. |
| `void configureAutomation(BoundedContextBuilder<C>)` | does nothing | Called during `build()` when automations are enabled. Register automations, their to-do lists, policies and publishers. |
| `void configureProjection(BoundedContextBuilder<C>)` | does nothing | Called during `build()` when projections are enabled. Register eventually consistent read models a processor keeps current. |
| `void startCommand(C)` | does nothing | Called during the first `start()` when commands are enabled. Wire endpoints that execute commands. |
| `void startQuery(C)` | does nothing | Called during the first `start()` when queries are enabled. |
| `void startAutomation(C)` | does nothing | Called during the first `start()` when automations are enabled. |
| `void startProjection(C)` | does nothing | Called during the first `start()` when projections are enabled. |

Configuration runs in the order command, query, automation, projection, per slice, during `build()`. The
`start...` methods run in the same order per deployed slice, after `BoundedContextStarting` is emitted and
before the processors start. They run once per context: a stopped context that is started again
does not run them, since what they wired is still there. A slice's `start...` methods are handed a view of the context whose
`port(...)` attributes calls made outside any component to that slice.

## `Aspect`

The four parts of a slice a deployment can run, switched with `features().enable...()` /
`disable...()`.

| Value | What runs |
|---|---|
| `COMMAND` | the state-change side: `configureCommand`, `startCommand` |
| `QUERY` | read models projected per read to answer requests: `configureQuery`, `startQuery` |
| `AUTOMATION` | automations, policies and publishers: `configureAutomation`, `startAutomation` |
| `PROJECTION` | the processors of eventually consistent read models: `configureProjection`, `startProjection` |

## `SliceType`

| Value | Event Modeling pattern |
|---|---|
| `STATE_CHANGE` | trigger → command → event |
| `STATE_VIEW` | events → read model → UI/API |
| `AUTOMATION` | events → to-do list → processor → command → event; a policy, event → processor → command → event; or a slice that only publishes domain events as an outbound event |
| `TRANSLATION` | inbound event → processor → command → event |
| `UNCLEAR` | parts that fit more than one pattern, or none |
| `UNDEFINED` | no parts the derivation can see |

### `SliceType.derive`

```java
static SliceType derive ( int commands, int readModels, int producedDomainEvents,
                          int triggeringDomainEvents, int inboundEvents, int outboundEvents )
static SliceType derive ( int commands, int readModels, int producedDomainEvents,
                          int inboundEvents, int outboundEvents )   // no triggering events
```

When every count is zero the type is `UNDEFINED`. Otherwise each pattern below is tested; exactly one
matching type gives that type, anything else gives `UNCLEAR`. The three automation forms count as one type.

| Pattern | commands | readModels | producedDomainEvents | triggeringDomainEvents | inboundEvents | outboundEvents |
|---|---|---|---|---|---|---|
| `STATE_CHANGE` | ≥ 1 | 0 | ≥ 1 | 0 | 0 | any |
| `STATE_VIEW` | 0 | ≥ 1 | any | 0 | 0 | 0 |
| `AUTOMATION` (to-do list) | ≥ 1 | ≥ 1 | any | 0 | 0 | any |
| `AUTOMATION` (policy) | ≥ 1 | 0 | any | ≥ 1 | 0 | any |
| `AUTOMATION` (publication only) | 0 | any | ≥ 1 | 0 | 0 | ≥ 1 |
| `TRANSLATION` | ≥ 1 | 0 | any | 0 | ≥ 1 | 0 |

A command beside the events it raises is a state change; a command beside the event that triggers it is a
policy. A command beside a read model is an automation, because the read model is taken for the to-do list
the command is issued from.

### `SliceType.of(Collection<SliceMember>)`

Maps the members a slice registered onto the counts above, then calls `derive`. `null` or empty is
`UNDEFINED`. The code cannot say which events a command raises, so every command counts as raising one.

| `MemberKind` | commands | readModels | producedDomainEvents | triggeringDomainEvents | inboundEvents | outboundEvents |
|---|---|---|---|---|---|---|
| `COMMAND` | +1 | | +1 | | | |
| `AGGREGATE` | +1 | | +1 | | | |
| `READ_MODEL` | | +1 | | | | |
| `AUTOMATION` | +1 | +1 | +1 | | | |
| `POLICY` | +1 | | +1 | +1 | | |
| `TRANSLATOR` | +1 | | +1 | | +1 | |
| `PUBLISHER` | | | +1 | | | +1 |
| `DISPATCHER` | | | | | | +1 |
| `PUBLICATION_READ_MODEL` | | | | | | |

An automation counts its to-do list whether or not the same slice registers it.

Consequences:

- Only what is registered counts. A slice that only wires an endpoint in `startCommand` is `UNDEFINED`;
  declaring the command with `builder.command(...)` makes it a `STATE_CHANGE`.
- Only what is deployed is registered. An instance that runs some aspects sees only the members registered
  in those, and an undeployed slice is `UNDEFINED`. A reader combining instances derives the type again
  from the union of their members.
- A slice with a command and the read model its screen shows comes out as `AUTOMATION`. In Event Modeling
  that is two slices.

## `FeatureSlice` descriptor

`BoundedContextEvent.FeatureSlice` describes a slice on `BoundedContextStarting` and on the events about
the slice's work.

| Field | Type | Meaning |
|---|---|---|
| `name` | `String` | `Slice.name()`. |
| `type` | `SliceType` | `SliceType.of(members)`: the type of what this instance deployed of the slice. |
| `context` | `String` | The simple name of the `C` in `Slice<C>`; `null` for a raw `Slice`. |
| `chapter` | `String` | The annotation's `chapter`. |
| `members` | `Set<SliceMember>` | What the slice registered while the context was built. Never `null`. |

## `SliceMember`

| Field | Type | Meaning |
|---|---|---|
| `name` | `String` | The member's name as the events about its work name it: a read model by `readmodelName()`, a policy by `policyName()`, the rest by simple class name. |
| `kind` | `MemberKind` | What it is. |
| `aspect` | `Aspect` | The aspect it was registered in. The same read model class registered in two aspects is two members. |
| `projection` | `ReadModelProjection` | For a read model: `LIVE` (registered by class, projected per read, no processor) or `EVENTUALLY_CONSISTENT` (registered as an instance, projected by a processor). `null` for other kinds. |
| `stream` | `String` | For a read model over the inbound or outbound stream: `inbound` or `outbound`. `null` for the domain stream and for other kinds. |
| `reads` | `Set<String>` | The stored event type names the member is fed, read off its filter: a translator's, publisher's, dispatcher's or policy's `eventFilter()`, and the `eventQuery()` filter of a read model registered as an instance. A sealed interface in the filter stands for every type under it; `@EventName` is honoured. Empty for a filter that matches nothing. `null` where the types are not known: a filter item naming no type (match-all, tags only), a live read model, a command, an aggregate, an automation. |

## `MemberKind`

| Value | Registered by |
|---|---|
| `COMMAND` | `builder.command(...)` |
| `READ_MODEL` | `builder.readmodel(...)`, or `inbound()`/`outbound().readmodel(...)` |
| `AUTOMATION` | `builder.automation(...)` |
| `TRANSLATOR` | `inbound().translator(...)` |
| `DISPATCHER` | `outbound().dispatcher(...)` |
| `PUBLISHER` | `outbound().publisher(...)` |
| `AGGREGATE` | `builder.aggregate(...)` |
| `POLICY` | `builder.policy(...)` |
| `PUBLICATION_READ_MODEL` | a live read model the slice registers only because a publisher of the same slice declares it in `reads()`. Registered for anything else as well, it is a `READ_MODEL`. |

## `ReadModelProjection`

| Value | Meaning |
|---|---|
| `LIVE` | Registered by class: projected when read, into a fresh instance. |
| `EVENTUALLY_CONSISTENT` | Registered as an instance: projected in the background by a processor of its own. |
