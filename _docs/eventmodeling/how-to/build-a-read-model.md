---
title: "Build a read model"
description: "Write and register a live read model, bound its replay, project one in the background with PublishingReadModel, read it with the position it reflects, and add a cached, seeded or snapshotted read where one is needed."
library: eventmodeling
kind: how-to
order: 4
related:
  - /eventmodeling/concepts/choosing-a-read-model/
  - /eventmodeling/how-to/build-an-sql-read-model/
  - /eventmodeling/how-to/test-slices/
---

A read model answers a question out of events, for a screen or an integration. This guide shows how to
build each kind the framework offers. Which kind to pick, and what each one costs, is the subject of
[Choosing a read model](/eventmodeling/concepts/choosing-a-read-model/): start at a live read model and move
on only when you have measured a reason. A read model kept in a database is
[Build an SQL read model](/eventmodeling/how-to/build-an-sql-read-model/).

The samples use the banking domain of the
[tutorials](/eventmodeling/tutorials/your-first-bounded-context/), with withdrawals and a monthly closing
added: `MonthClosed` ends a period, `MonthOpened` starts the next and carries the balance forward
(`carryForwardBalance()`).

## Write a live read model

A live read model is projected when it is read. Write a class that implements `ReadModel<D>`, takes the
read's parameters in its constructor, names its events in `eventFilter()` and folds them in `when`:

```java
public class AccountDetailsReadModel implements ReadModel<BankingDomainEvent> {

    public record AccountDetails ( AccountId accountId, CustomerId customerId, LocalDate openedOn ) { }

    private final AccountId accountId;
    private AccountDetails details;

    public AccountDetailsReadModel ( AccountId accountId ) {          // the read's parameters
        this.accountId = accountId;
    }

    @Override
    public EventFilter eventFilter ( ) {
        return EventFilter.forTypes(AccountOpened.class).tagged(ACCOUNT.tag(accountId));
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        switch ( event.data() ) {
            case AccountOpened opened -> details = new AccountDetails(opened.accountId(), opened.customerId(), opened.date());
            default -> { }
        }
    }

    public Optional<AccountDetails> details ( ) {
        return Optional.ofNullable(details);
    }
}
```

Register it **by class** from the slice's `configureQuery`, and say that it is live:

```java
@FeatureSlice(chapter = "Account management")
public class AccountDetailsFeatureSlice implements Slice<Banking> {

    @Override
    public void configureQuery ( BoundedContextBuilder<Banking> builder ) {
        builder.readmodel(AccountDetailsReadModel.class).live();
    }
}
```

Read it with the constructor's arguments:

```java
AccountDetails details = bank.read(AccountDetailsReadModel.class, accountId).details().orElseThrow();
```

- **`.live()` is required.** `build()` refuses a registration that says neither `.live()` nor
  `.eventuallyConsistent()`, naming every one that did not.
- **The read is typed by the class.** `read(AccountDetailsReadModel.class, id)` is an
  `AccountDetailsReadModel`, with no cast.
- **The tags, timestamp and reference of an event** are on the `Event` that `when` receives, next to
  `event.data()`.
- **Several constructors are fine.** The framework picks the one the read's argument types fit, the way
  Java picks an overload. Two that fit equally well make the read fail with a message naming both.
- **A class that cannot be constructed is refused at `build()`**: an interface, an abstract class, or a
  class without a constructor the framework can reach.
- A live instance is built, filled and handed over on the reader's thread, so it may keep plain mutable
  fields.

## Bound the replay

A live read model replays its events on every read, so keep that set small by design.

