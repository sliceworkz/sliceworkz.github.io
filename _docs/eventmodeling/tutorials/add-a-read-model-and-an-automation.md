---
title: "Add a read model and an automation"
description: "Extend the banking context with a state view that lists a customer's accounts and an automation that grants every new account a welcome bonus, then run it and watch the automation work."
library: eventmodeling
kind: tutorial
order: 2
related:
  - /eventmodeling/tutorials/your-first-bounded-context/
  - /eventmodeling/how-to/build-a-read-model/
  - /eventmodeling/how-to/automate-with-todo-lists-and-policies/
---

This tutorial continues where [Your first bounded context](/eventmodeling/tutorials/your-first-bounded-context/)
stopped. You keep the banking context you built there (`BankingDomain`, `Banking`, `BankingApi`, the
`openaccount`, `deposit`, `accountdetails` and `accountoverview` slices) and add two slices to it:

- a **state view**: a read model that lists the accounts of one customer, projected live when it is read;
- an **automation**: every account that is opened gets a welcome bonus of 25.00, granted by the system
  itself, in the background.

At the end you run the application and see both at work. The tutorial uses version **0.13.0**, built on
Eventstore 0.16.0. Nothing new is needed in the `pom.xml`.

## What you will build

The event model gains two slices. Reading it left to right:

```text
AccountOpened ──► CustomerAccountsReadModel                     (state view)

AccountOpened ──► AccountsAwaitingWelcomeBonusTodoList
                    ──► GrantWelcomeBonusAutomation
                          ──► GrantWelcomeBonusCommand ──► WelcomeBonusGranted
                                                              │
                  (the bonus takes the account off the list) ◄┘   (automation)
```

The automation does not react to `AccountOpened` directly. It works through a **to-do list**: a read
model of the work still outstanding. An opened account puts an item on it, a granted bonus takes it off.
That is the shape Event Modeling draws for "the system does something by itself".

## Step 1: A state view, the accounts of a customer

A customer can hold several accounts, and a screen wants to list them. The events say everything
needed: each `AccountOpened` carries the customer and is tagged with the `CUSTOMER` entity (the
`OpenAccountCommand` of the first tutorial tags it with both `ACCOUNT` and `CUSTOMER`).

Create `features/customeraccounts/CustomerAccountsReadModel.java`:

```java
package com.example.banking.features.customeraccounts;

import java.util.ArrayList;
import java.util.List;

import org.sliceworkz.eventmodeling.readmodels.ReadModel;
import org.sliceworkz.eventstore.events.Event;
import org.sliceworkz.eventstore.query.EventFilter;
import com.example.banking.BankingDomain.AccountId;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.BankingDomain.BankingDomainEvent.AccountOpened;
import com.example.banking.BankingDomain.CustomerId;

import static com.example.banking.BankingDomain.CUSTOMER;

public class CustomerAccountsReadModel implements ReadModel<BankingDomainEvent> {

    private final CustomerId customerId;
    private final List<AccountId> accounts = new ArrayList<>();

    public CustomerAccountsReadModel ( CustomerId customerId ) {
        this.customerId = customerId;
    }

    @Override
    public EventFilter eventFilter ( ) {
        // the openings of this one customer's accounts, nothing else
        return EventFilter.forTypes(AccountOpened.class).tagged(CUSTOMER.tag(customerId));
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        switch ( event.data() ) {
            case AccountOpened opened -> accounts.add(opened.accountId());
            default -> { }
        }
    }

    public List<AccountId> accounts ( ) {
        return List.copyOf(accounts);
    }
}
```

Register it from `features/customeraccounts/CustomerAccountsFeatureSlice.java`:

