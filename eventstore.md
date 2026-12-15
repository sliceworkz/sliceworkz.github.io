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

// the facts this decision depends on: the course's capacity
// and enrollments, and the student's other enrollments
EventFilter course = EventFilter
    .forTypes(CourseDefined.class, StudentEnrolled.class)
    .tagged("course", "c42");
EventFilter student = EventFilter.forTypes(
    StudentEnrolled.class).tagged("student", "s7");
EventFilter facts = course.or(student);

EventReference head = stream.head().orElse(null);
EventQuery read = EventQuery.of(facts).notAfter(head);
// ... decide on stream.query(read)

// fails only if a matching fact arrived meanwhile
stream.append(AppendCriteria.of(read, head),
    Event.of(new StudentEnrolled("c42", "s7"),
             Tags.of("course", "c42", "student", "s7")));
```
