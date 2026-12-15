---
title: "Retry a command on a conflict"
description: "Re-execute a command that lost a race with Execution.retrying(), choose how many attempts, combine it with an idempotency key, and use it inside an automation."
library: eventmodeling
kind: how-to
order: 3
related:
  - /eventmodeling/how-to/write-a-command/
  - /eventmodeling/concepts/commands-and-the-consistency-boundary/
  - /eventmodeling/how-to/automate-with-todo-lists-and-policies/
---

A command decides on its decision models and appends its events in one step that is checked against
everything it read. When another writer appended an event matching that read in between, the append
fails with an `OptimisticLockingException` and nothing is stored. That is the normal outcome under
contention, and the answer is always the same: execute the command again, so it reads the new facts and
decides again. This guide shows how to let the framework do that, and how to combine it with an
idempotency key.

The samples use the banking context of the
[tutorials](/eventmodeling/tutorials/your-first-bounded-context/): `BankingApi`, `DepositCommand`,
`AccountId`.

## Retry with the default policy

Pass an `Execution` beside the command:

```java
import org.sliceworkz.eventmodeling.commands.Execution;

Optional<EventReference> deposited =
    bank.execute(new DepositCommand(accountId, new BigDecimal("100.00")), Execution.retrying());
```

`Execution.retrying()` makes up to three attempts (`RetryPolicy.DEFAULT`). Each attempt builds a fresh
command context, so the decision models are projected again and the command decides on the facts as they
are then. A deposit that conflicted with another deposit on the same account succeeds on the second
attempt, on top of the other one.

`execute(command)` without an `Execution` is `Execution.ONCE`: one attempt, no idempotency key.

The same two forms exist for a `CommandWithResult`:

```java
CommandExecutionResult<AccountId> opened =
    bank.execute(new OpenAccountCommand(customerId), Execution.retrying());
```

## Choose the number of attempts

```java
import org.sliceworkz.eventmodeling.commands.RetryPolicy;

bank.execute(command, Execution.retrying(RetryPolicy.of(5)));
```

`maxAttempts` counts the first attempt, so `RetryPolicy.of(1)` is no retry at all. A value below 1 is an
`IllegalArgumentException`. There is no delay setting: the attempts follow each other immediately,
because a conflict is cleared by reading again, not by waiting.