```java
package com.example.banking.features.customeraccounts;

import org.sliceworkz.eventmodeling.boundedcontext.BoundedContextBuilder;
import org.sliceworkz.eventmodeling.slices.FeatureSlice;
import org.sliceworkz.eventmodeling.slices.Slice;
import com.example.banking.Banking;

@FeatureSlice(chapter = "Account management")
public class CustomerAccountsFeatureSlice implements Slice<Banking> {

    @Override
    public void configureQuery ( BoundedContextBuilder<Banking> builder ) {
        builder.readmodel(CustomerAccountsReadModel.class).live();
    }
}
```

**Key concepts:**
- The read model is **live**: it is registered by class, and every read constructs a fresh instance with
  the read's arguments, replays the matching events through it and hands it back. It is always current,
  and it needs no thread, no bookmark and no rebuild.
- A live read model is right when its replay is bounded by design. Here the bound fits in one sentence:
  the opening events of one customer's accounts. The filter's type and tag are what keep it there.
- Because a live instance is built, filled and returned on the reader's own thread, it may keep plain
  mutable fields. A read model projected in the background may not; that is why the overview of the first
  tutorial extends `PublishingReadModel`.
- The slice registers from `configureQuery`, so the framework derives it as a state view: read models and
  nothing else.

## Step 2: A new domain event

Granting the bonus is a fact of its own. Add it to `BankingDomainEvent` in `BankingDomain.java`:

```java
sealed interface BankingDomainEvent {
    record AccountOpened ( AccountId accountId, CustomerId customerId, LocalDate date ) implements BankingDomainEvent { }
    record MoneyDeposited ( AccountId accountId, BigDecimal amount ) implements BankingDomainEvent { }
    record WelcomeBonusGranted ( AccountId accountId, BigDecimal amount ) implements BankingDomainEvent { }
}
```

Compile now (`mvn compile`) and the build fails in `AccountDetailsReadModel`:

```text
the switch statement does not cover all possible input values
```

Its `when` switches over the sealed interface without a `default`, so the compiler lists every place that
has to decide what the new event means. That is the point of a sealed hierarchy. A bonus raises the
balance, so add the case:

```java
@Override
public void when ( Event<BankingDomainEvent> event ) {
    switch ( event.data() ) {
        case AccountOpened opened ->
            details = new AccountDetails(opened.accountId().value(), opened.customerId().value(), opened.date(), BigDecimal.ZERO);
        case MoneyDeposited deposited ->
            details = details.withBalance(details.balance().add(deposited.amount()));
        case WelcomeBonusGranted bonus ->
            details = details.withBalance(details.balance().add(bonus.amount()));
    }
}
```

`AccountDetailsReadModel` filters on the account's tag alone, so it receives the new event without a
change to its filter. The other switches (`AccountExistsDecisionModel`, `AccountOverviewReadModel`) have a
`default` branch and need nothing.

## Step 3: The command that grants the bonus

The automation will not raise events itself: it executes a command, which decides on history like any
other command. The decision is "does the account exist, and has it had its bonus yet".

Create `features/welcomebonus/WelcomeBonusDecisionModel.java`:

```java
package com.example.banking.features.welcomebonus;

import org.sliceworkz.eventmodeling.commands.DecisionModel;
import org.sliceworkz.eventstore.events.Event;
import org.sliceworkz.eventstore.query.EventFilter;
import com.example.banking.BankingDomain.AccountId;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.BankingDomain.BankingDomainEvent.AccountOpened;
import com.example.banking.BankingDomain.BankingDomainEvent.WelcomeBonusGranted;

import static com.example.banking.BankingDomain.ACCOUNT;

public class WelcomeBonusDecisionModel implements DecisionModel<BankingDomainEvent> {

    private final AccountId accountId;
    private boolean accountExists;
    private boolean granted;

    public WelcomeBonusDecisionModel ( AccountId accountId ) {
        this.accountId = accountId;
    }

    @Override
    public EventFilter eventFilter ( ) {
        return EventFilter.forTypes(AccountOpened.class, WelcomeBonusGranted.class).tagged(ACCOUNT.tag(accountId));
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        switch ( event.data() ) {
            case AccountOpened ignored -> accountExists = true;
            case WelcomeBonusGranted ignored -> granted = true;
            default -> { }
        }
    }

    public boolean accountExists ( ) {
        return accountExists;
    }

    public boolean granted ( ) {
        return granted;
    }
}
```

