---
title: "Offer a slice outside the application"
description: "Declare per slice what people, integrations and AI agents may use through an API or an MCP server, look that up where a call comes in, and record which key it was made with."
library: eventmodeling
kind: how-to
order: 11
related:
  - /eventmodeling/concepts/bounded-contexts-and-feature-slices/
  - /eventmodeling/how-to/observe-a-bounded-context/
  - /eventmodeling/concepts/who-may-do-what/
---

Your own screens use every slice, as far as the user's role allows. Somebody else's program or an AI agent should
reach only what you meant them to. That is a decision per slice, so the slice declares it. This guide shows how to
declare it, check it where a call comes in, and bind the key the call was made with.

The framework records and checks the declaration. **It opens nothing**: serving an API or an MCP server, issuing
keys and deciding what a key may use are your application's.

## Declare what the slice offers

Call `capability()` in the hook of the aspect that serves the slice:

```java
@FeatureSlice(chapter = "Account information")
public class AccountDetailsFeatureSlice implements Slice<Banking> {

    @Override
    public void configureQuery ( BoundedContextBuilder<Banking> builder ) {
        builder.capability().forPersons(API).forIntegrations(API).forAgents(API, MCP);
        builder.readmodel(AccountDetailsReadModel.class).live();
    }
}
```

`API` and `MCP` are the two values of `Channel`, imported statically from
`org.sliceworkz.eventmodeling.capabilities.Channel`.

| | Who that is | `API` | `MCP` |
|---|---|---|---|
| `forPersons` | a person with a key, or an AI agent of their own; what they do is their act | yes | yes |
| `forIntegrations` | a program linked to an organisation, belonging to nobody | yes | no: a program uses the API |
| `forAgents` | an AI agent working for an organisation, with nobody beside it | yes | yes |

**A slice that says nothing is offered to nobody.** Forgetting the call closes a door, never opens one.

- **Give the slice a package of its own.** A package is how an endpoint is known to belong to a slice, so `build()`
  refuses a slice that offers something and shares its package with another slice, deployed or not.
- **Declare it in the aspect that serves it.** An instance that runs only queries never calls `configureCommand`,
  and so does not know what is declared there.

## Keep the id when you rename the slice

A capability has an id made of the context interface's name and the slice's name, in kebab case:
`banking/account-details`. Keys name it, so it has to stay the same. After renaming the slice, keep its old part:

```java
builder.capability().id("account-details").forPersons(API);
```

Renaming the context interface changes the ids of all its slices.

## Check it where a call comes in

The built context answers which capability a component belongs to, by the component's package:

```java
Optional<BusinessCapability> capability = banking.businessCapabilityOf(endpointHandler.getClass());

boolean open = capability
    .map(c -> c.offeredTo(Audience.INTEGRATIONS, Channel.API))
    .orElse(false);                                                // not declared: closed
```

An endpoint written as `this::get` belongs to the package of the class it is written in. A class in any other
package, a subpackage included, belongs to no capability, so it stays closed. `businessCapabilities()` lists
everything declared on this instance, to show what a key can be given. Both are the owner's, so ask them where you
build the context and hand the answer on.

A starting context also announces them on `BoundedContextStarting.businessCapabilities`, so monitoring shows what
each deployment offers.

## Bind the key a call was made with

Whoever checks the key binds a tracing that names it, for the time of the call:

```java
Tracing call = Tracing.actorAndChannel(serviceAccountId, null)
    .through(Entry.api("account-data/v1"))              // where it came in
    .key(keyId, Caller.INTEGRATION);                  // the key's id, never the key itself

TracingScope.run(call, () -> app.execute(command));
```

| `Caller` | Who calls |
|---|---|
| `PERSON` | a program with a person's own key |
| `PERSONS_AGENT` | a person's own AI agent, which can ask that person |
| `INTEGRATION` | a program linked to an organisation |
| `AGENT` | an AI agent working for an organisation |

Every event the call raises then carries:

```text
x-channel:API  x-entered-through:API/account-data/v1  x-key-id:key-42  x-caller:INTEGRATION
```

- **"What did this key do"** is a query by tag: `EventFilter.forTags(Tracing.TAG_KEY_ID, "key-42")`.
- **Use the key's id only, not its name.** People write their own name in a key's name, and a tag cannot be erased.
- **The key belongs to the call alone.** An automation or a policy that reacts later was not called with it and does
  not carry it. It does carry `x-entered-through`, which belongs to the whole flow.

### A key overrides no business rule

An override is a person's deliberate decision, so a call made with a key cannot make one, whatever the command
allows. The violated rule comes back as blocking, with a reason saying that a person has to do it, from `execute`
and `evaluate` alike. Only `Caller.PERSONS_AGENT` may override, because it can ask its person first. See
[Enforce a business rule](/eventmodeling/how-to/enforce-a-business-rule/#decide-who-may-override).
