---
layout: library
library: eventstore
title: Eventstore
description: An event store for Java on PostgreSQL that implements the Dynamic Consistency Boundary specification.
permalink: /eventstore/
---
```java
EventStream<CourseEvent> stream = store.getEventStream(
    EventStreamId.forContext("courses"), CourseEvent.class);

// one decision on facts about the course and about the student
EventFilter facts = EventFilter.forTags("course", "c42")
    .or(EventFilter.forTags("student", "s7"));
EventReference head = stream.head().orElse(null);
EventQuery read = EventQuery.of(facts).notAfter(head);

// decide, then append: fails if a matching fact arrived meanwhile
stream.append(AppendCriteria.of(read, head),
    Event.of(new StudentEnrolled("c42", "s7"),
             Tags.of("course", "c42", "student", "s7")));
```