Create `features/welcomebonus/GrantWelcomeBonusCommand.java`:

```java
package com.example.banking.features.welcomebonus;

import java.math.BigDecimal;

import org.sliceworkz.eventmodeling.commands.BusinessException;
import org.sliceworkz.eventmodeling.commands.Command;
import org.sliceworkz.eventmodeling.commands.CommandContext;
import com.example.banking.BankingDomain.AccountId;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.BankingDomain.BankingDomainEvent.WelcomeBonusGranted;

import static com.example.banking.BankingDomain.ACCOUNT;

public class GrantWelcomeBonusCommand implements Command<BankingDomainEvent> {

    public static final BigDecimal WELCOME_BONUS = new BigDecimal("25.00");

    private final AccountId accountId;

    public GrantWelcomeBonusCommand ( AccountId accountId ) {
        if ( accountId == null ) {
            throw new IllegalArgumentException("accountId is required");
        }
        this.accountId = accountId;
    }

    @Override
    public void execute ( CommandContext<BankingDomainEvent, BankingDomainEvent> context ) {
        var bonus = new WelcomeBonusDecisionModel(accountId);
        var result = context.decisionModels(bonus);

        BusinessException.when(!bonus.accountExists(), "Account " + accountId.value() + " does not exist");

        if ( bonus.granted() ) {
            return;     // granted before: there is nothing left to do
        }

        result.raiseEvent(new WelcomeBonusGranted(accountId, WELCOME_BONUS), ACCOUNT.tag(accountId));
    }
}
```

**Key concepts:**
- The same three steps as the deposit: select the decision models, check, raise.
- An account that already has its bonus is not an error: the command returns without raising anything,
  and its execution appends nothing. An automation hands an item over **at least once** (a crash between
  the append and the bookkeeping hands it over again), so the command it runs must be safe to run twice.
  This one is idempotent by its own rule.
- Because the bonus event is part of the decision model, two executions racing for the same account
  cannot both grant it: the second append conflicts with the first.

## Step 4: The to-do list

The to-do list is a read model of outstanding work. An `AccountOpened` puts the account on it, a
`WelcomeBonusGranted` takes it off. Nothing else records what is outstanding, so a restart rebuilds the
list from the events and loses nothing.

Create `features/welcomebonus/AccountsAwaitingWelcomeBonusTodoList.java`:

```java
package com.example.banking.features.welcomebonus;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Stream;

import org.sliceworkz.eventmodeling.automation.TodoListReadModel;
import org.sliceworkz.eventmodeling.readmodels.PublishingReadModel;
import org.sliceworkz.eventstore.events.Event;
import org.sliceworkz.eventstore.events.EventReference;
import org.sliceworkz.eventstore.query.EventFilter;
import org.sliceworkz.eventstore.query.Limit;
import com.example.banking.BankingDomain.AccountId;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.BankingDomain.BankingDomainEvent.AccountOpened;
import com.example.banking.BankingDomain.BankingDomainEvent.WelcomeBonusGranted;

public class AccountsAwaitingWelcomeBonusTodoList
        extends PublishingReadModel<BankingDomainEvent, Map<AccountId, AccountsAwaitingWelcomeBonusTodoList.AccountAwaitingBonus>>
        implements TodoListReadModel<BankingDomainEvent, AccountsAwaitingWelcomeBonusTodoList.AccountAwaitingBonus> {

    public record AccountAwaitingBonus ( AccountId accountId ) { }

    @Override
    public EventFilter eventFilter ( ) {
        return EventFilter.forTypes(AccountOpened.class, WelcomeBonusGranted.class);
    }

    @Override
    protected Map<AccountId, AccountAwaitingBonus> initialState ( ) {
        return Map.of();
    }

    @Override
    protected Map<AccountId, AccountAwaitingBonus> apply ( Map<AccountId, AccountAwaitingBonus> state, Event<BankingDomainEvent> event ) {
        var next = new LinkedHashMap<>(state);      // opening order is the handling order
        switch ( event.data() ) {
            case AccountOpened opened -> next.put(opened.accountId(), new AccountAwaitingBonus(opened.accountId()));
            case WelcomeBonusGranted granted -> next.remove(granted.accountId());
            default -> { }
        }
        return Collections.unmodifiableMap(next);
    }

    @Override
    public Stream<AccountAwaitingBonus> streamItems ( Limit limit ) {
        return state().values().stream().limit(limit.value());
    }

    @Override
    public Optional<EventReference> lastEventReference ( ) {
        return Optional.ofNullable(upTo());
    }
}
```

