---
title: "Upcast or rename an event"
description: "Rename an event class without losing its history, change an event's shape with an upcaster, chain versions, and check the result against your stored events."
library: eventstore
kind: how-to
order: 8
related:
  - /eventstore/how-to/define-events/
  - /eventstore/how-to/query-events/#querying-with-legacy-events
  - /eventstore/how-to/import-and-migrate-events/
  - /eventstore/how-to/handle-errors/
---

Stored events never change, but the classes that read them do. This guide covers the changes you will make to an
event over the life of an application: giving its class another name, changing its fields, and doing that more than
once. [Define events](/eventstore/how-to/define-events/#event-type-names-are-wire-format) explains why a stored type
name is wire format and what upcasting is; this page is the procedure.

Pick the section that matches your change:

| You want to | Do this |
|---|---|
| rename the class, fields unchanged | [keep the stored name with `@EventName`](#rename-a-class-and-keep-its-stored-name) |
| change the fields | [add a legacy class and an upcaster](#change-an-events-shape) |
| change them again later | [chain a second upcaster](#add-another-version-later) |
| turn one old event into several, or into none | [declare the targets](#split-an-event-or-drop-it) |
| keep the clean name on the current class | [let the legacy classes carry the versions](#give-the-current-class-its-clean-name-back) |
| rewrite history instead | [change the stored names in the database](#rewrite-the-stored-names-instead) |

The examples use one stream, `customers`, opened with `store.getEventStream(...)` as in the other guides.

## Rename a class and keep its stored name

The name an event is stored under is the class's simple name, unless the class carries `@EventName`. So a rename in
your IDE changes the stored name of every *new* event, while the old events keep the old name, and reading them fails:

```text
No mapping found for event type 'CustomerRegistered'
```

When only the name changes, annotate the renamed class with the name its history was written under:

```java
import org.sliceworkz.eventstore.events.EventName;

public sealed interface CustomerEvent {
    @EventName("CustomerRegistered")
    record CustomerSignedUp ( String id, String name ) implements CustomerEvent { }
}
```

Old and new events are now both stored and read as `CustomerRegistered`, and your code sees `CustomerSignedUp`.
Nothing is upcast and nothing in the database changes. The value must be non-blank and carry no leading or trailing
whitespace, or `getEventStream` throws `IllegalArgumentException`.

The annotation applies to the class it is on only: it is not inherited.

## Change an event's shape

When the fields change, the old events still hold the old JSON. Keep a class that can read that JSON, mark it as
legacy, and give it an upcaster that turns it into the current event.

Say `CustomerRegistered(String name)` must become `CustomerRegistered(String firstName, String lastName, String email)`.

**1. Move the old record into a sealed legacy hierarchy, under its stored name.** Its class name is free, since
`@EventName` keeps the stored name:

```java
import org.sliceworkz.eventstore.events.EventName;
import org.sliceworkz.eventstore.events.LegacyEvent;

public sealed interface CustomerLegacyEvent {
    @EventName("CustomerRegistered")
    @LegacyEvent(upcaster = CustomerRegisteredV1Upcaster.class)
    record CustomerRegisteredV1 ( String name ) implements CustomerLegacyEvent { }
}
```

**2. Give the current record a new stored name.** Old and new JSON must not share one stored name, because a name
maps to exactly one class on a stream:

```java
public sealed interface CustomerEvent {
    @EventName("CustomerRegisteredV2")
    record CustomerRegistered ( String firstName, String lastName, String email ) implements CustomerEvent { }
}
```

Leaving out `@EventName` here is also fine if you rename the current class to something new instead
(`CustomerRegisteredV2`); what matters is that the stored names differ.

**3. Write the upcaster.** It needs a public no-argument constructor:

```java
import java.util.List;

import org.sliceworkz.eventstore.events.Upcaster;

public class CustomerRegisteredV1Upcaster
        implements Upcaster<CustomerLegacyEvent.CustomerRegisteredV1, CustomerEvent.CustomerRegistered> {

    @Override
    public List<CustomerEvent.CustomerRegistered> upcast ( CustomerLegacyEvent.CustomerRegisteredV1 old ) {
        String[] parts = old.name().split(" ", 2);
        return List.of(new CustomerEvent.CustomerRegistered(parts[0], parts.length > 1 ? parts[1] : "", null));
    }
}
```

The type arguments say what the upcaster reads and produces. Because the target is one record class, the default
`targetTypes()` derives it from the declaration and you write nothing more.

**4. Register the legacy hierarchy on the stream:**

```java
EventStream<CustomerEvent> stream = store.getEventStream(
    EventStreamId.forContext("customers"),
    CustomerEvent.class,          // what you append and read
    CustomerLegacyEvent.class);   // what history may also contain
```

Every place that opens this stream needs the legacy root; a stream opened without it fails on the first old event.

From now on a read returns only `CustomerEvent`s. An old event arrives as a `CustomerRegistered` with `email` null.
You cannot append a legacy event: the stream's type is `CustomerEvent`.

**An upcaster runs on every read, and must not refuse old data.** It is the place to fill in defaults for fields that
did not exist. A validation added to the current record's constructor applies to upcast events too, so an upcaster
that builds a record whose constructor rejects the old values turns that event into a read failure. Keep constructors
of event records lenient, or have the upcaster supply values the constructor accepts.

## Add another version later

When `CustomerRegistered` changes again, do not rewrite the first upcaster. The current record becomes the next
legacy version, and its upcaster leads on to the new current one:

```java
public sealed interface CustomerLegacyEvent {
    @EventName("CustomerRegistered")
    @LegacyEvent(upcaster = V1ToV2.class)
    record CustomerRegisteredV1 ( String name ) implements CustomerLegacyEvent { }

    @EventName("CustomerRegisteredV2")
    @LegacyEvent(upcaster = V2ToV3.class)
    record CustomerRegisteredV2 ( String firstName, String lastName, String email ) implements CustomerLegacyEvent { }
}

public sealed interface CustomerEvent {
    @EventName("CustomerRegisteredV3")
    record CustomerRegistered ( String firstName, String lastName, String email, String locale ) implements CustomerEvent { }
}

public class V1ToV2 implements Upcaster<CustomerLegacyEvent.CustomerRegisteredV1, CustomerLegacyEvent.CustomerRegisteredV2> {
    @Override
    public List<CustomerLegacyEvent.CustomerRegisteredV2> upcast ( CustomerLegacyEvent.CustomerRegisteredV1 old ) {
        String[] parts = old.name().split(" ", 2);
        return List.of(new CustomerLegacyEvent.CustomerRegisteredV2(parts[0], parts.length > 1 ? parts[1] : "", null));
    }
}

public class V2ToV3 implements Upcaster<CustomerLegacyEvent.CustomerRegisteredV2, CustomerEvent.CustomerRegistered> {
    @Override
    public List<CustomerEvent.CustomerRegistered> upcast ( CustomerLegacyEvent.CustomerRegisteredV2 old ) {
        return List.of(new CustomerEvent.CustomerRegistered(old.firstName(), old.lastName(), old.email(), "en"));
    }
}
```

`V1ToV2`'s target is itself a `@LegacyEvent`, so the store follows the chain until it reaches a current type: a stored
`CustomerRegistered` reads through both upcasters, a stored `CustomerRegisteredV2` through the second. Each upcaster
is written once, when its version arrives.

If a later hop throws, the `EventDeserializationException` names the *stored* type (the event you would set aside)
and its message names the upcaster that threw (the code to fix). See [Handle errors](/eventstore/how-to/handle-errors/).

## Split an event or drop it

An upcaster returns a `List`, so it can produce several events or none. In both cases the type argument cannot name
one record, so declare the produced types yourself by overriding `targetTypes()`:

```java
public class OrderCreatedUpcaster implements Upcaster<OrderLegacyEvent.OrderCreated, OrderEvent> {

    @Override
    public List<OrderEvent> upcast ( OrderLegacyEvent.OrderCreated old ) {
        return List.of(
            new OrderEvent.OrderPlaced(old.orderId(), old.customerId()),
            new OrderEvent.OrderLineAdded(old.orderId(), old.productId(), old.quantity()));
    }

    @Override
    public Set<Class<? extends OrderEvent>> targetTypes ( ) {
        return Set.of(OrderEvent.OrderPlaced.class, OrderEvent.OrderLineAdded.class);
    }
}
```

An upcaster that drops an obsolete event returns `List.of()` and declares `Set.of()`.

Declare exactly what the upcaster produces. The declaration decides which stored types a query fetches: a query for
`OrderLineAdded` fetches the stored `OrderCreated` events because this upcaster says it produces one. Declaring the
whole hierarchy would be correct and wasteful, since every query for any `OrderEvent` would then fetch these events
only to discard what they upcast into. Forgetting to override fails at stream creation instead: the default throws,
and `getEventStream` reports it naming the upcaster and telling you to override `targetTypes()`.

## Give the current class its clean name back

The steps above already leave you with a current class called `CustomerRegistered` and legacy classes with a version suffix.
That is usually what you want: application code uses the clean name, and only the legacy hierarchy carries version
numbers. The stored names (`CustomerRegistered`, `CustomerRegisteredV2`, `CustomerRegisteredV3`) are fixed by
`@EventName` on each class, and nothing in your code depends on them except those annotations.

## Query by current types

A filter names current types. A query for the current type returns its legacy events too, already upcast:

```java
List<Event<CustomerEvent>> registrations =
    stream.query(EventFilter.forTypes(CustomerEvent.CustomerRegistered.class));
```

That returns every registration, whichever version it was stored as. The same holds for a consistency boundary: an
`AppendCriteria` over `CustomerRegistered` also counts matching events stored under a legacy name, such as events an
import or another process wrote after your reference.

A filter naming a legacy type is refused with `IllegalArgumentException`, whether in a query or in `AppendCriteria`:

```text
a query or a consistency boundary on this stream names the current event types, and it returns and counts the legacy
events that upcast into them; it cannot name a legacy type: 'CustomerRegisteredV2' (a legacy type, read as 'CustomerRegisteredV3')
```

It is refused because it could not be answered: the store would fetch the legacy rows, upcast them into the current
type, and then drop each one for not matching the legacy filter.

Each event you read carries both names. `event.type()` is the type it was read as, `event.storedType()` the type it
was stored as, which is how you tell an upcast event apart.

## What is checked, and when

| When | What | Failure |
|---|---|---|
| `getEventStream(...)` | every class `targetTypes()` names is registered on the stream, as a current or a further legacy type | `IllegalArgumentException` naming the upcaster and the target |
| `getEventStream(...)` | every chain ends in a current type; no cycles | `IllegalArgumentException` |
| `getEventStream(...)` | a `@LegacyEvent` is not registered as current, a current class not as legacy | `IllegalArgumentException` |
| `getEventStream(...)` | the upcaster can be instantiated; `targetTypes()` can be derived or is overridden | `IllegalArgumentException` naming the upcaster |
| `getEventStream(...)` | `@EventName` values are valid and no stored name is used twice on the stream | `IllegalArgumentException` |
| query or append | the filter names no legacy type | `IllegalArgumentException` |
| reading an event | the upcaster produced only what it declared | `EventDeserializationException` naming the upcaster, the class produced and the declared set |

The usual target mistake is a class from a hierarchy you forgot to pass to `getEventStream`. The message lists the
names the stream does know:

```text
Upcaster ...V1ToV2 declared by @LegacyEvent on ...CustomerRegisteredV1 names ...CustomerRegisteredV2 in targetTypes(),
which is not registered on this stream (known mappings: [...]). Register the root class covering it, as a current event
type or as a further legacy type to upcast on from.
```

Most mistakes therefore surface when the stream is opened, at startup, before any event is read.

## Test the change against old events

Before you deploy, prove that old events still read. You need events stored under the old names, written by classes
that no longer exist in your code. `@EventName` gives you those in a test: a test-only hierarchy whose records carry
the stored names and the old fields.

```java
// test code: the shapes history was written with
sealed interface HistoryShape {
    @EventName("CustomerRegistered")
    record V1 ( String name ) implements HistoryShape { }
    @EventName("CustomerRegisteredV2")
    record V2 ( String firstName, String lastName, String email ) implements HistoryShape { }
}

@Test
void oldRegistrationsReadAsTheCurrentEvent ( ) {
    EventStore store = InMemoryEventStorage.newBuilder().buildStore();
    EventStreamId id = EventStreamId.forContext("customers");

    // write history as the old code did
    EventStream<HistoryShape> old = store.getEventStream(id, HistoryShape.class);
    old.append(Event.of(new HistoryShape.V1("Ada Lovelace"), Tags.of("customer", "1")));
    old.append(Event.of(new HistoryShape.V2("Alan", "Turing", "alan@example.com"), Tags.of("customer", "2")));

    // read it as the new code does
    EventStream<CustomerEvent> stream = store.getEventStream(id, CustomerEvent.class, CustomerLegacyEvent.class);
    List<Event<CustomerEvent>> events = stream.query(EventFilter.forTypes(CustomerEvent.CustomerRegistered.class));

    assertEquals(2, events.size());
    assertEquals(new CustomerEvent.CustomerRegistered("Ada", "Lovelace", null, "en"), events.get(0).data());
    assertEquals("CustomerRegistered", events.get(0).storedType().name());
}
```

Opening the stream in the test also runs every check in the table above. For a test over real history, copy a sample
of production events into a test store with [the importer](/eventstore/how-to/import-and-migrate-events/), which
copies them as stored, without upcasting.

## Rewrite the stored names instead

Upcasting leaves history as it was written. If you would rather change what is stored, two routes exist.

**On PostgreSQL, update the type column.** No foreign key, check constraint or unique index is keyed on it:

```sql
UPDATE <prefix>events SET event_type = 'CustomerSignedUp' WHERE event_type = 'CustomerRegistered';
```

Scope it with `AND stream_context = '...'` when the rename applies to one context. On a large table, budget for
rewriting the rows and their index entries. The change has to reach every environment, every replica and every backup
you might restore, and any other reader of the table.

**During a copy, with the importer.** `EventStoreImporter.transform(...)` can rewrite each event's type (and payload)
on its way into a new store; see [Import and migrate events](/eventstore/how-to/import-and-migrate-events/). This
leaves the source untouched.

Either way, history no longer reads exactly as it was written, and an older version of your application can no longer
read the store. That is the trade against keeping a legacy class.
