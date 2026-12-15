---
title: "Test a slice, then run on PostgreSQL"
description: "Test the welcome-bonus command and the customer-accounts read model with the published given/when/then bases, move the banking context onto PostgreSQL, and run the same tests against every storage."
library: eventmodeling
kind: tutorial
order: 3
related:
  - /eventmodeling/tutorials/add-a-read-model-and-an-automation/
  - /eventmodeling/how-to/test-slices/
  - /eventstore/how-to/configure-postgresql-storage/
---

This tutorial continues from [Add a read model and an automation](/eventmodeling/tutorials/add-a-read-model-and-an-automation/).
You take two of the slices you built there and test them: the `GrantWelcomeBonusCommand` with the
published `CommandTest` base, and the `CustomerAccountsReadModel` with `LiveModelTest`. Then you move the
bounded context from the in-memory store onto PostgreSQL, see that its history survives a restart, and
run the same tests against both storages.

It uses version **0.13.0**, built on Eventstore 0.16.0. You need what the earlier tutorials needed, plus
**Docker** for the database.

## Step 1: Test the command

The first tutorial already added `sliceworkz-eventmodeling-testing` in test scope; it brings JUnit 5 and
the test bases. A command test seeds a history, executes the command against a fresh bounded context and
checks what it appended.

Create `src/test/java/com/example/banking/features/welcomebonus/GrantWelcomeBonusCommandTest.java`:

```java
package com.example.banking.features.welcomebonus;

import java.math.BigDecimal;
import java.time.LocalDate;

import org.junit.jupiter.api.Test;
import org.sliceworkz.eventmodeling.testing.CommandTest;
import org.sliceworkz.eventstore.events.Tags;
import com.example.banking.BankingDomain.AccountId;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.BankingDomain.BankingDomainEvent.AccountOpened;
import com.example.banking.BankingDomain.BankingDomainEvent.WelcomeBonusGranted;
import com.example.banking.BankingDomain.BankingInboundEvent;
import com.example.banking.BankingDomain.BankingOutboundEvent;
import com.example.banking.BankingDomain.CustomerId;

import static com.example.banking.BankingDomain.ACCOUNT;
import static com.example.banking.BankingDomain.CUSTOMER;

class GrantWelcomeBonusCommandTest extends CommandTest<BankingDomainEvent, BankingInboundEvent, BankingOutboundEvent> {

    @Override public Class<BankingDomainEvent> domainEventType ( )     { return BankingDomainEvent.class; }
    @Override public Class<BankingInboundEvent> inboundEventType ( )   { return BankingInboundEvent.class; }
    @Override public Class<BankingOutboundEvent> outboundEventType ( ) { return BankingOutboundEvent.class; }

    AccountId account = ACCOUNT.id("acc-1");
    CustomerId customer = CUSTOMER.id("cust-1");

    AccountOpened opened = new AccountOpened(account, customer, LocalDate.of(2026, 1, 5));
    Tags openedTags = Tags.of(ACCOUNT.tag(account), CUSTOMER.tag(customer));

    @Test
    void grantsTheBonusToANewAccount ( ) {
        given()
            .event(opened, openedTags)
        .when(new GrantWelcomeBonusCommand(account))
        .then()
            .event(new WelcomeBonusGranted(account, new BigDecimal("25.00")), Tags.of(ACCOUNT.tag(account)));
    }

    @Test
    void grantsTheBonusOnlyOnce ( ) {
        given()
            .event(opened, openedTags)
            .event(new WelcomeBonusGranted(account, new BigDecimal("25.00")), Tags.of(ACCOUNT.tag(account)))
        .when(new GrantWelcomeBonusCommand(account))
        .then()
            .noEvents();
    }

    @Test
    void refusesAnAccountThatDoesNotExist ( ) {
        given()
        .when(new GrantWelcomeBonusCommand(account))
        .then()
            .businessError("Account acc-1 does not exist");
    }
}
```

Run it:

```bash
mvn test -Dtest=GrantWelcomeBonusCommandTest
```

```text
[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 0
```

**Key concepts:**
- The base asks for the three event roots of the context. Every test method gets a new, empty store and a
  bounded context built over it, and both are released afterwards.
