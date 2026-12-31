---
title: "Write a command"
description: "Write a command and its decision models, register it from a slice, execute it with or without a result, key it, and write an aggregate where one fits better."
library: eventmodeling
kind: how-to
order: 2
related:
  - /eventmodeling/concepts/commands-and-the-consistency-boundary/
  - /eventmodeling/how-to/retry-a-command-on-a-conflict/
  - /eventmodeling/how-to/enforce-a-business-rule/
  - /eventmodeling/how-to/word-messages-in-the-readers-language/
---

A command is the write side of a state change slice: it reads the history it needs, decides, and raises
domain events. This guide walks through writing one. Why a command decides on decision models and what
the framework checks when it appends is explained in
[Commands and the consistency boundary](/eventmodeling/concepts/commands-and-the-consistency-boundary/).

The samples use the banking domain of the
[tutorials](/eventmodeling/tutorials/your-first-bounded-context/), extended with withdrawals, closing an
account and a monthly closing (`MonthClosed` carries the closing balance). The repository's
[banking example](https://github.com/sliceworkz/eventmodeling/tree/v0.15.0/sliceworkz-eventmodeling-examples/src/main/java/org/sliceworkz/eventmodeling/examples/banking)
is the fuller version.

## Write the command

Every command has the same three steps: **select decision models, check, raise.**

```java
public record WithdrawCommand ( AccountId accountId, BigDecimal amount ) implements Command<BankingDomainEvent> {

    public WithdrawCommand {
        // a malformed request is refused before any history is read
        if ( accountId == null || amount == null || amount.signum() <= 0 ) {
            throw new IllegalArgumentException("a withdrawal needs an account and a positive amount");
        }
    }

    @Override
    public void execute ( CommandContext<BankingDomainEvent, BankingDomainEvent> context ) {
        var account = new AccountBalanceDecisionModel(accountId);
        var result = context.decisionModels(account);                         // 1. select

        BusinessException.when(!account.accountExists(), "Account does not exist");   // 2. check
        BusinessException.when(account.isClosed(), "Account is closed");
        BusinessException.when(account.balance().compareTo(amount) < 0, "Insufficient balance");

        result.raiseEvent(new MoneyWithdrawn(accountId, amount), ACCOUNT.tag(accountId));   // 3. raise
    }
}
```

1. **Make the command a record of its inputs.** Everything it needs comes in through the constructor,
   including "today" when a rule depends on the day: a command that takes the date instead of reading a
   clock is one a test can pin. Reject a malformed request in the constructor with an
   `IllegalArgumentException`.
2. **Build the decision models inside `execute`** and pass them all to `context.decisionModels(...)`. It
   projects them and hands back the `CommandResult` to raise events on. Building them in the constructor
   or a field breaks a retry, which re-executes the same instance.
3. **Reject with `BusinessException`.** `BusinessException.when(condition, message)` throws when the
   condition holds, `BusinessException.because(message)` always. Never use an `IllegalStateException` for
   a rule: the framework reports that as a failure, next to real bugs.
4. **Raise the events.** `raiseEvent(event, Tag...)` or `raiseEvent(event, Tags)`. Every event raised in
   one execution is appended in one append, after `execute` returns, checked against everything the
   decision models read.

A rule people may break under conditions (an overdraft a teller may grant) is a business rule with an
enforcement level, checked with `context.check(...)` instead: see
[Enforce a business rule](/eventmodeling/how-to/enforce-a-business-rule/).

## Write the decision models

A `DecisionModel<D>` names the events it decides on in `eventFilter()`, folds them in `when(Event<D>)`, and
exposes what the checks need:

```java
public class AccountBalanceDecisionModel implements DecisionModel<BankingDomainEvent> {

    private final AccountId accountId;
    private boolean exists;
    private boolean closed;
    private BigDecimal balance = BigDecimal.ZERO;

    public AccountBalanceDecisionModel ( AccountId accountId ) {
        this.accountId = accountId;
    }

    @Override
    public EventFilter eventFilter ( ) {
        return EventFilter.forTypes(AccountOpened.class, MoneyDeposited.class, MoneyWithdrawn.class, AccountClosed.class)
                          .tagged(ACCOUNT.tag(accountId));
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        switch ( event.data() ) {
            case AccountOpened opened -> exists = true;
            case MoneyDeposited deposit -> balance = balance.add(deposit.amount());
            case MoneyWithdrawn withdrawal -> balance = balance.subtract(withdrawal.amount());
            case AccountClosed accountClosed -> closed = true;
            default -> { }
        }
    }

    public boolean accountExists ( ) { return exists; }
    public boolean isClosed ( ) { return closed; }
    public BigDecimal balance ( ) { return balance; }
}
```

- **Scope the filter by tag to the entity** the decision is about. The filter is also what the append is
  checked against, so a filter wider than the decision needs makes unrelated writes conflict.
- **Fold, do not judge.** A `when` that throws a `BusinessException` is reported as a failure, not a
  rejection. Leave the checks to the command.
- **Use several models when the decision has several parts**: `context.decisionModels(account, quota)`.
  They are read against one boundary, and the framework merges their reads where it can.
- **Override `eventQuery()` only for a read that is not forward**, built on the filter:
  `EventQuery.of(eventFilter()).backwards().limit(1)` for "the newest one".

### Bound a long history with a savepoint

An account with ten years of movements replays ten years per withdrawal. When the domain has an event
that summarises everything before it, such as a month closing that carries the balance, return it from
`initQuery()` and keep it out of the filter:

```java
@Override
public EventQuery initQuery ( ) {
    // the newest of the opening and the month closings, nothing older
    return EventQuery.of(EventFilter.forTypes(AccountOpened.class, MonthClosed.class).tagged(ACCOUNT.tag(accountId)))
                     .backwards().limit(1);
}

@Override
public EventFilter eventFilter ( ) {
    // only the movements after it: the savepoint types stay out
    return EventFilter.forTypes(MoneyDeposited.class, MoneyWithdrawn.class, AccountClosed.class)
                      .tagged(ACCOUNT.tag(accountId));
}
```

and handle the savepoint in `when`: `case MonthClosed month -> { exists = true; balance = month.closingBalance(); }`.
The framework reads `initQuery()` first, then the filter forward from after what it found. Give the two
**disjoint** event types, or a savepoint is folded twice. Both reads are part of the append's check, so a
month closed meanwhile conflicts too; you do not have to add the savepoint types to the filter for that.
[`ActivePeriodDecisionModel`](https://github.com/sliceworkz/eventmodeling/blob/v0.15.0/sliceworkz-eventmodeling-examples/src/main/java/org/sliceworkz/eventmodeling/examples/banking/features/currentperiod/ActivePeriodDecisionModel.java)
is the full version. The pattern itself is described in
[Use the savepoint pattern](/eventstore/how-to/use-the-savepoint-pattern/).

## Register it from its slice

```java
@FeatureSlice(chapter = "Transactions")
public class WithdrawFeatureSlice implements Slice<Banking> {

    @Override
    public void configureCommand ( BoundedContextBuilder<Banking> builder ) {
        builder.command(WithdrawCommand.class);
    }
}
```

The registration is declarative: commands are instantiated by their caller. It lists the command in the
slice's inventory from startup and makes the slice a state change.

## A command that decides on nothing

A command whose outcome depends on no earlier fact says so with `noDecisionModels()`, which hands back the
`CommandResult` without reading anything or guarding the append:

```java
var result = context.noDecisionModels();
result.raiseEvent(new AccountOpened(accountId, customerId, date), ACCOUNT.tag(accountId), CUSTOMER.tag(customerId));
```

A command that calls neither method has nothing to raise events on. It appends nothing and succeeds,
which is what you want from a command that reads, finds nothing to do and returns.

## Return what the command decided

When the caller needs something the command decided, a freshly minted id typically, implement
`CommandWithResult<D, R>`. `execute` returns the value, and the caller receives it once the events are
stored:

```java
public record OpenAccountCommand ( CustomerId customerId, LocalDate date ) implements CommandWithResult<BankingDomainEvent, AccountId> {

    @Override
    public AccountId execute ( CommandContext<BankingDomainEvent, BankingDomainEvent> context ) {
        var result = context.noDecisionModels();
        AccountId accountId = ACCOUNT.newId();
        result.raiseEvent(new AccountOpened(accountId, customerId, date), ACCOUNT.tag(accountId), CUSTOMER.tag(customerId));
        return accountId;
    }
}
```

This is how a caller learns what was decided. The context gives application code no access to its
streams, so reading the event back by its reference is not an option.

## Execute it

Application code holds the narrow capability type (`BankingApi` in the tutorials) and executes through it:

```java
Optional<EventReference> withdrawn = bank.execute(new WithdrawCommand(accountId, new BigDecimal("40")));

CommandExecutionResult<AccountId> opened = bank.execute(new OpenAccountCommand(customerId, today));
AccountId accountId = opened.response();
Optional<EventReference> openedAt = opened.eventReference();
```

`execute` answers the reference of the **last** event appended. It is empty when the command raised
nothing or an idempotent repeat was swallowed.

| the command throws | the caller does |
|---|---|
| `IllegalArgumentException` (constructor) | fix the request; never retry |
| `BusinessException` | show the reason, [in the reader's language](/eventmodeling/how-to/word-messages-in-the-readers-language/); the answer is no |
| `OptimisticLockingException` | execute again, or let [`Execution.retrying()`](/eventmodeling/how-to/retry-a-command-on-a-conflict/) do it |

### Say who the command is for

Who executes a command, through which channel and in which flow is a `Tracing`, bound to the thread for
the work rather than passed as an argument:

```java
Tracing teller = Tracing.actorAndChannel("user-7f3c", "counter");

try ( TracingScope asTeller = TracingScope.bind(teller) ) {
    bank.execute(new WithdrawCommand(accountId, new BigDecimal("250")));
}

// or around one call
Optional<EventReference> ref = TracingScope.call(teller, () -> bank.execute(command));
```

The framework writes the actor, the channel and a correlation id as tags (`x-actor`, `x-channel`,
`x-correlation-id`) on every event the command appends, and the command reads the actor with
`context.actor()`. Without a bound tracing, the command starts a flow of its own with no actor. An HTTP
layer binds the authenticated user's tracing once per request.

**The actor is an anonymous id, never a name or an email address.** Tags are stored in the clear and no erasure
of personal data reaches them, so use the id your application minted for the user. See
[Observe a bounded context](/eventmodeling/how-to/observe-a-bounded-context/) for correlation across
automations and translators.

## Decide how the command is keyed

A caller may pass an idempotency key with `Execution.idempotent(key)` (see
[Retry a command on a conflict](/eventmodeling/how-to/retry-a-command-on-a-conflict/#combine-a-retry-with-an-idempotency-key)).
A command can state how it treats that key, with one call on its `CommandResult`:

```java
var result = context.decisionModels(period);
result.idempotencyKey("close-month:" + accountId.value() + ":" + month, CallerKey.PREFERRED);
```

| call | no key from the caller | a key from the caller |
|---|---|---|
| *(none)* | no key | the caller's |
| `idempotencyKey(CallerKey.REQUIRED)` | refused | the caller's |
| `idempotencyKey(CallerKey.REFUSED)` | no key | refused |
| `idempotencyKey(key, CallerKey.PREFERRED)` | the command's | the caller's |
| `idempotencyKey(key, CallerKey.IGNORED)` | the command's | the command's |
| `idempotencyKey(key, CallerKey.REFUSED)` | the command's | refused |

A refusal is an `IllegalStateException` before anything is appended: the command and its caller disagree
about who keys the execution, which is a bug in one of them. A combination that makes no sense
(`REQUIRED` beside a key of the command's own, `PREFERRED` or `IGNORED` without one) is an
`IllegalArgumentException` where the command says it.

A command raising several events turns the key into `<key>/1`, `<key>/2`, … in raise order. That holds only
for a command that raises the same events in the same order every time. One whose number of events varies
keys each event itself, from what the event is about:

```java
result.raiseEvent(new CardBlocked(accountId, cardId, reason), Tags.of(CARD.tag(cardId)), "block:" + cardId.value());
```

## Look something up outside the boundary

`context.read(ReadModelClass.class, params...)` reads a live read model from inside a command. Use it only
for a lookup the raised events do not depend on. It is not part of the consistency boundary: an event it
was projected from can change between the read and the append, and the append still succeeds. Anything a
decision depends on goes into a decision model.

## Write an aggregate instead

The framework also supports the classic shape: an object loaded for one identity whose methods raise
events. Pick it for an entity whose rules cover all of its history, or for a team that thinks in
aggregates; [the concept page](/eventmodeling/concepts/commands-and-the-consistency-boundary/#aggregates-the-second-checked-write-path)
compares the two.

```java
public class AccountAggregate implements Aggregate<BankingDomainEvent> {

    private AggregateContext<BankingDomainEvent> context;
    private boolean opened;
    private BigDecimal balance = BigDecimal.ZERO;

    @Override
    public void setContext ( AggregateContext<BankingDomainEvent> context ) {
        this.context = context;
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        switch ( event.data() ) {
            case AccountOpened ignored -> opened = true;
            case MoneyDeposited deposit -> balance = balance.add(deposit.amount());
            case MoneyWithdrawn withdrawal -> balance = balance.subtract(withdrawal.amount());
            default -> { }
        }
    }

    public void withdraw ( BigDecimal amount ) {
        BusinessException.when(!opened, "Account does not exist");
        BusinessException.when(balance.compareTo(amount) < 0, "Insufficient balance");
        // appended at once, tagged with the identity, checked against the last event this instance saw
        context.raiseEvent(new MoneyWithdrawn(ACCOUNT.idIn(context.identity()).orElseThrow(), amount));
    }
}
```

Register it from a slice and load it by its identity, a set of tags:

```java
builder.aggregate(AccountAggregate.class);

AccountAggregate account = bank.aggregate(AccountAggregate.class, Tags.of(ACCOUNT.tag(accountId)));
account.withdraw(new BigDecimal("10"));
```

- Loading replays the events carrying the identity's tags; every event the aggregate raises carries them.
- Override `eventFilter(Tags identity)` to leave out events that change none of its decisions. The same
  filter decides what is read and what the append is checked against.
- `raiseEvent` appends immediately. Several events go through `raiseEvents(List)`, or
  `context.eventAppender().add(...).add(...).append()` to append them atomically. Both `raiseEvent` and
  `add` have a form taking an idempotency key.
- An instance that fell behind gets an `OptimisticLockingException`; `context.updateFromStream()` catches
  it up.
- A long-lived aggregate can be snapshotted: implement `SnapshotCapable<S>` (`takeSnapshot`,
  `fromSnapshot`, `version`), provide a `SnapshotStorage<S>`, and register it with
  `builder.aggregate(AccountAggregate.class).snapshots(storage).eventCountThreshold(100).readAndWrite()`.

An aggregate has no `evaluate(...)` preview and no business rules with enforcement levels; those are a
command's.

## Test it

```java
@Test
void withdrawsWhenTheBalanceAllows ( ) {
    given()
        .event(new AccountOpened(ACC_1, CUSTOMER.id("cust-1"), TODAY), Tags.of(ACCOUNT.tag(ACC_1)))
        .event(new MoneyDeposited(ACC_1, new BigDecimal("100")), Tags.of(ACCOUNT.tag(ACC_1)))
    .when(new WithdrawCommand(ACC_1, new BigDecimal("40")))
    .then()
        .event(new MoneyWithdrawn(ACC_1, new BigDecimal("40")), Tags.of(ACCOUNT.tag(ACC_1)));
}

@Test
void refusesToOverdraw ( ) {
    given()
        .event(new AccountOpened(ACC_1, CUSTOMER.id("cust-1"), TODAY), Tags.of(ACCOUNT.tag(ACC_1)))
    .when(new WithdrawCommand(ACC_1, new BigDecimal("40")))
    .then()
        .businessError("Insufficient balance");
}
```

The class extends `CommandTest<BankingDomainEvent, BankingInboundEvent, BankingOutboundEvent>`. Seed events
with the tags production gives them, or the decision models will not find them. `AggregateTest` does the
same for an aggregate. [Test slices](/eventmodeling/how-to/test-slices/) covers both, and the
[testing tutorial](/eventmodeling/tutorials/test-a-slice-then-run-on-postgresql/) walks through one.
