---
title: "Enforce a business rule"
description: "Declare a rule with an enforcement level, check it in a command, decide who may override it, preview a command before it is submitted, bind both to HTTP, follow up an override afterwards and test all of it."
library: eventmodeling
kind: how-to
order: 6
related:
  - /eventmodeling/concepts/business-rules-and-enforcement-levels/
  - /eventmodeling/how-to/word-messages-in-the-readers-language/
  - /eventmodeling/how-to/write-a-command/
  - /eventmodeling/concepts/where-validations-go/
---

Some rules people may break under conditions: a teller may let an account go negative, a large deposit is
fine once someone explains where the money comes from, a withdrawal should say what it is for. This guide
shows how to model such a rule, from its declaration to its test. What the enforcement levels mean and why
the framework judges rules the way it does is in
[Business rules and enforcement levels](/eventmodeling/concepts/business-rules-and-enforcement-levels/).

A request that makes no sense (the account does not exist) is not such a rule: keep it a
`BusinessException`, as in [Write a command](/eventmodeling/how-to/write-a-command/).

The samples are a simplified version of the repository's banking example:
[`WithdrawCommand`](https://github.com/sliceworkz/eventmodeling/blob/v0.15.0/sliceworkz-eventmodeling-examples/src/main/java/org/sliceworkz/eventmodeling/examples/banking/features/withdraw/WithdrawCommand.java),
[`DepositCommand`](https://github.com/sliceworkz/eventmodeling/blob/v0.15.0/sliceworkz-eventmodeling-examples/src/main/java/org/sliceworkz/eventmodeling/examples/banking/features/deposit/DepositCommand.java)
and [`BankingBusinessRulesExample`](https://github.com/sliceworkz/eventmodeling/blob/v0.15.0/sliceworkz-eventmodeling-examples/src/main/java/org/sliceworkz/eventmodeling/examples/banking/BankingBusinessRulesExample.java),
which runs it all. Here a money movement carries a description and the rule violations it went ahead with:
`MoneyWithdrawn(AccountId accountId, BigDecimal amount, String description, List<RuleViolation> ruleViolations)`.

## Declare the rules

Keep the rules with the rest of the domain's vocabulary, in the domain interface:

```java
public interface BankingDomain {
    ...
    BigDecimal MAXIMUM_WITHDRAWAL_AMOUNT = new BigDecimal("50000");
    BigDecimal LARGE_WITHDRAWAL_AMOUNT   = new BigDecimal("5000");
    int DAILY_OVERDRAFT_EXCEPTIONS = 3;

    BusinessRule MAXIMUM_WITHDRAWAL = BusinessRule.of("maximum-withdrawal",
            "A single withdrawal must not exceed " + MAXIMUM_WITHDRAWAL_AMOUNT + ".")
        .enforcedAt(EnforcementLevel.STRICTLY_ENFORCED);

    BusinessRule NO_OVERDRAFT = BusinessRule.of("no-overdraft",
            "A withdrawal must not make the balance of the account negative.")
        .enforcedAt(EnforcementLevel.PRE_AUTHORIZED_OVERRIDE);

    BusinessRule LARGE_WITHDRAWAL_JUSTIFIED = BusinessRule.of("large-withdrawal-justified",
            "A withdrawal above " + LARGE_WITHDRAWAL_AMOUNT + " must be justified.")
        .enforcedAt(EnforcementLevel.POST_JUSTIFIED_OVERRIDE);

    BusinessRule WITHDRAWAL_DESCRIBED = BusinessRule.of("withdrawal-described",
            "A withdrawal should say what it is for.")
        .enforcedAt(EnforcementLevel.GUIDELINE);
}
```

- **The id** (`"no-overdraft"`) is stored in every recorded violation and tag, and a front end sends it back
  to override the rule. Treat it like an event name: one token without whitespace, not renamed casually.
- **The statement** is the wording a user sees. It is not stored, so reword it freely.
- **The level** is policy. `BusinessRule.of(id, statement)` alone is strictly enforced; `enforcedAt(...)`
  relaxes it.

## Announce the rulebook from the slice

Declare the rules a slice checks from its `configureCommand`:

```java
@FeatureSlice(chapter = "Transactions")
public class WithdrawFeatureSlice implements Slice<Banking> {

    @Override
    public void configureCommand ( BoundedContextBuilder<Banking> builder ) {
        builder.command(WithdrawCommand.class);
        builder.businessRules(MAXIMUM_WITHDRAWAL, NO_OVERDRAFT, LARGE_WITHDRAWAL_JUSTIFIED, WITHDRAWAL_DESCRIBED);
    }
}
```

Checking a rule works without it. Declaring it announces the rulebook (statements and levels) on
`BoundedContextStarting`, so rules nobody has violated yet are visible to monitoring and audit too.
`businessRules(...)` accumulates over slices; two different declarations of one id fail the build.

## Check the rules in the command

The command accepts the user's override requests as an input, by implementing `Overriding` (a record
component `Overrides overrides` is enough), and checks each rule after its decision models:

```java
public record WithdrawCommand ( AccountId accountId, BigDecimal amount, String description, LocalDate today, Overrides overrides )
        implements Command<BankingDomainEvent>, Overriding {

    public WithdrawCommand {
        if ( accountId == null || amount == null || amount.signum() <= 0 || today == null ) {
            throw new IllegalArgumentException("a withdrawal needs an account, a positive amount and a day");
        }
        overrides = ( overrides == null ) ? Overrides.none() : overrides;
    }

    @Override
    public void execute ( CommandContext<BankingDomainEvent, BankingDomainEvent> context ) {
        var account = new AccountBalanceDecisionModel(accountId);
        var exceptionsToday = new OverdraftExceptionsTodayDecisionModel(context.actor(), today);
        var result = context.decisionModels(account, exceptionsToday);

        // requests that make no sense: rejected, there is nothing to override
        BusinessException.when(!account.accountExists(), "Account does not exist");
        BusinessException.when(account.isClosed(), "Account is closed");

        BigDecimal balanceAfter = account.balance().subtract(amount);

        context.check(MAXIMUM_WITHDRAWAL, amount.compareTo(MAXIMUM_WITHDRAWAL_AMOUNT) > 0,
            "A withdrawal of " + amount + " exceeds the maximum of " + MAXIMUM_WITHDRAWAL_AMOUNT);

        context.check(NO_OVERDRAFT, balanceAfter.signum() < 0, "The balance would become " + balanceAfter)
            .overridableWhen(exceptionsToday.mayGrantAnother(), exceptionsToday.whyNot());

        context.check(LARGE_WITHDRAWAL_JUSTIFIED, amount.compareTo(LARGE_WITHDRAWAL_AMOUNT) > 0,
            "A withdrawal of " + amount + " is above " + LARGE_WITHDRAWAL_AMOUNT + " and has to be justified afterwards");

        context.check(WITHDRAWAL_DESCRIBED, description == null || description.isBlank(), "No description given");

        // raise as if everything were allowed: the kernel stops what may not go ahead
        result.raiseEvent(new MoneyWithdrawn(accountId, amount, description, context.ruleViolations()),
            ACCOUNT.tag(accountId));
    }
}
```

1. **`context.check(rule, violated, message)`** records whether the rule is violated and a message for this
   case. It never throws; the kernel judges every check after `execute` returns.
2. **Do not branch on a check.** Raise the events as if everything were allowed. When a violation stops the
   execution, the kernel throws a `RuleViolationException` before anything is appended.
3. **Record `context.ruleViolations()` in the payload**, after the last check. A `check` after that read is
   an `IllegalStateException`, since the recorded violations must be the judged ones.
4. **Check on decision models**, so the facts a rule is judged on are inside the consistency boundary.

The messages here are plain English text. For a front end that speaks more languages, pass a `BusinessMessage`
to `check` and `overridableWhen` instead: a code, typed arguments and an English fallback. See
[Word messages in the reader's language](/eventmodeling/how-to/word-messages-in-the-readers-language/).

## Decide who may override

`overridableWhen(authorized, whyNot)` on a check says whether *this* actor may override *this* violation,
and what to tell the actor when not. Decide it on a decision model, so it is part of the boundary. The
kernel tags every overridden event with the rule (`x-rule-overridden`) and every event with its actor
(`x-actor`), so a quota is one tag query:

```java
public class OverdraftExceptionsTodayDecisionModel implements DecisionModel<BankingDomainEvent> {

    private final Optional<String> teller;
    private final LocalDate today;
    private int exceptionsToday;

    public OverdraftExceptionsTodayDecisionModel ( Optional<String> teller, LocalDate today ) {
        this.teller = teller;
        this.today = today;
    }

    @Override
    public EventFilter eventFilter ( ) {
        return teller
            .map(t -> EventFilter.forTypes(MoneyWithdrawn.class).tagged(RuleTags.overriddenBy(t, NO_OVERDRAFT)))
            .orElse(EventFilter.matchNone());
    }

    @Override
    public void when ( Event<BankingDomainEvent> event ) {
        if ( event.timestamp().atZone(ZoneOffset.UTC).toLocalDate().equals(today) ) {
            exceptionsToday++;
        }
    }

    public boolean mayGrantAnother ( ) {
        return teller.isPresent() && exceptionsToday < DAILY_OVERDRAFT_EXCEPTIONS;
    }

    public String whyNot ( ) {
        return teller.isEmpty()
            ? "Only an identified teller can authorize an overdraft"
            : "You already granted " + exceptionsToday + " overdraft exceptions today, the maximum is " + DAILY_OVERDRAFT_EXCEPTIONS;
    }
}
```

`context.actor()` is the actor of the tracing bound for the execution, empty without one. Without
`overridableWhen`, nobody may make a pre-authorized override, and anybody who asks may make a
post-justified override or an override with explanation.

**A call made with a key overrides nothing**, whatever the command decides, because an override is a person's
deliberate decision. When the bound tracing names a key (`Tracing.key(keyId, caller)`), every violation that could
be overridden blocks, with the reason "only a person can override this rule, not a call made with a key", in an
execution and an evaluation alike. The one exception is a person's own agent (`Caller.PERSONS_AGENT`), which can
ask that person. See [Offer a slice outside the application](/eventmodeling/how-to/offer-a-slice-outside/#bind-the-key-a-call-was-made-with).

## Send the overrides the user asked for

Overrides are part of the request, like the amount:

```java
new WithdrawCommand(account, new BigDecimal("250"), "kitchen", today, Overrides.of(NO_OVERDRAFT.id()));

new DepositCommand(account, new BigDecimal("20000"), "car sold",
    Overrides.none().with(ORIGIN_OF_FUNDS_EXPLAINED, "Proceeds of selling a car"));
```

`Overrides.of(String...)` takes rule ids, `Overrides.of(List<OverrideRequest>)` the requests a front end
sent, and `with(rule, explanation)` adds one with an explanation, which a rule enforced as
`OVERRIDE_WITH_EXPLANATION` needs. A request for a rule that is not violated is ignored, so a form may send
every ticked box. Execute the command for the user it is for, with the tracing bound:

```java
Tracing teller = Tracing.actorAndChannel("user-7f3c", "counter");   // an anonymous id, never a name
TracingScope.call(teller, () -> bank.execute(command, Execution.retrying()));
```

## Preview before submitting

`evaluate(command)` runs the command exactly as `execute` would, for the bound caller, and stops short of
the append:

```java
Evaluation preview = TracingScope.call(teller, () -> bank.evaluate(command));

switch ( preview.outcome() ) {
    case WOULD_SUCCEED  -> enableSubmit();
    case NEEDS_OVERRIDE -> showCheckboxesFor(preview.overridesRequired());
    case BLOCKED        -> showErrors(preview.stopping());
    case REJECTED       -> showError(preview.rejection());
}
```

An `Evaluation` holds an outcome, the rejection message for `REJECTED`, and a `RuleJudgement` per violated
rule in the order they were checked. Lay a form out by each judgement's `verdict()`:

| Verdict | Show |
|---|---|
| `BLOCKS` | an error, with `reason()` when the level allows overrides but not for this actor |
| `OVERRIDE_REQUIRED` | a checkbox, with a text field when `explanationRequired()` |
| `OVERRIDDEN` | a ticked checkbox |
| `DEFERRED` | a notice |
| `ADVISED` | a hint |

Evaluating appends nothing, uses no idempotency key and reports no `CommandExecuted` or `CommandRejected`,
so a form may evaluate on every change. It promises nothing: the execution judges every rule again on the
facts as they are then.

A rejected execution carries the same shape: `RuleViolationException.evaluation()`. A front end can skip the
preview, submit, and render the violations it gets back.

## Bind the preview and the execution to HTTP

Previewing and executing are two methods on one resource with the same body: `QUERY` previews, `POST`
executes. With [Javalin](https://javalin.io/) 7:

```java
record WithdrawalRequest ( String accountId, BigDecimal amount, String description, List<OverrideRequest> overrides ) { }

static Javalin create ( BankingApi banking ) {
    return Javalin.create(config -> {
        config.routes.query("/api/withdrawals", ctx -> ctx
            .header("Cache-Control", "no-store")
            .json(TracingScope.call(tracingOf(ctx), () -> banking.evaluate(toCommand(ctx)))));

        config.routes.post("/api/withdrawals", ctx -> {
            TracingScope.call(tracingOf(ctx), () -> banking.execute(toCommand(ctx), Execution.retrying()));
            ctx.status(201);
        });

        config.routes.exception(RuleViolationException.class, (e, ctx) -> ctx.status(422).json(e.evaluation()));
        config.routes.exception(BusinessException.class, (e, ctx) -> ctx.status(400).result(e.getMessage()));
        config.routes.exception(OptimisticLockingException.class, (e, ctx) -> ctx.status(409));
    });
}

static WithdrawCommand toCommand ( Context ctx ) {
    WithdrawalRequest request = ctx.bodyAsClass(WithdrawalRequest.class);
    return new WithdrawCommand(ACCOUNT.id(request.accountId()), request.amount(), request.description(),
        LocalDate.now(ZoneOffset.UTC), Overrides.of(request.overrides()));
}

static Tracing tracingOf ( Context ctx ) {
    return Tracing.actorAndChannel(ctx.attribute("userId"), "api");   // an anonymous id, set by your authentication
}
```

| | Request | Response |
|---|---|---|
| preview | `QUERY /api/withdrawals` with the command's body | `200` with the evaluation, also when it is blocked |
| execute | `POST /api/withdrawals` with the same body | `201`; `422` with the evaluation when the rules stopped it; `409` on a conflict that outlasted the retries |

```json
{ "accountId": "acc-1", "amount": 250, "description": "Kitchen",
  "overrides": [ { "rule": "no-overdraft" },
                 { "rule": "large-withdrawal-justified", "explanation": "Customer is waiting" } ] }
```

A `QUERY` for a teller overdrawing by 150 answers:

```json
{ "outcome": "NEEDS_OVERRIDE", "rejection": null, "rejectionMessage": null,
  "judgements": [ { "rule": "no-overdraft",
                    "statement": "A withdrawal must not make the balance of the account negative.",
                    "enforcementLevel": "PRE_AUTHORIZED_OVERRIDE", "message": "The balance would become -150",
                    "verdict": "OVERRIDE_REQUIRED", "reason": null, "explanation": null,
                    "businessMessage": null, "reasonMessage": null,
                    "overridable": true, "explanationRequired": false } ] }
```

- `rejectionMessage`, `businessMessage` and `reasonMessage` are the text beside them as a `BusinessMessage`,
  and `null` for plain text.
- Mark the preview `Cache-Control: no-store`: it depends on the current state and on who asks.
- A browser on another origin sends a CORS preflight for `QUERY`; allow the method there, and check that
  proxies in between let it through.
- Take the actor from your authentication, never from the body: it decides who may override. Use the
  application's anonymous id of the user: the actor is stored as a tag, which no erasure reaches.

## Follow up an override afterwards

Two levels are enforced after the command: a post-justified override and a deferred enforcement. The
kernel tags the event that went ahead (`x-rule-justification-pending:<rule>`, `x-rule-deferred:<rule>`), so
the follow-up is an ordinary slice selecting on that tag: a read model of what still awaits justification,
or a to-do list and an automation.

The command that settles one says which event it settles, and records the returned `RuleFollowUp`:

```java
@Override
public void execute ( CommandContext<BankingDomainEvent, BankingDomainEvent> context ) {
    var state = new JustificationState(accountId, withdrawal);
    var result = context.decisionModels(state);

    BusinessException.when(!state.justificationPending(), "Withdrawal " + withdrawal + " needs no justification");
    BusinessException.when(state.justified(), "Withdrawal " + withdrawal + " was already justified");

    result.raiseEvent(
        new WithdrawalJustified(accountId, withdrawal,
            context.justifies(LARGE_WITHDRAWAL_JUSTIFIED, EventId.of(withdrawal), justification.strip())),
        ACCOUNT.tag(accountId));
}
```

| Call | Tag on every event of the append | Returns |
|---|---|---|
| `context.justifies(rule, eventId, text)` | `x-rule-justified:<rule>@<event id>` | a `RuleFollowUp` of kind `JUSTIFIED` |
| `context.enforces(rule, eventId, note)` | `x-rule-enforced:<rule>@<event id>` | a `RuleFollowUp` of kind `ENFORCED` |

A follow-up in an execution that raises nothing is an `IllegalStateException`: the link would be stored
nowhere. In the banking example, `justifywithdrawal` settles a justification and `excessbalance` enforces a
deferred rule from an automation.

## Test the rules

`CommandTest` has three verbs for rules: `as(actor)`, `whenEvaluated(...)` and the evaluation assertions.

```java
@Test
void aTellerIsOfferedTheOverdraftAsAnOverride ( ) {
    given()
        .event(new AccountOpened(ACCOUNT_1, CUSTOMER.id("cust-1"), TODAY), Tags.of(ACCOUNT.tag(ACCOUNT_1)))
        .event(new MoneyDeposited(ACCOUNT_1, new BigDecimal("100"), "salary", List.of()), Tags.of(ACCOUNT.tag(ACCOUNT_1)))
        .as("teller-1")
        .whenEvaluated(new WithdrawCommand(ACCOUNT_1, new BigDecimal("250"), "tv", TODAY, Overrides.none()))
        .thenEvaluation()
        .needsOverrideOf(NO_OVERDRAFT)
        .notViolated(WITHDRAWAL_DESCRIBED);
}

@Test
void aTellerGrantsAnOverdraftAndItIsRecorded ( ) {
    given()
        .event(new AccountOpened(ACCOUNT_1, CUSTOMER.id("cust-1"), TODAY), Tags.of(ACCOUNT.tag(ACCOUNT_1)))
        .event(new MoneyDeposited(ACCOUNT_1, new BigDecimal("100"), "salary", List.of()), Tags.of(ACCOUNT.tag(ACCOUNT_1)))
        .as("teller-1")
        .when(new WithdrawCommand(ACCOUNT_1, new BigDecimal("250"), "tv", TODAY, Overrides.of(NO_OVERDRAFT.id())))
        .then()
        .event(new MoneyWithdrawn(ACCOUNT_1, new BigDecimal("250"), "tv", List.of(
                new RuleViolation(NO_OVERDRAFT.id(), EnforcementLevel.PRE_AUTHORIZED_OVERRIDE, Disposition.OVERRIDDEN,
                    "The balance would become -150", null))),
            Tags.of(RuleTags.overridden(NO_OVERDRAFT)));
}

@Test
void theFourthOverdraftOfTheDayIsRefused ( ) {
    MoneyWithdrawn earlier = new MoneyWithdrawn(ACCOUNT_1, new BigDecimal("1"), "earlier", List.of(
        new RuleViolation(NO_OVERDRAFT.id(), EnforcementLevel.PRE_AUTHORIZED_OVERRIDE, Disposition.OVERRIDDEN, "earlier", null)));
    Tags overdraftTags = Tags.of(ACCOUNT.tag(ACCOUNT_1), RuleTags.overridden(NO_OVERDRAFT));
    given()
        .event(new AccountOpened(ACCOUNT_1, CUSTOMER.id("cust-1"), TODAY), Tags.of(ACCOUNT.tag(ACCOUNT_1)))
        .as("teller-1")
        .event(earlier, overdraftTags)
        .event(earlier, overdraftTags)
        .event(earlier, overdraftTags)
        .when(new WithdrawCommand(ACCOUNT_1, new BigDecimal("10"), "coffee", TODAY, Overrides.of(NO_OVERDRAFT.id())))
        .then()
        .rulesViolated()
        .blockedBy(NO_OVERDRAFT)
        .notOverridable(NO_OVERDRAFT, "You already granted 3 overdraft exceptions today, the maximum is 3");
}
```

- `as(actor)` acts as that actor from there on: events seeded after it carry the actor's tag, and the
  command runs for that actor.
- `whenEvaluated(...)` evaluates instead of executing, and fails if anything was appended.
- `thenEvaluation()` and `then().rulesViolated()` give the same assertions: `wouldSucceed()`,
  `needsOverrideOf(...)`, `blockedBy(...)`, `rejected(message)`, `judged(rule, verdict)`,
  `notOverridable(rule, reason)`, `notViolated(rule)`, `records(...)`.
- A quota is tested by seeding the history it counts: earlier overrides appended as the actor and tagged
  `RuleTags.overridden(rule)`, as the kernel stores them.

The repository's
[`WithdrawCommandTest`](https://github.com/sliceworkz/eventmodeling/blob/v0.15.0/sliceworkz-eventmodeling-examples/src/test/java/org/sliceworkz/eventmodeling/examples/banking/features/withdraw/WithdrawCommandTest.java)
covers every level of the full example.
