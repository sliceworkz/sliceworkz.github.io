---
title: "Business rules and enforcement levels"
description: "Why rules people may break under conditions are declared with an enforcement level, checked by the command and judged by the kernel, what each level means, and why overrides, recording and previews work the way they do."
library: eventmodeling
kind: concept
order: 5
related:
  - /eventmodeling/how-to/enforce-a-business-rule/
  - /eventmodeling/concepts/where-validations-go/
  - /eventmodeling/concepts/commands-and-the-consistency-boundary/
---

Some of what a command checks is not a yes-or-no. The bank does not want accounts to go negative, but a
teller may make an exception. A large deposit is fine once somebody explains where the money comes from. A
withdrawal should have a description, and nothing stops one without. And before a user submits anything,
the screen should already show what will work, what will not, and what they are allowed to override.

The framework models this on the **enforcement levels** of SBVR, the OMG's *Semantics of Business
Vocabulary and Business Rules*. This page explains the model and the choices behind it; it extends step 3
of [Where a validation goes](/eventmodeling/concepts/where-validations-go/). The code, from declaring a rule
to testing it, is in [Enforce a business rule](/eventmodeling/how-to/enforce-a-business-rule/).

## Two Kinds of "No"

SBVR separates two kinds of rule, and the framework has one tool for each:

| | SBVR calls it | Example | Breaking it | In a command |
|---|---|---|---|---|
| **The request makes no sense** | a *definitional* rule | "this account does not exist" | impossible: nothing to override | `BusinessException.when(...)`, thrown on the spot |
| **The business says you ought not** | a *behavioral* rule | "a withdrawal must not make the balance negative" | possible: people can do otherwise | `context.check(rule, violated, message)`, judged by its enforcement level |

Keep the first kind a `BusinessException`. No override can make a withdrawal from an account that does not
exist meaningful, and reporting it as a rule would put a decision in front of the user where there is none.
Everything below is about the second kind.

## A Rule Is an Id, a Statement and a Level

A `BusinessRule` holds three things, and each has its own job:

- **The id is wire format.** A front end sends it back to override the rule, every recorded violation
  stores it, and it is the value of the rule tags on events. Renaming it breaks all three, so treat it like
  an event type name.
- **The statement is wording**: what the user is shown, in the language of the business. It is not
  stored, so it can be reworded freely.
- **The level is policy**, kept out of the rule's identity: two rules with the same id are the same rule,
  whatever their levels. SBVR has a rule's level change without the rule changing, and "from next month
  overdrafts are strictly enforced" should be one word in the declaration. A rule nobody decided to relax is
  strictly enforced.

The rules belong in the domain's vocabulary, beside its events: the rulebook is part of the ubiquitous
language, and a rule one slice checks is often followed up by another. Declared on the context, the
rulebook is announced when the context starts, which is the only place a rule nobody has violated yet, and
every rule's statement, is visible outside the code.

## The Enforcement Levels

| Level | A violation… | A front end shows | Recorded on the events as |
|---|---|---|---|
| `STRICTLY_ENFORCED` | blocks, always | an error | — |
| `DEFERRED_ENFORCEMENT` | never blocks; enforced later | a notice | `ENFORCEMENT_DEFERRED` |
| `PRE_AUTHORIZED_OVERRIDE` | blocks, unless overridden by an actor **the command authorizes** | a checkbox, or an error saying why not | `OVERRIDDEN` |
| `POST_JUSTIFIED_OVERRIDE` | blocks, unless overridden; the override must be justified afterwards | a checkbox | `JUSTIFICATION_PENDING` |
| `OVERRIDE_WITH_EXPLANATION` | blocks, unless overridden **with an explanation** | a checkbox and a text field | `OVERRIDDEN`, explanation included |
| `GUIDELINE` | never blocks | a hint | `GUIDELINE_NOT_FOLLOWED` |

- **Strictly enforced** differs from a `BusinessException` in what it is, not in its outcome: a named
  behavioral rule, reported next to every other violation when a command is evaluated, and relaxable by
  changing its level rather than its code. *Banking: a maximum per withdrawal.*
- **Pre-authorized override** is for actors who hold the authorization before the fact, and which actors
  those are is the command's decision. *Banking: no overdraft, three exceptions per teller per day.*
- **Post-justified override** goes through on request and leaves an obligation behind. *Banking: a large
  withdrawal, justified afterwards.*
- **Override with explanation** goes through when the actor explains why. *Banking: the origin of funds
  of a large deposit.*
- **Deferred enforcement** is enforced, but not now: the command goes ahead and something enforces the rule
  later. *Banking: a balance above the guaranteed amount, reported afterwards.*
- **Guideline** is advice. *Banking: a withdrawal should say what it is for.*

## Checked by the Command, Judged by the Kernel

A command checks a rule with `context.check(rule, violated, message)`, and that call never throws. It
records whether the rule is violated and what to tell the actor about this case. The kernel judges every
check once the command has returned, before anything is appended.

That split is what makes the rest possible:

