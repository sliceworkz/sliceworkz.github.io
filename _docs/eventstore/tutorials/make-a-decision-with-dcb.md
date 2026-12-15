---
title: "Make a decision with DCB"
description: "Build a small course enrollment that refuses a full course, then make two deciders collide and handle the conflict by deciding again."
library: eventstore
kind: tutorial
order: 2
related:
  - /eventstore/tutorials/your-first-event-store/
  - /eventstore/how-to/append-events/#optimistic-locking
  - /eventstore/concepts/dcb-and-aggregates/
  - /eventstore/tutorials/from-in-memory-to-postgresql/
---

In [Your first event store](/eventstore/tutorials/your-first-event-store/) you appended events and read them back. This
lesson uses them to make a decision: may this student enroll in this course? The answer depends on facts already in
the store (the course's capacity, who is enrolled), and two people asking at the same moment must not both get a yes
for the last seat.

You will build it in four moves: take the stream's head, read the facts up to that head, decide, and append on the
condition that no new fact arrived. Then you will run two deciders against the same course on purpose, watch one of
them fail with an `OptimisticLockingException`, and handle it the way DCB intends: read again and decide again.

Everything runs on the in-memory store, so there is nothing to install beyond Java 21 and Maven.

## Set up the project

Create an empty Maven project with this `pom.xml`. It imports the Eventstore BOM, adds the API and the in-memory
backend, and adds `slf4j-simple` so the library's log lines have somewhere to go.

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
    <modelVersion>4.0.0</modelVersion>
    <groupId>demo</groupId>
    <artifactId>enrollment</artifactId>
    <version>1.0-SNAPSHOT</version>

    <properties>
        <maven.compiler.release>21</maven.compiler.release>
        <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    </properties>

    <dependencyManagement>
        <dependencies>
            <dependency>
                <groupId>org.sliceworkz</groupId>
                <artifactId>sliceworkz-eventstore-bom</artifactId>
                <version>0.16.0</version>
                <type>pom</type>
                <scope>import</scope>
            </dependency>
        </dependencies>
    </dependencyManagement>

    <dependencies>
        <dependency>
            <groupId>org.sliceworkz</groupId>
            <artifactId>sliceworkz-eventstore-api</artifactId>
        </dependency>
        <dependency>
            <groupId>org.sliceworkz</groupId>
            <artifactId>sliceworkz-eventstore-infra-inmem</artifactId>
        </dependency>
        <dependency>
            <groupId>org.slf4j</groupId>
            <artifactId>slf4j-simple</artifactId>
            <version>2.0.17</version>
        </dependency>
    </dependencies>
</project>
```

All the code goes in one package, `demo`, under `src/main/java/demo/`.

## Step 1: the events

Two facts are enough: a course was defined with a capacity, and a student enrolled in a course. Put them in a sealed
interface, as in the first tutorial.

```java
package demo;

public sealed interface CourseEvent {
    record CourseDefined(String courseId, int capacity) implements CourseEvent { }
    record StudentEnrolled(String courseId, String studentId) implements CourseEvent { }
}
```

Every event will be tagged with the course it is about (`course:java-101`), and an enrollment also with the student
(`student:alice`). The tags are what lets a decision select the facts about one course out of a stream that holds
every course.

## Step 2: the decision

A decision reads facts and draws a conclusion. Keep the two together in a record, so the conclusion can be appended
later on exactly the terms it was drawn on. Create `Enrollment.java`:

```java
package demo;

import java.util.List;

import org.sliceworkz.eventstore.events.Event;
import org.sliceworkz.eventstore.events.EventReference;
import org.sliceworkz.eventstore.events.Tags;
import org.sliceworkz.eventstore.query.EventFilter;
import org.sliceworkz.eventstore.query.EventQuery;
import org.sliceworkz.eventstore.stream.AppendCriteria;
import org.sliceworkz.eventstore.stream.EventStream;

import demo.CourseEvent.CourseDefined;
import demo.CourseEvent.StudentEnrolled;

/** One decision: what was read, up to which head, and what was concluded. */
public record Enrollment ( String courseId, String studentId, EventReference head, EventQuery read, String refusal ) {

    public static Enrollment decide ( EventStream<CourseEvent> stream, String courseId, String studentId ) {
        // 1. pin the boundary: the newest event in the stream, before reading anything
        EventReference head = stream.head().orElse(null);

        // 2. read the facts the decision depends on, up to that head
        EventQuery read = EventQuery.of(
                EventFilter.forTypes(CourseDefined.class, StudentEnrolled.class).tagged("course", courseId))
            .notAfter(head);
        List<Event<CourseEvent>> facts = stream.query(read);

        // 3. decide
        int capacity = 0;
        int enrolled = 0;
        boolean alreadyEnrolled = false;
        for ( Event<CourseEvent> event : facts ) {
            switch ( event.data() ) {
                case CourseDefined defined -> capacity = defined.capacity();
                case StudentEnrolled enrolment -> {
                    enrolled++;
                    alreadyEnrolled |= enrolment.studentId().equals(studentId);
                }
            }
        }
        String refusal = null;
        if ( capacity == 0 ) {
            refusal = "no course " + courseId;
        } else if ( alreadyEnrolled ) {
            refusal = studentId + " is already enrolled";
        } else if ( enrolled >= capacity ) {
            refusal = courseId + " is full (" + enrolled + "/" + capacity + ")";
        }
        return new Enrollment(courseId, studentId, head, read, refusal);
    }

    public boolean accepted ( ) {
        return refusal == null;
    }

    // 4. append, on the condition that nothing the read matches was appended after the head
    public EventReference append ( EventStream<CourseEvent> stream ) {
        return stream.append(
                AppendCriteria.of(read, head),
                Event.of(new StudentEnrolled(courseId, studentId), Tags.of("course", courseId, "student", studentId)))
            .getLast().reference();
    }
}
```

The four numbered comments are the whole DCB pattern:

1. **Take the head first.** `stream.head()` is the reference of the newest event in the stream. It is read without
   deserializing anything, so it is cheap. On an empty stream it is absent, and `orElse(null)` turns that into "no
   events yet", which is a valid boundary too.
2. **Read up to the head.** The filter names the facts this decision depends on: the two event types, about this
   course. `notAfter(head)` bounds the read at the moment you took the head, so an event appended a microsecond later
   is not half-included.
3. **Decide** on what came back. This is ordinary Java: no framework, no aggregate object.
4. **Append with `AppendCriteria.of(read, head)`.** The criteria carry the read's filter and the head. The store
   appends only if no event matching that filter was stored after the head. If one was, the append is refused with
   an `OptimisticLockingException` and nothing is stored.

`AppendCriteria.of(read, head)` takes the filter out of the query and ignores the query's `notAfter` bound. You can
hand it the very query you read with.

## Step 3: define a course, only once

Defining a course is a decision too, with one rule: a course id is used once. Nothing needs to be read for that. You
only need to say "I decided on the assumption that no `CourseDefined` for this course exists", which is a filter with
no reference:

```java
static void defineCourse ( EventStream<CourseEvent> stream, String courseId, int capacity ) {
    try {
        stream.append(
            AppendCriteria.of(EventFilter.forTypes(CourseDefined.class).tagged("course", courseId), null),
            Event.of(new CourseDefined(courseId, capacity), Tags.of("course", courseId)));
    } catch ( OptimisticLockingException e ) {
        System.out.println("course " + courseId + " already exists");
    }
}
```

A `null` reference under a real filter means "the boundary was empty when I decided". Any matching event, however
old, makes the append fail. This is the usual way to enforce uniqueness with DCB.

## Step 4: enroll, one decider at a time

The `enroll` method decides, gives up on a refusal, and otherwise appends. If the append conflicts, it starts over:
take the head again, read again, decide again. It never retries the old decision, because the conflict means the
facts it was based on are out of date.

```java
static void enroll ( EventStream<CourseEvent> stream, String courseId, String studentId ) {
    for ( int attempt = 1; attempt <= 3; attempt++ ) {
        Enrollment decision = Enrollment.decide(stream, courseId, studentId);
        if ( !decision.accepted() ) {
            System.out.println("refused " + studentId + ": " + decision.refusal());
            return;
        }
        try {
            decision.append(stream);
            System.out.println("enrolled " + studentId + " in " + courseId);
            return;
        } catch ( OptimisticLockingException e ) {
            System.out.println("conflict on attempt " + attempt + ", deciding again");
        }
    }
    throw new IllegalStateException("gave up enrolling " + studentId + " after 3 conflicts");
}
```

The loop is bounded. Under normal contention a second attempt succeeds; a decision that keeps conflicting means
something else is wrong, and failing loudly is better than spinning.

## Step 5: make two deciders collide

In a real application two requests arrive on two threads. To see the conflict on demand, run the two halves of a
decision by hand in one thread: let Bob and Carol both decide, then let Bob append first.

```java
Enrollment bob = Enrollment.decide(stream, "sql-101", "bob");
Enrollment carol = Enrollment.decide(stream, "sql-101", "carol");
System.out.println("bob may enroll: " + bob.accepted() + ", carol may enroll: " + carol.accepted());
if ( bob.accepted() && carol.accepted() ) {
    bob.append(stream);
    System.out.println("bob appended");
    try {
        carol.append(stream);
    } catch ( OptimisticLockingException e ) {
        System.out.println("carol conflicted: a matching event was appended after position "
                + e.getExpectedLastEventReference().map(r -> r.position()).orElse(0L));
        enroll(stream, "sql-101", "carol");
    }
}
```

Both saw one free seat and both concluded yes. Bob's append stores a `StudentEnrolled` for `sql-101`. That event
matches Carol's filter and sits after Carol's head, so her append fails. Handing her request to `enroll` makes her
decide again, this time with Bob's enrollment among the facts.

`getExpectedLastEventReference()` returns the reference the failed append presented: Carol's head.

## Step 6: put it together and run it

Create `Main.java` with the two methods from steps 3 and 4 and a `main` that runs every case, including one more: an
event that has nothing to do with the decision arrives between the read and the append.

```java
package demo;

import org.sliceworkz.eventstore.EventStore;
import org.sliceworkz.eventstore.events.Event;
import org.sliceworkz.eventstore.events.Tags;
import org.sliceworkz.eventstore.infra.inmem.InMemoryEventStorage;
import org.sliceworkz.eventstore.query.EventFilter;
import org.sliceworkz.eventstore.stream.AppendCriteria;
import org.sliceworkz.eventstore.stream.EventStream;
import org.sliceworkz.eventstore.stream.EventStreamId;
import org.sliceworkz.eventstore.stream.OptimisticLockingException;

import demo.CourseEvent.CourseDefined;

public class Main {

    public static void main ( String[] args ) {
        try ( EventStore store = InMemoryEventStorage.newBuilder().buildStore() ) {
            EventStream<CourseEvent> stream = store.getEventStream(EventStreamId.forContext("learning"), CourseEvent.class);

            defineCourse(stream, "java-101", 2);
            defineCourse(stream, "sql-101", 2);
            defineCourse(stream, "go-101", 10);
            defineCourse(stream, "java-101", 5);

            System.out.println("-- one decider at a time");
            enroll(stream, "java-101", "alice");
            enroll(stream, "java-101", "bob");
            enroll(stream, "java-101", "carol");
            enroll(stream, "java-101", "alice");

            System.out.println("-- two deciders at once");
            enroll(stream, "sql-101", "alice");
            Enrollment bob = Enrollment.decide(stream, "sql-101", "bob");
            Enrollment carol = Enrollment.decide(stream, "sql-101", "carol");
            System.out.println("bob may enroll: " + bob.accepted() + ", carol may enroll: " + carol.accepted());
            if ( bob.accepted() && carol.accepted() ) {
                bob.append(stream);
                System.out.println("bob appended");
                try {
                    carol.append(stream);
                } catch ( OptimisticLockingException e ) {
                    System.out.println("carol conflicted: a matching event was appended after position "
                            + e.getExpectedLastEventReference().map(r -> r.position()).orElse(0L));
                    enroll(stream, "sql-101", "carol");
                }
            }

            System.out.println("-- an unrelated append in between");
            Enrollment dave = Enrollment.decide(stream, "go-101", "dave");
            defineCourse(stream, "rust-101", 10);
            if ( dave.accepted() ) {
                dave.append(stream);
                System.out.println("dave appended, the new course did not get in the way");
            } else {
                System.out.println("refused dave: " + dave.refusal());
            }
        }
    }

    static void defineCourse ( EventStream<CourseEvent> stream, String courseId, int capacity ) {
        // as in step 3
    }

    static void enroll ( EventStream<CourseEvent> stream, String courseId, String studentId ) {
        // as in step 4
    }
}
```

Run it:

```bash
mvn compile exec:java -Dexec.mainClass=demo.Main
```

Among Maven's own output you should see:

```text
course java-101 already exists
-- one decider at a time
enrolled alice in java-101
enrolled bob in java-101
refused carol: java-101 is full (2/2)
refused alice: alice is already enrolled
-- two deciders at once
enrolled alice in sql-101
bob may enroll: true, carol may enroll: true
bob appended
carol conflicted: a matching event was appended after position 6
refused carol: sql-101 is full (2/2)
-- an unrelated append in between
dave appended, the new course did not get in the way
```

Read it line by line against the code:

- The second `java-101` definition fails on its empty boundary: the course exists.
- Carol is refused from `java-101` by the decision itself. No conflict is involved: the facts said the course was full.
- In `sql-101` both Bob and Carol decided yes. Bob's append went through; Carol's conflicted. Positions 1 to 3 are the
  course definitions and 4 to 6 the first three enrollments, so position 6 (Alice in `sql-101`) was Carol's head.
  Deciding again, Carol sees Bob and is refused.
- Dave decided on `go-101`, then `rust-101` was defined before he appended. That event came after his head, but it
  matches neither his event types nor his tag, so his append went through. A consistency boundary covers the facts a
  decision read, not the whole stream.

## What you built

- A **decision** that takes the head, reads the relevant facts with `EventQuery.of(filter).notAfter(head)`, and
  decides on them.
- A **conditional append** with `AppendCriteria.of(read, head)`, which is refused only when a new fact matching the
  decision's own filter has arrived.
- A **uniqueness rule** with `AppendCriteria.of(filter, null)`: no matching event may exist at all.
- **Conflict handling** that reads again and decides again, with a bounded number of attempts.

Why take the head instead of the reference of the last event the read returned? Both give a correct check. The head
gives every read in one decision the same boundary when a decision reads more than once, and on PostgreSQL it makes
the check itself cheaper, because the database checks only the events after the reference you present. The details
are in [Optimistic locking](/eventstore/how-to/append-events/#why-the-head-and-not-the-last-relevant-event) and
[Ordering and visibility on PostgreSQL](/eventstore/concepts/ordering-and-visibility-on-postgresql/).

## Next steps

- Take this same code to a real database in [From in-memory to PostgreSQL](/eventstore/tutorials/from-in-memory-to-postgresql/).
- Compare this style with aggregates in [DCB and aggregates](/eventstore/concepts/dcb-and-aggregates/).
- Read everything `AppendCriteria` can express, including item bounds and idempotency keys, in
  [Append events](/eventstore/how-to/append-events/).
- Learn which exceptions are worth retrying in [Handle errors](/eventstore/how-to/handle-errors/).