- `given()` seeds the history, `when(...)` executes the command, `then()` checks the outcome. The three
  tests cover the three answers the command can give: an event, nothing, and a rejection.
- **Seed with the tags production writes.** The decision model finds `AccountOpened` by the account's
  tag. An event seeded without it is invisible to the command, and the first test would fail with
  "does not exist".
- `.event(expected, tags)` checks that exactly one event was appended, equal to the expected one, and that
  it carries at least those tags. The framework adds tracing tags of its own, which the check allows.
- `.noEvents()` is the idempotency test: the item an automation hands over twice changes nothing the
  second time.
- `.businessError(message)` checks the type as well as the message. A bug that throws an
  `IllegalStateException` with the same text does not pass, which keeps a rejection apart from a failure.

To see a test fail for the right reason, change `WELCOME_BONUS` to `30.00` and run it again: the first
test reports the two events side by side as JSON. Change it back.

## Step 2: Test the read model

A live read model is tested the same way, with a read instead of a command. `when(...)` takes the
arguments the read passes to the read model's constructor.

Create `src/test/java/com/example/banking/features/customeraccounts/CustomerAccountsReadModelTest.java`:

```java
package com.example.banking.features.customeraccounts;

import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.sliceworkz.eventmodeling.readmodels.ReadModel;
import org.sliceworkz.eventmodeling.testing.LiveModelTest;
import org.sliceworkz.eventstore.events.Tags;
import com.example.banking.BankingDomain.AccountId;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.BankingDomain.BankingDomainEvent.AccountOpened;
import com.example.banking.BankingDomain.BankingInboundEvent;
import com.example.banking.BankingDomain.BankingOutboundEvent;
import com.example.banking.BankingDomain.CustomerId;

import static com.example.banking.BankingDomain.ACCOUNT;
import static com.example.banking.BankingDomain.CUSTOMER;
import static org.junit.jupiter.api.Assertions.assertEquals;

class CustomerAccountsReadModelTest extends LiveModelTest<BankingDomainEvent, BankingInboundEvent, BankingOutboundEvent> {

    @Override public Class<BankingDomainEvent> domainEventType ( )     { return BankingDomainEvent.class; }
    @Override public Class<BankingInboundEvent> inboundEventType ( )   { return BankingInboundEvent.class; }
    @Override public Class<BankingOutboundEvent> outboundEventType ( ) { return BankingOutboundEvent.class; }

    @Override
    public Class<? extends ReadModel<BankingDomainEvent>> getLiveModelClass ( ) {
        return CustomerAccountsReadModel.class;
    }

    CustomerId alice = CUSTOMER.id("alice");
    CustomerId bob = CUSTOMER.id("bob");
    AccountId acc1 = ACCOUNT.id("acc-1");
    AccountId acc2 = ACCOUNT.id("acc-2");
    AccountId acc3 = ACCOUNT.id("acc-3");

    @Test
    void listsTheAccountsOfOneCustomerInOpeningOrder ( ) {
        given()
            .event(new AccountOpened(acc1, alice, LocalDate.of(2026, 1, 5)), Tags.of(ACCOUNT.tag(acc1), CUSTOMER.tag(alice)))
            .event(new AccountOpened(acc2, bob, LocalDate.of(2026, 1, 6)), Tags.of(ACCOUNT.tag(acc2), CUSTOMER.tag(bob)))
            .event(new AccountOpened(acc3, alice, LocalDate.of(2026, 1, 7)), Tags.of(ACCOUNT.tag(acc3), CUSTOMER.tag(alice)))
        .when(alice)
        .then()
            .liveModel(model -> ((CustomerAccountsReadModel) model).accounts())
            .satisfies(accounts -> assertEquals(List.of(acc1, acc3), accounts));
    }

    @Test
    void aCustomerWithoutAccountsHasNone ( ) {
        given()
        .when(alice)
        .then()
            .liveModel(model -> ((CustomerAccountsReadModel) model).accounts())
            .satisfies(accounts -> assertEquals(List.of(), accounts));
    }
}
```

```bash
mvn test -Dtest=CustomerAccountsReadModelTest
```