**Key concepts:**
- `TodoListReadModel<D, T>` is a read model with two more methods: `streamItems(Limit)` hands out at most
  that many items, in the order they should be handled, and `lastEventReference()` says how far the list
  has been projected.
- The to-do list is projected in the background by its own processor while the automation reads it on
  another thread. Extending `PublishingReadModel` makes that safe: `state()` is one immutable value,
  published once per batch, so the automation never sees a half-applied batch.
- The item is removed by an event, never by code. Removing it from the map by hand when the automation
  handles it would bring it back on the next restart, since the list is rebuilt from events.

## Step 5: The automation

Create `features/welcomebonus/GrantWelcomeBonusAutomation.java`:

```java
package com.example.banking.features.welcomebonus;

import java.util.Optional;

import org.sliceworkz.eventmodeling.automation.Automation;
import org.sliceworkz.eventmodeling.automation.AutomationContext;
import org.sliceworkz.eventmodeling.automation.TodoListReadModel;
import org.sliceworkz.eventstore.events.EventReference;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.features.welcomebonus.AccountsAwaitingWelcomeBonusTodoList.AccountAwaitingBonus;

public class GrantWelcomeBonusAutomation implements Automation<AccountAwaitingBonus, BankingDomainEvent> {

    private final AccountsAwaitingWelcomeBonusTodoList todoList;

    public GrantWelcomeBonusAutomation ( AccountsAwaitingWelcomeBonusTodoList todoList ) {
        this.todoList = todoList;
    }

    @Override
    public TodoListReadModel<BankingDomainEvent, AccountAwaitingBonus> getTodoList ( ) {
        return todoList;
    }

    @Override
    public Optional<EventReference> handle ( AccountAwaitingBonus item, AutomationContext<BankingDomainEvent> context ) {
        return context.execute(new GrantWelcomeBonusCommand(item.accountId()));
    }
}
```

And the slice that wires it, `features/welcomebonus/GrantWelcomeBonusFeatureSlice.java`:

```java
package com.example.banking.features.welcomebonus;

import org.sliceworkz.eventmodeling.boundedcontext.BoundedContextBuilder;
import org.sliceworkz.eventmodeling.slices.FeatureSlice;
import org.sliceworkz.eventmodeling.slices.Slice;
import com.example.banking.Banking;

@FeatureSlice(chapter = "Account management")
public class GrantWelcomeBonusFeatureSlice implements Slice<Banking> {

    @Override
    public void configureCommand ( BoundedContextBuilder<Banking> builder ) {
        builder.command(GrantWelcomeBonusCommand.class);
    }

    @Override
    public void configureAutomation ( BoundedContextBuilder<Banking> builder ) {
        var todoList = new AccountsAwaitingWelcomeBonusTodoList();
        builder.readmodel(todoList).eventuallyConsistent();       // its projector fills the list
        builder.automation(new GrantWelcomeBonusAutomation(todoList));
    }
}
```

**Key concepts:**
- `Automation<T, D>` takes the item type first and the domain events second. Note that the to-do list is
  declared the other way round, `TodoListReadModel<D, T>`.
