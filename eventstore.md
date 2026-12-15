---
layout: library
library: eventstore
title: Eventstore
description: An event store for Java on PostgreSQL that implements the Dynamic Consistency Boundary specification.
permalink: /eventstore/
---
```java
EventStream<CustomerEvent> stream = store.getEventStream(
    EventStreamId.forContext("customer"), CustomerEvent.class);

// pin the boundary, then read the facts within it
EventReference head = stream.head().orElse(null);
EventQuery read = EventQuery.of(
    EventFilter.forTags("customer", "123")).notAfter(head);
var facts = stream.query(read);

// fails if a matching fact arrived meanwhile
stream.append(AppendCriteria.of(read, head),
    Event.of(new CustomerNameChanged("Jane"),
             Tags.of("customer", "123")));
```