If a command keeps exhausting its attempts, more attempts are not the fix. Many writers are deciding on
the same facts at once. Look at the decision models: a filter that is wider than the decision needs (all
events of a type instead of those of one entity) makes unrelated writes conflict. See
[the consistency boundary](/eventmodeling/concepts/commands-and-the-consistency-boundary/#the-consistency-boundary).

## Know what is retried, and what reaches you

Only `OptimisticLockingException` is retried. Everything else leaves `execute` from the attempt that
threw it:

| thrown | retried | what it means for the caller |
|---|---|---|
| `OptimisticLockingException` | yes, up to `maxAttempts` | the last conflict reaches you only when every attempt conflicted |
| `BusinessException` (and `RuleViolationException`) | no | the answer is no; a retry that ends here re-decided on the new facts and said no |
| `IllegalArgumentException`, `IllegalStateException` | no | a malformed request or a bug |
| `EventStorageException` | no | the storage failed; retrying at once rarely helps |

When the attempts run out, the **last** conflict is rethrown as it is, with the earlier ones attached as
suppressed exceptions:

```java
try {
    bank.execute(command, Execution.retrying(RetryPolicy.of(5)));
} catch ( OptimisticLockingException conflict ) {
    int attempts = conflict.getSuppressed().length + 1;
    // answer 409 Conflict, or report the contention
}
```

`OptimisticLockingException` is in `org.sliceworkz.eventstore.stream`. In an HTTP binding it maps to
`409 Conflict`: it only arrives when the contention outlasted the retries.

Every attempt is reported as an execution of its own: a command that conflicted twice and then succeeded
shows two `CommandFailedOnOptimisticLocking` events and one `CommandExecuted` on the monitoring stream.
See [Observe a bounded context](/eventmodeling/how-to/observe-a-bounded-context/).

## Make the command safe to re-execute

The framework re-executes **the same command instance**. That is safe when the command holds only its
inputs:

- Keep the fields final and set them in the constructor (a record is the natural shape).
- Build the decision models **inside** `execute`, never in the constructor or in a field. A decision
  model projected in the first attempt would carry that attempt's state into the second.
- Do not count or collect anything across calls of `execute`.

```java
public record DepositCommand ( AccountId accountId, BigDecimal amount ) implements Command<BankingDomainEvent> {

    @Override
    public void execute ( CommandContext<BankingDomainEvent, BankingDomainEvent> context ) {
        var account = new AccountExistsDecisionModel(accountId);     // new for every attempt
        var result = context.decisionModels(account);
        BusinessException.when(!account.exists(), "Account " + accountId.value() + " does not exist");
        result.raiseEvent(new MoneyDeposited(accountId, amount), ACCOUNT.tag(accountId));
    }
}
```

Nothing checks this for you.

## Combine a retry with an idempotency key

A caller that may send the same request twice (a client retrying after a timeout, an automation handed
the same item again) gives the execution an idempotency key. A key and a retry combine:

```java
bank.execute(command, Execution.idempotent(requestId));                 // a repeat is swallowed
bank.execute(command, Execution.idempotent(requestId).withRetry());     // ... and a conflict re-executed
bank.execute(command, Execution.retrying().withIdempotencyKey(requestId));               // the same
bank.execute(command, Execution.idempotent(requestId).withRetry(RetryPolicy.of(5)));
```

- **A repeat appends nothing and is not an error.** `execute` answers `Optional.empty()`, the same as for
  a command that raised nothing. For a `CommandWithResult`, `eventReference()` is empty and `response()`
  is what this execution's `execute` returned. A command that mints an id therefore answers an id that
  was never stored: check `eventReference()` before you hand the response on.
- **The same key goes into every attempt.** A conflicted attempt stored nothing, so its key was not used.
- **Derive the key from the request, never from the attempt.** A client-generated request id, or the id of
  the to-do item being handled. A key minted per call (a random UUID, a timestamp) is new every time and
  de-duplicates nothing.
- **A command raising several events gets a key per event**: `<key>/1`, `<key>/2`, … in the order it
  raised them. A repeat finds them all and is swallowed whole. A repeat that raises a different set of
  events is refused with an `IdempotencyKeyConflictException` (`org.sliceworkz.eventstore.stream`) and
  stores nothing.
- A blank key is refused with an `IllegalArgumentException` when the `Execution` is made.

A command can say how it treats a caller's key (require one, refuse one, or use a key of its own) with
`idempotencyKey(...)` on its `CommandResult`. See
[Write a command](/eventmodeling/how-to/write-a-command/#decide-how-the-command-is-keyed).

## Retry inside an automation

An automation's `handle` executes commands through its `AutomationContext`, which takes the same
`Execution`. Use a key derived from the item and let conflicts be retried there:

```java
@Override
public Optional<EventReference> handle ( AccountAwaitingBonus item, AutomationContext<BankingDomainEvent> context ) {
    return context.execute(
        new GrantWelcomeBonusCommand(item.accountId()),
        Execution.idempotent("welcome-bonus:" + item.accountId().value()).withRetry());
}
```

A conflict cleared inside `handle` never reaches the automation's `onFailure` and never abandons the
batch. Without the retry, the conflict leaves `handle`, the default `onFailure` answers `RETRY_ITEM`, and
the item is tried again on the next batch: correct, but later, and reported as a failed item.

The key matters here because an automation hands an item over at least once. A crash between the append
and the automation's bookkeeping hands the same item over again, and the key makes that second execution
append nothing.

A policy needs neither: the framework executes the command it returns with a key derived from the policy
and the triggering event, and with the default retry.

## Related

- [Commands and the consistency boundary](/eventmodeling/concepts/commands-and-the-consistency-boundary/)
  explains what the check compares and why a conflict is routine.
- [Write a command](/eventmodeling/how-to/write-a-command/) covers decision models, executing and keying.
- [Automate with to-do lists and policies](/eventmodeling/how-to/automate-with-todo-lists-and-policies/)
  covers `onFailure` and the other failure actions of an automation.