- **Every violated rule is reported at once.** A rule that threw would stop at the first violation, and a
  user would fix one problem per submit.
- **The same command can be evaluated without being executed.** Evaluating is the execution minus the
  append, so the preview and the execution cannot disagree about a rule.
- **The command raises its events as if everything were allowed.** It does not branch on its checks. If a
  violation stops the execution, the kernel rejects it with a `RuleViolationException` before anything is
  stored. If it goes ahead, the events carry exactly the violations it went ahead with. A command that
  branched (`if ( violated ) return;`) would silently swallow a violation that should have been reported,
  and an override that should have been recorded.
- **Rules are checked on decision models**, so the facts a rule is judged on are inside the consistency
  boundary and cannot change underneath it.
- **Only commands check rules.** An automation, a policy, a translator or a publisher decides nothing of
  its own; whatever needs deciding, it has a command decide.

`RuleViolationException` extends `BusinessException`, so everything that tells a rejection from a bug keeps
doing so: it is reported as `CommandRejected`, a retrying execution leaves it alone, and a test asserts it
as a business error. It also carries the `Evaluation` a preview would have returned.

## Who May Override: the Command Decides

Whether *this* actor may override *this* violation is usually a business rule of its own, and a subtle one:
a role granted through events, a maximum number of exceptions per actor per day. That needs history, and
history is what a command has in its decision models. So the command answers it, with
`overridableWhen(authorized, whyNot)` on the check.

Taken there, the decision sits inside the consistency boundary. A quota model is one of the command's
decision models, so its filter is part of the append's check: two overdrafts by the same teller racing past
the quota cannot both succeed. The second conflicts, and its retry decides again on a count that includes
the first.

The history such a quota counts is written by the kernel, not by the domain: every event raised with an
override carries `x-rule-overridden:<rule>`, and every event carries `x-actor`. Nothing in the domain event
had to be designed for it.

Without `overridableWhen`, nobody may make a pre-authorized override (an authorization nobody gave is no
authorization), while anybody who asks may make a post-justified override or an override with
explanation, since those levels attach their own obligation to the override.

A call made with a key overrides nothing, whatever the command answers: a program cannot take a person's
deliberate decision. Only a person's own agent may, since it can ask that person. The kernel holds the rule, the
request and the caller at that moment, so it says so in a preview too, where an edge that refused such requests
could not. See [Offer a slice outside the application](/eventmodeling/how-to/offer-a-slice-outside/).

The alternative, an override policy configured on the builder, loses three ways: it cannot read history,
so it cannot express a quota or a role granted through events; it sits outside the boundary, so two
overrides can race past it; and it escapes the command's tests.

## Overrides Are an Input of the Command

The overrides a user ticked are part of the request, like the amount, so they are a component of the
command, accepted by implementing `Overriding`.

- **A request is not a grant.** The kernel weighs it against the rule's level and, for a pre-authorized
  override, against the command's own decision.
- **A request for a rule that is not violated is ignored** and records nothing, so a form may send back
  every ticked box.
- **A command that does not implement `Overriding` overrides nothing.** That is the safe default for
  everything that builds commands without a user in front of it: automations, policies, translators, tests.

The alternative, carrying overrides on the `Tracing`, loses because a tracing continues down a flow, into
translators and automations, and an override must never reach a later step the user did not see. An extra
`execute` parameter would change every execution signature for something only a few commands accept.

## What Gets Recorded, and Where

An execution that goes ahead with violations records them twice, and each record has its own job:

- **In the payload**, as the `List<RuleViolation>` the command records: the rule id, the level in force,
  the disposition, the command's message and the actor's explanation. This is the business fact ("this
  withdrawal was an exception to the overdraft rule"), and the only place free text such as an explanation
  belongs. Only violations that did not block are in it.
- **As tags**, added by the kernel to every event of the append whatever the payload says:

| Disposition | Tags |
|---|---|
| `OVERRIDDEN` | `x-rule-overridden:<rule>` |
| `JUSTIFICATION_PENDING` | `x-rule-overridden:<rule>`, `x-rule-justification-pending:<rule>` |
| `ENFORCEMENT_DEFERRED` | `x-rule-deferred:<rule>` |
| `GUIDELINE_NOT_FOLLOWED` | `x-rule-not-followed:<rule>` |

The tags make violations queryable without knowing any payload: by a decision model counting an actor's
overrides, by a to-do list collecting what is still to be justified, by an auditor. **Who made the
exception** is the `x-actor` tag written on every event anyway, and is deliberately not repeated in the
payload.

`RuleViolation` is an ordinary payload record: its constructor is lenient, as every record stored in an
event must be, and its derived methods carry no `get` or `is` prefix, so a JSON mapper does not write them
into every stored event and then refuse to read them back.

A check may give its message as a `BusinessMessage`: a code and typed arguments that a front end words in the
reader's language, with an English fallback. The recorded violation then holds that message beside the text, so
history is shown in the language of whoever reads it. Personal data in it is encrypted for the person it is
about, and left out of the text. See [Word messages in the reader's language](/eventmodeling/how-to/word-messages-in-the-readers-language/).

## Evaluating Before Executing

`evaluate(command)` runs the command for the bound caller exactly as `execute` would, and stops short of
the append. It answers an outcome (`REJECTED`, `BLOCKED`, `NEEDS_OVERRIDE`, `WOULD_SUCCEED`) and a judgement
per violated rule, each with a verdict a front end lays its widgets out by.

What evaluating deliberately does **not** do:

- **It appends nothing, spends no idempotency key and reports no `CommandExecuted` or `CommandRejected`.**
  A front end may evaluate on every change of a form, and the monitoring record is of what happened, not of
  what was previewed.
- **It promises nothing about the execution that follows.** The facts may change in between, and the
  execution judges every rule again. An evaluation is a preview, not a reservation.
- **It sits beside `execute`, on the application's capabilities.** The code that submits a command is the
  code that previews it. Automations and translators have no user to preview for, and their contexts do
  not carry it.

Because a rejected execution carries the same `Evaluation`, a front end has **one shape to render**,
whether it checked beforehand or just submitted. The cheapest front end skips the preview entirely: it
submits, gets the violations back, shows the checkboxes and submits again.

Over HTTP the preview is the `QUERY` method on the resource a `POST` executes on, with the same body.
`QUERY` is the method for a safe, idempotent request that carries a body, which is exactly what an
evaluation is. `OPTIONS` loses because it describes what a resource supports and is what browsers send as a
CORS preflight; a dry-run flag loses because it makes one method on one URI mean two things.

## Following Up After the Fact

Two levels are enforced after the command: post-justified override and deferred enforcement. Neither needs
machinery beyond the recorded violation. The follow-up is an ordinary slice fed by the tag the kernel
wrote: a read model of what still awaits justification, or a to-do list and an automation that enforces
the rule later.

The command that settles a follow-up names the rule and the event it settles, and the kernel tags every
event of its append with `x-rule-justified:<rule>@<event id>` or `x-rule-enforced:<rule>@<event id>`. That
link is what makes an obligation auditable from outside the domain. The pending tag stays on the original
event for good, since events are never rewritten, and the event that settles it is a domain event nothing
but the domain could otherwise recognise. One tag holds rule and event together because one append may
settle several obligations, and separate rule and event tags would pair every rule with every event.

**Auditing** therefore needs no domain class: the rule tags and link tags on the events, the actor on
every event, the rulebook announced at start, and, for an execution the rules stopped, the judgements on
`CommandRejected`.

## Shapes to Avoid

**Throwing a `BusinessException` for a behavioral rule.** It stops at the first violation, cannot be
overridden, and cannot be relaxed without changing code. If people can do otherwise, it is a rule with an
enforcement level.

**Checking a rule for a request that makes no sense.** "Account does not exist" as a strictly enforced
rule puts a decision in front of the user where there is none.

**Deciding who may override outside the command.** A role check in the HTTP layer cannot count anything,
and it sits outside the consistency boundary.

**Branching on a check.** The kernel's judgement is skipped, and a violation or an override goes
unrecorded.

**Recording violations by hand instead of `ruleViolations()`.** A hand-built list can disagree with the
kernel's judgement, and the audit then says something that did not happen.

**Treating an evaluation as a reservation.** It is a preview; the execution judges again.

## Design Choices

- **One `execute`, not a validator and an executor.** The check only holds inside the consistency boundary
  the execution's decision models pin, so a separate validator would have to be checked again by the
  executor: two copies of every rule, drifting apart. A kernel that can stop short of the append gives the
  preview for free.
- **No override policy on the builder**, for the reasons above.
- **Overrides on the command, not on the `Tracing`**, for the reasons above.
- **`QUERY` for the preview**, not `OPTIONS` or a flag.

## Quick Reference

| | Where | Outcome |
|---|---|---|
| Request that makes no sense | `BusinessException.when(...)` after `decisionModels(...)` | `BusinessException`, `CommandRejected`; evaluation `REJECTED` |
| Behavioral rule | `context.check(rule, violated, message)` | judged after `execute` by its enforcement level |
| Who may override | `.overridableWhen(authorized, whyNot)`, on decision models | `BLOCKS` with a reason, or `OVERRIDE_REQUIRED` / `OVERRIDDEN` |
| What the user asked for | an `Overrides` component, `implements Overriding` | override requests the kernel judges |
| What to record | `context.ruleViolations()` in the payload; rule tags added by the kernel | audit, quota counts, follow-ups |
| Preview | `evaluate(command)`, for the bound caller; HTTP `QUERY` | `Evaluation`, nothing appended |
| Rejected execution | `RuleViolationException` (a `BusinessException`) | carries the same `Evaluation`; HTTP `422` |
| Follow-up | a to-do list or read model on `RuleTags` | justification, deferred enforcement |
| Settling a follow-up | `context.justifies(...)` / `context.enforces(...)` | a link tag, and a `RuleFollowUp` for the payload |
| Rulebook | `builder.businessRules(...)` | announced on `BoundedContextStarting` |