**Key concepts:**
- `getLiveModelClass()` names the read model; the base registers it `.live()` on the context under test.
- `when(alice)` reads it the way `read(CustomerAccountsReadModel.class, alice)` does in the application.
- `liveModel(...)` maps the read model to the part you assert on, and `satisfies(...)` runs your
  assertion on it. Bob's account is in the store and not in the answer: the tag in the filter is what
  the first test proves.

## Step 3: Start a PostgreSQL database

Start PostgreSQL 18 in a container:

```bash
docker run --name banking-postgres \
  -e POSTGRES_USER=banking -e POSTGRES_PASSWORD=banking -e POSTGRES_DB=banking \
  -p 5432:5432 -d postgres:18
```

The store creates its own tables on its first start. It needs the `btree_gin` extension for that, which
the `banking` user of this container may create because the image makes it a superuser. A database you
do not own needs a DBA to install it once; see
[Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/#the-btree_gin-extension).

## Step 4: Move the bounded context onto PostgreSQL

Add the PostgreSQL storage and the JDBC driver to the `pom.xml`. The BOM manages the Sliceworkz modules,
not the driver, so the driver gets a version:

```xml
<dependency>
    <groupId>org.sliceworkz</groupId>
    <artifactId>sliceworkz-eventstore-infra-postgres</artifactId>
</dependency>

<dependency>
    <groupId>org.postgresql</groupId>
    <artifactId>postgresql</artifactId>
    <version>42.7.15</version>
</dependency>
```

PostgreSQL 18 generates event ids on the server. On 16 or 17 the ids are made in Java, which needs one
more dependency, `com.github.f4b6a3:uuid-creator`; the store names it at startup when it is missing.

Create `db.properties` in the project directory, next to the `pom.xml`. The storage reads it from the
working directory of the process:

```properties
db.pooled.url=jdbc:postgresql://localhost:5432/banking
db.pooled.username=banking
db.pooled.password=banking
db.pooled.maximumPoolSize=10

db.nonpooled.url=jdbc:postgresql://localhost:5432/banking
db.nonpooled.username=banking
db.nonpooled.password=banking
db.nonpooled.maximumPoolSize=2
```

There are two sections because the store needs two kinds of connection: a pool for reads and appends,
and a few long-lived connections that `LISTEN` for notifications of new events. In production those may
point at different addresses, since a transaction pooler in front of the database breaks `LISTEN`.

Now change the first lines of `main` in `BankingApplication.java`. The storage is the only thing that
changes, and one line is added to show what was already on record when the application started:

```java
import org.sliceworkz.eventstore.infra.postgres.PostgresEventStorage;
import com.example.banking.features.accountoverview.AccountOverviewReadModel;

// ...

        // 1. the event storage: PostgreSQL, configured from ./db.properties
        EventStorage eventStorage = PostgresEventStorage.newBuilder().build();

        Banking banking = BoundedContext.newBuilder(Banking.class)
            .name("banking")
            .eventStorage(eventStorage)
            .instance(InstanceFactory.determine("banking-app"))
            .features()
                .rootPackage(BankingApplication.class.getPackage())
                .done()
            .build();

        banking.start();

        BankingApi app = banking;
        System.out.println("Accounts on record at start: " + app.read(AccountOverviewReadModel.class).state().size());

        // ... the rest of main stays as it was
```

Run the application twice:

```bash
mvn clean compile exec:java -Dexec.mainClass="com.example.banking.BankingApplication"
mvn exec:java -Dexec.mainClass="com.example.banking.BankingApplication"
```

The first run starts from an empty database:

```text
Accounts on record at start: 0
Accounts of the customer: [3f0c8a8e-..., 91d2b7a4-...]
Current account balance: 125.00
Savings account balance: 25.00
GrantWelcomeBonusAutomation running=true leader=true itemsFailed=0
```

The second run finds the first run's two accounts:

```text
Accounts on record at start: 2
Accounts of the customer: [c41e07d2-..., 0b6f93e5-...]
Current account balance: 125.00
Savings account balance: 25.00
GrantWelcomeBonusAutomation running=true leader=true itemsFailed=0
```

**Key concepts:**
- `PostgresEventStorage.newBuilder().build()` finds `db.properties`, connects, creates the schema when it
  is not there yet, and waits until the notification connections listen. Against a database it cannot
  reach it fails at startup with an `EventStorageException`, rather than starting with notifications that
  never arrive.
- Nothing else in the application changed. Commands, read models, the automation and the slices do not
  know which storage they run on.
- The overview is an in-memory read model, so it is rebuilt from the stored events at every start.
  `start()` waits until that is done, which is why the count is right on the first line.
- The first run's accounts got their bonus during the first run. On the second start the to-do list is
  rebuilt too, finds `WelcomeBonusGranted` for both, and holds nothing for them: no bonus is granted
  twice.

The events are ordinary rows. Look at them:

```bash
docker exec -it banking-postgres psql -U banking -c \
  "SELECT event_type, count(*) FROM events WHERE stream_context = 'banking' GROUP BY event_type"
```

```text
     event_type      | count
---------------------+-------
 AccountOpened       |     4
 MoneyDeposited      |     2
 WelcomeBonusGranted |     4
```

The context keeps its domain events in the stream with context `banking` and purpose `domain`. The
stored type name is the record's simple name, which is why the first tutorial calls event names wire
format.

## Step 5: Run the tests against every storage

A plain `@Test` runs against an in-memory store. A test annotated `@ForEachBackend` runs once per
**backend** you register, each reported under its own name. Register the in-memory store and PostgreSQL 18
in `src/test/resources/META-INF/services/org.sliceworkz.eventstore.testing.EventStoreBackend`:

```text
org.sliceworkz.eventstore.testing.backend.InMemoryBackend
org.sliceworkz.eventstore.testing.backend.Postgres18Backend
```

The PostgreSQL backend starts its own database with Testcontainers, so it needs Docker but not the
container you started in Step 3; the driver, Testcontainers and HikariCP come with
`sliceworkz-eventmodeling-testing`, and `sliceworkz-eventstore-infra-postgres` is already a dependency.

Change the annotation on the three command tests:

```java
import org.sliceworkz.eventstore.testing.ForEachBackend;

    @ForEachBackend
    void grantsTheBonusToANewAccount ( ) { ... }

    @ForEachBackend
    void grantsTheBonusOnlyOnce ( ) { ... }

    @ForEachBackend
    void refusesAnAccountThatDoesNotExist ( ) { ... }
```

Run the tests:

```bash
mvn test
```

Each of the three now runs twice, and the report names the backend of every run:

```text
grantsTheBonusToANewAccount [inmem]
grantsTheBonusToANewAccount [postgres:18]
grantsTheBonusOnlyOnce [inmem]
grantsTheBonusOnlyOnce [postgres:18]
...
```

The first PostgreSQL run pulls the image and starts a container, which takes a while. The container is
shared by every test of the run; each test gets an emptied schema rather than a new container.

When you only want the quick run, narrow it to the in-memory store:

```bash
mvn test -Deventstore.testing.backends=inmem
```

**Key concepts:**
- The same test proves the same behaviour against the storage the application runs on. That matters most
  where the storage takes part in the answer: the consistency boundary of a command, tags, idempotency
  keys, ordering. The in-memory store and PostgreSQL implement these the same way, and a
  `@ForEachBackend` test is how you know it for your own slices.
- Keep `@Test` where no storage can change the outcome. It costs no container.
- The read model test can switch to `@ForEachBackend` in the same way.

## Step 6: Clean up

```bash
docker rm -f banking-postgres
```

## What you have now

```text
src/main/java/com/example/banking/...            # unchanged, except the storage in BankingApplication
src/test/java/com/example/banking/features/
├── deposit/DepositCommandTest.java
├── welcomebonus/GrantWelcomeBonusCommandTest.java
└── customeraccounts/CustomerAccountsReadModelTest.java
src/test/resources/META-INF/services/
└── org.sliceworkz.eventstore.testing.EventStoreBackend
db.properties
```

## Next steps

- [Test slices](/eventmodeling/how-to/test-slices/) covers every test base, including the ones for the
  automation (`AutomationTest`) and a policy (`PolicyTest`).
- [Configure PostgreSQL storage](/eventstore/how-to/configure-postgresql-storage/) covers the settings
  that matter in production: roles, schema modes, timeouts.
- [Run in production](/eventmodeling/how-to/run-in-production/) covers several instances of one
  application, leader election and the operator's controls.