- `handle` executes a command through the `AutomationContext` and returns the reference of the last event
  it produced, or `Optional.empty()` when it produced none, which is what `execute` answers when the
  command raised nothing.
- `configureAutomation` is the slice's automation aspect. The framework runs it on the single elected
  leader of a deployment, so a second instance of the application does not grant a second bonus.
- The **same instance** of the to-do list is registered `.eventuallyConsistent()` and handed to the
  automation. The automation waits for the list's projector before each batch, so a list that nobody
  projects would leave it waiting forever. `build()` refuses an automation whose in-memory to-do list is
  not registered on the same instance, naming both.
- When handling an item fails, the default is to retry it on the next batch and let nothing overtake it.
  [Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/)
  covers the other choices.

## Step 6: Run it

Replace `BankingApplication.java` with a version that opens two accounts for one customer, reads the
customer's accounts, and waits for the automation to grant the bonuses:

```java
package com.example.banking;

import java.math.BigDecimal;

import org.sliceworkz.eventmodeling.boundedcontext.BoundedContext;
import org.sliceworkz.eventmodeling.boundedcontext.OperationsCapabilities;
import org.sliceworkz.eventmodeling.events.InstanceFactory;
import org.sliceworkz.eventstore.infra.inmem.InMemoryEventStorage;
import org.sliceworkz.eventstore.spi.EventStorage;
import com.example.banking.BankingDomain.AccountId;
import com.example.banking.BankingDomain.CustomerId;
import com.example.banking.features.accountdetails.AccountDetailsReadModel;
import com.example.banking.features.customeraccounts.CustomerAccountsReadModel;
import com.example.banking.features.deposit.DepositCommand;
import com.example.banking.features.openaccount.OpenAccountCommand;

public class BankingApplication {

    public static void main ( String[] args ) throws InterruptedException {

        EventStorage eventStorage = InMemoryEventStorage.newBuilder().build();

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

        // one customer, two accounts
        CustomerId customerId = BankingDomain.CUSTOMER.newId();
        AccountId current = app.execute(new OpenAccountCommand(customerId)).response();
        AccountId savings = app.execute(new OpenAccountCommand(customerId)).response();
        app.execute(new DepositCommand(current, new BigDecimal("100.00")));

        // the state view: projected now, from the customer's events
        CustomerAccountsReadModel accounts = app.read(CustomerAccountsReadModel.class, customerId);
        System.out.println("Accounts of the customer: " + accounts.accounts().stream().map(AccountId::value).toList());

        // the automation works in the background: give it up to five seconds
        long deadline = System.currentTimeMillis() + 5_000;
        while ( balanceOf(app, savings).signum() == 0 && System.currentTimeMillis() < deadline ) {
            Thread.sleep(50);
        }
        System.out.println("Current account balance: " + balanceOf(app, current));
        System.out.println("Savings account balance: " + balanceOf(app, savings));

        // what the operator sees: the automation, running and leading on this instance
        OperationsCapabilities operations = banking;
        operations.automations().forEach(status ->
            System.out.println(status.automation() + " running=" + status.running() + " leader=" + status.leader()
                + " itemsFailed=" + status.itemsFailed()));

        banking.terminate();
        eventStorage.close();
    }

    private static BigDecimal balanceOf ( BankingApi app, AccountId accountId ) {
        return app.read(AccountDetailsReadModel.class, accountId).getAccountDetails().orElseThrow().balance();
    }
}
```

Run it:

```bash
mvn clean compile exec:java -Dexec.mainClass="com.example.banking.BankingApplication"
```

You should see output similar to:

```text
Accounts of the customer: [3f0c8a8e-..., 91d2b7a4-...]
Current account balance: 125.00
Savings account balance: 25.00
GrantWelcomeBonusAutomation running=true leader=true itemsFailed=0
```

The current account holds the deposit plus the bonus, the savings account the bonus alone. Each
account got exactly one bonus: once `WelcomeBonusGranted` is projected, the account is off the list.

