---
title: "Word messages in the reader's language"
description: "Give a rejection or a violated business rule a code and typed arguments, so a front end shows it in the user's own language and formats, and keep personal data in it erasable."
library: eventmodeling
kind: how-to
order: 7
related:
  - /eventmodeling/how-to/enforce-a-business-rule/
  - /eventmodeling/how-to/write-a-command/
  - /eventmodeling/how-to/erase-a-persons-data/
---

A command tells a person why a request makes no sense, which rule it violates, and why they may not override it.
Text written in the command is text in one language. A `BusinessMessage` says the same in a form the front end
words itself. This guide shows how to write one, send it to a front end, handle personal data in it and test it.

## Write the message

A message has a **code**, typed **arguments**, and an English **fallback** that names the arguments in braces:

```java
BusinessMessage.of("balance-would-become", "The balance would become {balance}")
    .money("balance", balanceAfter, "EUR");
```

Pass it wherever a command takes a text:

```java
// a request that makes no sense
BusinessException.when(account.isClosed(),
    BusinessMessage.of("account-closed", "Account {account} is closed").text("account", accountId.value()));

// a violated rule, and why this actor may not override it
context.check(NO_OVERDRAFT, balanceAfter.signum() < 0,
        BusinessMessage.of("balance-would-become", "The balance would become {balance}")
            .money("balance", balanceAfter, "EUR"))
    .overridableWhen(exceptionsToday.mayGrantAnother(),
        BusinessMessage.of("overdraft-exceptions-used", "You already granted {count} overdraft exceptions today")
            .count("count", exceptionsToday.count()));
```

- **The code is wire format.** The front end looks its wording up by it, so choose it once and keep it. It is one
  token without spaces.
- **A rule's statement needs no code.** The rule's id already names it.
- **The fallback is what everyone else reads**: a log line, a script, a front end that does not know the code.
  It is also the exception's `getMessage()`.

Plain text keeps working everywhere, for a message nobody will translate.

### An input that was left out

There is one message for every missing input, so a front end words "is required" once and fills in the input's
label:

```java
BusinessException.whenMissing(description, "description");    // null or blank: "description is required"
```

The name is the one the front end knows the input by. `BusinessMessage.required(field)` is the message itself,
with the code `required`.

## Choose the arguments

The type tells the front end how to show the value. The server never formats for a locale.

| Method | For | A front end shows |
|---|---|---|
| `text(name, value)` | an account number, a product code | the text as it is |
| `count(name, long)` | a number of things | the number, and picks the plural by it |
| `number(name, BigDecimal)` | a number with decimals | the number, the reader's way |
| `money(name, amount, currency)` | an amount, with its ISO 4217 currency code | the amount, the reader's way |
| `date(name, LocalDate)` | a day | the date, the reader's way |
| `moment(name, Instant)` | a moment | the time in the reader's time zone |
| `choice(name, enumValue)` | a value of an enumeration | the value's label |
| `choices(name, Kind.values())` | the values an input accepts | a list of labels |
| `field(name, field)` | an input of the form | the input's label |
| `list(name, items)` | several arguments, made with `Argument.text(...)` and its siblings | a list |
| `message(name, message)` | a part with a word order of its own, such as each item of a list | the part, worded by its own code |
| `personal(name, value, subject)` | personal data | the value, or a placeholder once it is erased |

## Send it to the front end

The framework reports the message beside the text, never instead of it:

| Where | Text | Message |
|---|---|---|
| `BusinessException` | `getMessage()` | `businessMessage()` |
| `Evaluation`, for a request that makes no sense | `rejection()` | `rejectionMessage()` |
| `RuleJudgement`, per violated rule | `message()`, `reason()` | `businessMessage()`, `reasonMessage()` |
| `RuleViolation`, recorded in an event | `message()` | `businessMessage()` |

On an evaluation, a judgement and a violation, the message is `null` for plain text. An `Evaluation` already carries its messages when you
[send it as JSON](/eventmodeling/how-to/enforce-a-business-rule/#bind-the-preview-and-the-execution-to-http). For
any other rejection, answer with the message:

```java
config.routes.exception(BusinessException.class, (e, ctx) -> ctx.status(400).json(e.businessMessage()));
```

```json
{ "code": "balance-would-become",
  "arguments": { "balance": { "type": "money", "amount": "-150", "currency": "EUR" } },
  "fallback": "The balance would become {balance}" }
```

Dates, moments and amounts travel as text, so every JSON mapper writes them the same way. The front end looks up
its wording by `code`, fills in the arguments, and shows the fallback when it has no wording for the code:

```json
{ "balance-would-become": "Het saldo zou {balance} worden" }
```

## Keep personal data out of the wrong places

Declare an argument that is personal data as such, with the person it is about:

```java
BusinessMessage.of("card-still-used", "The card is still used by {holder}")
    .personal("holder", holder.name(), DataSubject.of("customer", customerId.value()));
```

What happens to it depends on where the message goes:

| Where | The personal argument |
|---|---|
| the response to the person who asked | as it is, since a response is not kept |
| a `RuleViolation` recorded in an event | encrypted for that person, so erasing them makes it unreadable; the violation's `message` is the text without it |
| monitoring events, observations and log lines written by the framework | left out |

- **Encrypting needs shredding on the context.** Without it, the append of a violation that holds a personal
  argument fails, rather than storing it in the clear. See
  [Erase a person's data](/eventmodeling/how-to/erase-a-persons-data/).
- **Open a message you read back from an event** before you send it: `violation.businessMessage().opened()` gives
  the value while it can be read, and an argument of type `omitted` once the person is erased.
- **Storing a message in an event of your own?** Store `message.sealed()`.
- **An override's explanation is free text** in the actor's own words. It is recorded as it was given.

## Test it

`businessError(BusinessMessage)` compares the code, the arguments and the fallback as a whole:

```java
@Test
void aClosedAccountIsRefused ( ) {
    given()
        .event(new AccountOpened(ACCOUNT_1, CUSTOMER.id("cust-1"), TODAY), Tags.of(ACCOUNT.tag(ACCOUNT_1)))
        .event(new AccountClosed(ACCOUNT_1), Tags.of(ACCOUNT.tag(ACCOUNT_1)))
        .when(new WithdrawCommand(ACCOUNT_1, new BigDecimal("10"), "coffee", TODAY, Overrides.none()))
        .then()
        .businessError(BusinessMessage.of("account-closed", "Account {account} is closed").text("account", "acc-1"));
}
```

`businessError("Account acc-1 is closed")` passes as well: it compares the rendered fallback.