**Scope the filter by tag** to the entity the read is about, as above. Several tags narrow further: the
banking example's
[`MonthStatementReadModel`](https://github.com/sliceworkz/eventmodeling/blob/v0.13.0/sliceworkz-eventmodeling-examples/src/main/java/org/sliceworkz/eventmodeling/examples/banking/features/monthstatement/MonthStatementReadModel.java)
filters on the account and the month, so one statement replays one period.

**Start from a savepoint.** When the domain has an event that summarises everything before it, return the
newest one from `initQuery()` and keep its type out of `eventFilter()`:

```java
public class CurrentPeriodReadModel implements ReadModel<BankingDomainEvent> {

    private final AccountId accountId;
    private YearMonth month;
    private BigDecimal balance = BigDecimal.ZERO;

    public CurrentPeriodReadModel ( AccountId accountId ) {
        this.accountId = accountId;
    }

    @Override
    public EventQuery initQuery ( ) {                      // the newest savepoint, nothing before it
        return EventQuery.of(EventFilter.forTypes(AccountOpened.class, MonthOpened.class).tagged(ACCOUNT.tag(accountId)))
                         .backwards().limit(1);
    }

    @Override
    public EventFilter eventFilter ( ) {                   // only what happened after it
        return EventFilter.forTypes(MoneyDeposited.class, MoneyWithdrawn.class).tagged(ACCOUNT.tag(accountId));
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        switch ( event.data() ) {
            case AccountOpened opened -> month = YearMonth.from(opened.date());
            case MonthOpened opened   -> { month = opened.month(); balance = opened.carryForwardBalance(); }
            case MoneyDeposited d     -> balance = balance.add(d.amount());
            case MoneyWithdrawn w     -> balance = balance.subtract(w.amount());
            default -> { }
        }
    }
}
```

The framework runs `initQuery()` first, hands its result to `when`, then reads the filter forward from
after it. Without a savepoint yet, the read starts at the beginning. Give the two reads disjoint event types,
or a savepoint is folded twice. The savepoint event is written by a command that decides the period is
closed; see [Use the savepoint pattern](/eventstore/how-to/use-the-savepoint-pattern/).

A read model that reads otherwise than forward (only the newest event, say) overrides `eventQuery()` and
builds it on the filter: `EventQuery.of(eventFilter()).backwards().limit(1)`.

## Project a read model in the background

A list, an overview or a total spans many entities, and no tag bounds it. Project it once, in the
background, and let reads cost nothing. Extend `PublishingReadModel<D, STATE>`: write the state type, its
initial value and a fold that returns a new state:

```java
public class AccountBalancesReadModel extends PublishingReadModel<BankingDomainEvent, Map<AccountId, BigDecimal>> {

    @Override
    public EventFilter eventFilter ( ) {
        return EventFilter.forTypes(AccountOpened.class, MoneyDeposited.class, MoneyWithdrawn.class, MonthOpened.class);
    }

    @Override
    protected Map<AccountId, BigDecimal> initialState ( ) {
        return Map.of();
    }

    @Override
    protected Map<AccountId, BigDecimal> apply ( Map<AccountId, BigDecimal> state, Event<BankingDomainEvent> event ) {
        AccountId account = BalanceFold.accountOf(event.data());
        Map<AccountId, BigDecimal> next = new HashMap<>(state);
        next.put(account, BalanceFold.apply(state.getOrDefault(account, BigDecimal.ZERO), event.data()));
        return Map.copyOf(next);                           // never changed after this
    }

    public BigDecimal balanceOf ( AccountId accountId ) {
        return state().getOrDefault(accountId, BigDecimal.ZERO);
    }
}
```

Register **an instance**, and say it is eventually consistent:

```java
@FeatureSlice(chapter = "Account management")
public class AccountBalancesFeatureSlice implements Slice<Banking> {

    @Override
    public void configureQuery ( BoundedContextBuilder<Banking> builder ) {
        builder.readmodel(new AccountBalancesReadModel()).eventuallyConsistent();
    }
}
```

`BalanceFold` is the rule of what one event does to one balance, written once; it is shown
[below](#make-one-read-current-without-replaying).

- **Never change a state after `apply` returns it.** The base class publishes the state with the position
  it reflects once per batch, as one value. A reader on another thread can then never see a half-applied
  batch.
- **`initialState()` is called lazily**, so it may use the subclass's own fields.
- **Register it where it is read.** An in-memory read model exists only on instances that run the aspect it
  is registered in, so register one that requests read from `configureQuery`. A slice that needs it from
  its command side too may register the same instance from `configureCommand` as well: one instance
  registered twice is one read model.
- **Its query reads forward.** `build()` refuses an eventually consistent read model whose `eventQuery()`
  reads backwards, is limited or bounded by `notAfter`, or that declares an `initQuery()`. A business bound
  belongs on the filter (`after(...)`, `until(...)`), which the projector honours.
- **Its name is its bookmark key**: the class's simple name, or what `readmodelName()` returns. Override
  `readmodelName()` to run one class as several instances. Names must be unique in the context and stable
  across restarts; `build()` checks both.

`start()` returns once every in-memory read model has caught up with the stored history, so it can be read
straight after.

### Read it

Any slice of the context reads the registered instance by its class, with no parameters:

```java
AccountBalancesReadModel balances = bank.read(AccountBalancesReadModel.class);
BigDecimal balance = balances.balanceOf(accountId);
```

No projection happens for that read: it hands out the instance the projector keeps current. A class
registered under several names, or both live and eventually consistent, cannot be read this way; the read
says which ambiguity it found. Read models shared by several slices are best kept where shared code lives,
not in the registering slice's package.

### Check whether it includes your own write

An eventually consistent answer may lag the latest events. `published()` hands back the state and the
position it reflects as one `ReadModelResult`:

```java
EventReference write = bank.execute(new DepositCommand(accountId, amount)).orElseThrow();

ReadModelResult<Map<AccountId, BigDecimal>> published = bank.read(AccountBalancesReadModel.class).published();
if ( published.includes(write) ) {
    show(published.data().get(accountId));
} else {
    show("updating…");
}
```

- `data()` is the state and `upTo()` the reference of the last event folded into it. `state()` and `upTo()`
  on the read model are the two halves; call `published()` once when you need both.
- `upTo()` is `null` until the first batch is published, and `includes` then answers `false`.
- Use `includes`, never a comparison of positions: references are ordered by transaction, position and
  index together, and the position alone can disagree with that order.

## Keep only the keys being read

When one entity is read at a time, again and again, out of far too many to hold (the customers someone
works with this morning, out of millions), a `CachingReadModel` keeps the result of each key it loaded:

```java
public class CachedBalanceReadModel extends CachingReadModel<BankingDomainEvent, AccountId, BigDecimal> {

    public CachedBalanceReadModel ( ) {
        super(CacheKeys.byEntity(ACCOUNT),
              CachePolicy.maxEntries(1_000).expireAfterAccess(Duration.ofMinutes(30)));
    }

    @Override
    public EventFilter eventFilter ( ) {      // every one of these is tagged with its account
        return EventFilter.forTypes(AccountOpened.class, MoneyDeposited.class, MoneyWithdrawn.class, MonthOpened.class);
    }

    @Override
    protected BigDecimal initialState ( AccountId account ) {
        return BigDecimal.ZERO;
    }

    @Override
    protected BigDecimal apply ( BigDecimal balance, Event<BankingDomainEvent> event ) {
        return BalanceFold.apply(balance, event.data());
    }
}
```

```java
builder.readmodel(new CachedBalanceReadModel()).eventuallyConsistent();

BigDecimal balance = bank.read(CachedBalanceReadModel.class).get(accountId);
```

- A miss replays that key's events and keeps the result; a projector keeps every held key current.
  `CachePolicy.maxEntries` bounds what is held, `expireAfterAccess` lets an idle key go.
- `get(key)` answers a hit as fresh as the projector has got. `result(key)` adds the reference of the last
  event folded in, `getIncluding(key, write)` loads the key again when your write is not in it yet, and
  `getCurrent(key)` reads what the projector has not delivered yet, as current as a live read.
- `statistics()` tells you whether it pays off: hits, misses, loads and their cost.
- It must be registered as an instance; a live registration is refused at `build()`.

## Make one read current without replaying

When the eventually consistent answer is not current enough for one particular read (a balance a user is
about to act on), a `SeededReadModel` loads the background model's state and projects only the events that
have not reached it yet:

```java
public class CurrentBalanceReadModel implements SeededReadModel<BankingDomainEvent> {

    private final AccountBalancesReadModel balances;
    private final AccountId accountId;
    private BigDecimal balance = BigDecimal.ZERO;

    public CurrentBalanceReadModel ( AccountBalancesReadModel balances, AccountId accountId ) {
        this.balances = balances;
        this.accountId = accountId;
    }

    @Override
    public Optional<EventReference> seed ( ) {
        ReadModelResult<Map<AccountId, BigDecimal>> base = balances.published();  // state and position together
        balance = base.data().getOrDefault(accountId, BigDecimal.ZERO);          // unknown = zero at that position
        return Optional.ofNullable(base.upTo());                                  // empty only when nothing was projected
    }

    @Override
    public EventFilter eventFilter ( ) {
        return EventFilter.forTags(ACCOUNT.tag(accountId));
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        balance = BalanceFold.apply(balance, event.data());                        // the same fold as the base
    }

    public BigDecimal balance ( ) {
        return balance;
    }
}
```

Register it live, beside the base, and pass the base when reading:

```java
builder.readmodel(new AccountBalancesReadModel()).eventuallyConsistent();
builder.readmodel(CurrentBalanceReadModel.class).live();

AccountBalancesReadModel base = bank.read(AccountBalancesReadModel.class);
BigDecimal current = bank.read(CurrentBalanceReadModel.class, base, accountId).balance();
```

The framework calls `seed()` once after construction and projects the events after the position it
returns. Three things keep it correct:

1. **Take the state and the position from one observation**: `published()`, or `SqlReadModelQuery.loadBaseAt(...)`
   for a base in SQL. Two separate reads let a batch land between them.
2. **Return the base's position for an entity the base has never seen.** `Optional.empty()` means "replay
   everything", which gives the right answer at the cost of the whole history on every read.
3. **Write the fold once** and call it from both sides:

```java
final class BalanceFold {

    static BigDecimal apply ( BigDecimal balance, BankingDomainEvent event ) {
        return switch ( event ) {
            case AccountOpened ignored    -> BigDecimal.ZERO;
            case MoneyDeposited deposited -> balance.add(deposited.amount());
            case MoneyWithdrawn withdrawn -> balance.subtract(withdrawn.amount());
            case MonthOpened opened       -> opened.carryForwardBalance();
            default                       -> balance;
        };
    }

    static AccountId accountOf ( BankingDomainEvent event ) {
        return switch ( event ) {
            case AccountOpened opened     -> opened.accountId();
            case MoneyDeposited deposited -> deposited.accountId();
            case MoneyWithdrawn withdrawn -> withdrawn.accountId();
            case MonthOpened opened       -> opened.accountId();
            default -> throw new IllegalArgumentException("not about one account's balance: " + event);
        };
    }
}
```

`build()` refuses a `SeededReadModel` registered eventually consistent (`seed()` would never be called) or
with snapshots. The banking example's
[`currentbalance`](https://github.com/sliceworkz/eventmodeling/tree/v0.13.0/sliceworkz-eventmodeling-examples/src/main/java/org/sliceworkz/eventmodeling/examples/banking/features/currentbalance)
slice is the worked version.

## Snapshot a live read model

For a per-entity live read model with a long history, no savepoint in the domain and no background model to
seed from, the framework can snapshot the read model itself. Implement `SnapshotCapable<S>`:

```java
public class AccountHistoryReadModel implements ReadModel<BankingDomainEvent>, SnapshotCapable<AccountHistoryReadModel.History> {

    public record History ( BigDecimal deposited, BigDecimal withdrawn, int movements ) { }

    private History history = new History(BigDecimal.ZERO, BigDecimal.ZERO, 0);

    // constructor, eventFilter() and when(...) as for any live read model

    @Override public History takeSnapshot ( )               { return history; }
    @Override public void fromSnapshot ( History snapshot ) { history = snapshot; }
    @Override public String version ( )                     { return "1"; }   // change it when History changes shape
}
```

Register it with a `SnapshotStorage<S>` you provide (`load(key, version)` and `save(key, version, snapshot,
reference)`); `snapshots(...)` declares it live, so `.live()` is not called:

```java
builder.readmodel(AccountHistoryReadModel.class)
       .snapshots(snapshotStorage)
       .eventCountThreshold(1000)        // save after a read that streamed this many events
       .readAndWrite();                  // or readOnly() / writeOnly()
```

A read loads the snapshot whose `version()` matches, projects the events after it, and saves a new one
past the threshold. Prefer a savepoint or a seeded read where either is possible.

## Project from the inbound or outbound stream

A read model of what came in from other systems, or what went out, is the same `ReadModel`, declared over
the stream's event type and registered on that stream:

```java
builder.inbound().readmodel(new InboundTrafficReadModel()).eventuallyConsistent();

ReadModelCapability<BankingInboundEvent> screen = bank.inbound();
ReadModelResult<Traffic> traffic = screen.read(InboundTrafficReadModel.class).published();
```

`builder.outbound()` and `context.outbound().read(...)` do the same for the outbound stream. A read model
registered on the wrong stream fails at `build()`, and one read through the wrong stream does not compile.

## Test it

`LiveModelTest` seeds events, reads a live read model with the arguments you give, and lets you assert on
it:

```java
given()
    .event(new AccountOpened(ACC_1, CUSTOMER.id("alice"), LocalDate.of(2026, 1, 5)), Tags.of(ACCOUNT.tag(ACC_1)))
.when(ACC_1)
.then()
    .liveModel(model -> ((AccountDetailsReadModel) model).details().orElseThrow().customerId())
    .satisfies(customer -> assertEquals(CUSTOMER.id("alice"), customer));
```

`CachingReadModelTest` and `SqlReadModelTest` cover the other kinds; see
[Test slices](/eventmodeling/how-to/test-slices/).

## When a background projection fails

A failing projection is retried with backoff and reported as `ReadModelProjectorFailed`; a permanent cause
such as an unreadable event retires it, reported as `ReadModelProjectorStopped`. Once the cause is fixed, an
operator restarts it without restarting the context:

```java
OperationsCapabilities operations = banking;
operations.restartProcessor(ProcessorKind.READ_MODEL, "AccountBalancesReadModel");
```

See [Leader election and failure handling](/eventmodeling/concepts/leader-election-and-failure-handling/)
for what is retried and why, and [Run in production](/eventmodeling/how-to/run-in-production/) for the
operator's controls.