**Key concepts:**
- The two read models answer differently in time. `CustomerAccountsReadModel` is live, so it includes
  both accounts the moment the commands have returned. The bonus comes from a background processor, so
  the application waits for it. An automation is eventually consistent by nature: the command that opens
  the account has returned before anyone granted anything.
- The automation is woken by its to-do list's projector, so it usually reacts within milliseconds. When
  nothing changes it still looks again every 10 seconds (`Automation.idlePollInterval()`).
- `OperationsCapabilities` is the operator's view of a context. `automations()` reports per automation
  whether it runs, whether this instance leads it, and how many items failed. It is part of the full
  `Banking` type and not of `BankingApi`: application code has no business stopping automations.

## Try it: a policy instead

"Whenever an account is opened, grant the bonus" is a one-to-one reaction, and the framework has a
shorter form for exactly that: a **policy**, which maps an event onto a command with no to-do list of its
own. You can replace the to-do list and the automation of Step 4 and 5 with this class:

```java
package com.example.banking.features.welcomebonus;

import java.util.Optional;

import org.sliceworkz.eventmodeling.automation.Policy;
import org.sliceworkz.eventmodeling.commands.Command;
import org.sliceworkz.eventstore.events.Event;
import org.sliceworkz.eventstore.query.EventFilter;
import com.example.banking.BankingDomain.BankingDomainEvent;
import com.example.banking.BankingDomain.BankingDomainEvent.AccountOpened;

public class GrantWelcomeBonusPolicy implements Policy<BankingDomainEvent> {

    @Override
    public EventFilter eventFilter ( ) {
        return EventFilter.forTypes(AccountOpened.class);
    }

    @Override
    public Optional<Command<BankingDomainEvent>> react ( Event<BankingDomainEvent> event ) {
        return switch ( event.data() ) {
            case AccountOpened opened -> Optional.of(new GrantWelcomeBonusCommand(opened.accountId()));
            default -> Optional.empty();
        };
    }
}
```

and register it in `configureAutomation` instead:

```java
builder.policy(new GrantWelcomeBonusPolicy())
       .fromTheBeginning()        // react to every AccountOpened ever recorded
       .stallOnRejection();       // a rejected command stops the policy until someone looks
```

The output is the same. A policy states two choices the to-do list did not need: where it starts
(`fromNowOn()` would skip the history already recorded when it is first deployed) and what a business
rejection does (`skipRejections()` would move on). The to-do list stays the better shape once the work
needs a deadline, an outside call, or an item put aside while the rest goes on. The how-to guide
[Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/)
weighs the two.

## Project structure

```text
src/main/java/com/example/banking/
├── BankingDomain.java                         # + WelcomeBonusGranted
├── Banking.java
├── BankingApi.java
├── BankingApplication.java
└── features/
    ├── openaccount/ ...
    ├── deposit/ ...
    ├── accountdetails/ ...                    # AccountDetailsReadModel handles the bonus
    ├── accountoverview/ ...
    ├── customeraccounts/
    │   ├── CustomerAccountsFeatureSlice.java
    │   └── CustomerAccountsReadModel.java
    └── welcomebonus/
        ├── GrantWelcomeBonusFeatureSlice.java
        ├── WelcomeBonusDecisionModel.java
        ├── GrantWelcomeBonusCommand.java
        ├── AccountsAwaitingWelcomeBonusTodoList.java
        └── GrantWelcomeBonusAutomation.java
```

## Next steps

- [Test a slice, then run on PostgreSQL](/eventmodeling/tutorials/test-a-slice-then-run-on-postgresql/)
  tests the new command and read model, and moves the context onto a database.
- [Build a read model](/eventmodeling/how-to/build-a-read-model/) and
  [Choosing a read model](/eventmodeling/concepts/choosing-a-read-model/) cover the other kinds of read
  model and when each pays off.
- [Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/)
  covers failure handling, delays, idempotency keys and testing an automation.
