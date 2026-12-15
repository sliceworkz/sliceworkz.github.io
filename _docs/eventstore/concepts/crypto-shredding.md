---
title: "Crypto-shredding"
description: "Why the store erases personal data by destroying keys instead of rewriting events, how the design is put together, what it guarantees and what it deliberately leaves to you."
library: eventstore
kind: concept
order: 4
related:
  - /eventstore/how-to/erase-personal-data/
  - /eventstore/how-to/back-up-and-restore-postgresql/
  - /eventstore/how-to/import-and-migrate-events/
---

An event store keeps every fact forever and never changes one. Data protection law gives a person the right to have
their data erased. Crypto-shredding reconciles the two: personal data is stored encrypted, each person's data under a
key of its own, and erasing the person means destroying the key. The events stay exactly as they were written; what
they hold about that person can no longer be read by anyone.

This page explains why the library works this way, the parts of the design and the choices behind them, and the
limits. The code (declaring `Shreddable` fields, configuring a key store, erasing, auditing) is in
[Erase personal data](/eventstore/how-to/erase-personal-data/).

## Why destroy keys instead of deleting data

The direct approach would be to delete or overwrite personal data where it lies: an `UPDATE` that nulls a column,
or a side table of plaintext that is deleted on request. Both fail in the same place. A database keeps more copies of a
row than the row: the write-ahead log, every replica, every backup. An `UPDATE` changes the live row and none of the
others. A backup restored next year brings the data back.

Encryption under a per-person key changes what has to be destroyed. Every copy of an event, wherever it is, holds the
same ciphertext. Destroy the one key, and every copy becomes unreadable at once, including the ones in backups you
cannot reach. Nothing in the events table is written, so the log stays append-only, there are no dead rows for VACUUM,
and a stored event's bytes never change.

## The parts

### `Shreddable<T>`: personal data is a type

A record component that holds personal data is declared `Shreddable<T>`, bound to the person it is about:

```java
record TransferMade (
        String transferId, Money amount,
        String fromCustomerId,                 // pseudonymous: stays readable
        Shreddable<PartyDetails> from,         // the payer's data, under the payer's key
        Shreddable<PartyDetails> to            // the payee's data, under the payee's key
) implements PaymentEvent { }
```

On append, each `Shreddable` is sealed under its person's key and stored as an envelope inside the ordinary JSON
payload. On read it is opened again. The rest of the payload is untouched.

Wrapping the value in a type, rather than marking the field with an annotation, was a deliberate choice:

- **One event can hold data about several people**, each under their own key. A per-field annotation or a per-event key
  cannot express that.
- **It works anywhere in the payload**: nested records, list elements, map values. The alternative, annotating fields
  and splitting them into a second document, needs a merge on every read, and a merge that replaces JSON arrays whole
  drops the non-personal fields of partly personal list elements on ordinary reads.
- **The compiler sees it.** Code that reads the value has to handle the case where it is gone.

### Three states, never null

A `Shreddable` is one of three records:

| State | Meaning |
|---|---|
| `Present` | the value, readable |
| `Shredded` | the key was destroyed; the value is gone for good |
| `Withheld` | the value exists, but this reader may not read it |

A shredded value is never `null`. A record whose constructor rejects nulls still builds after the data is erased, so
erasure never turns an event into one that cannot be read. "Erased" cannot be confused with "never had a value", and a
`Shreddable<Integer>` reads as shredded rather than as `0`. Because `Shreddable` is a sealed interface, adding a state
breaks every exhaustive `switch` at compile time, so every place that renders a value has to decide what a missing one
looks like.

### Data subjects and categories

Keys are held per `DataSubject`: a type, an id and a category, such as `customer`, `alice-42`, `default`. Two
consequences follow from that shape:

- **The subject id is stored in the clear** in every envelope and survives erasure, so it must not itself be personal
  data. Use a customer number, never an email address. The same goes for tags: they are never encrypted.
- **A category is the unit of erasure.** "Erase the marketing data, keep the financial records the law says to keep"
  is two categories, chosen when the event is written. A value sealed under one category cannot be moved to another
  later without rewriting the event, which the store never does.

There are two erasure calls, kept apart on purpose:

- `erase(type, id, reason)` erases the person: every category. It takes no category, so it cannot be narrowed by
  accident. This is what a request to be forgotten asks for.
- `eraseCategory(subject, reason)` erases one category of one subject.

If one call did both, the category in its argument would either be ignored (erasing financial data the law requires
you to keep) or refused (so a subject read off a `Shredded` value could not be passed straight in). Two shapes keep the
two erasures apart at compile time.

### The key store and the codec

There are two seams, and you pick how much to replace:

- **`ShreddingKeyStore`** holds the keys only. The shipped codec, AES-256-GCM, does the encryption. Shipped key stores
  keep the keys in memory, in files beside a file-backed store, or in a table in the PostgreSQL database. Implement this
  one to keep keys in Vault, a KMS or an HSM while the library encrypts.
- **`ShreddingCodec`** does the encryption too. Implement this one when key material must never enter the JVM.

The codec is configured on the storage builder and travels with the storage, so every store built on the storage uses
it. A store without a codec refuses to open a stream whose event types declare a `Shreddable`, before anything is read
or written. Storing personal data in the clear because the configuration was forgotten is not a possible outcome.

The algorithm is recorded in every sealed value, so a store can change algorithm for new events while old ones keep
decrypting with the one they were written with.

### The audit

Since the events are never rewritten, they record nothing about an erasure. The key store is the whole account of
it. `ShreddingAudit` reports which subjects hold protected data, how much per category, and which erasures happened,
when and why, without ever returning key material. That separation is why it is an interface of its own: a reporting
role can be given the audit without being able to read a single protected value. On PostgreSQL the audit's statements
never name the key column at all, so a database role granted every column except the key material can run it.

Queries on the audit are always limited (500 rows by default). A store that has run for years holds a row per subject
per category, and shredded rows are never pruned, so an accidental full listing is not offered.

## The guarantees

**A stored event never changes.** Erasure only touches keys (and, with detached values, deletes ciphertext; see below).

**"Erased" means erased, and nothing else does.** This is the rule the rest depends on. A key store that is down, or
a key id the store has never held, throws a `ShreddingException`; it is never reported as `Shredded`. The reason is
projections. They are bookmarked and at-least-once: a value wrongly reported as erased during a key store outage would
be written into a read model as erased, and the projector would never come back to it. An exception fails the
projector's run instead, with nothing bookmarked, so the same events are read again once the key store answers. A key id the store never held almost always means misconfiguration (the wrong directory,
the wrong table prefix, events imported without their keys), and reporting that as erased would erase a whole store
by mistake.

The cost of this rule is that the rows of shredded keys must stay: they are what lets the store answer "erased" rather
than "unknown". They are never pruned.

**A key is stored before the event sealed under it.** The key is minted and made durable first, on its own connection,
and the append comes second. A failed append leaves a key with no event, which is harmless. The other order could
leave an event whose key was never stored.

**Rotation applies forward only.** A subject erased and then written to again gets a fresh key; what was sealed under
the old key stays sealed under it. There is no re-sealing of old events under a new key, because that would mean
rewriting stored events, which is exactly what this design avoids. What can be rotated freely is a key-encrypting key
inside your own key store or codec, since that never touches the events.

## Readers that may not read

Access to a protected value is the ability to resolve its key, so who may read what is decided on the key seams. A
reader that may not resolve a key gets `Withheld`: the read completes, the projector advances, and everything it may
read is still projected. Reporting such a value as `Shredded` would tell a reporting service that data was erased
when it was not; throwing would stop a projector that is merely not entitled, forever.

There are three ways to limit a reader, from an in-process policy to a hard boundary:

- a codec that withholds every value, for a service that needs the events and none of the personal data;
- a codec restricted to some categories, for a service that reads names but never addresses;
- a key store that refuses keys, such as a KMS policy per service, or on PostgreSQL a role without the privilege to
  read the key column, which the key store recognises and reports as withheld.

The first two are boundaries the deployment declares for itself: the process still holds the codec. The third is a
security boundary.

## Where the ciphertext lives

By default the sealed envelope sits inside the event payload. A storage can instead be set to keep it beside the event
(`ShreddableValuePlacement.DETACHED`), with only a reference in the payload. Erasing then destroys the keys **and**
deletes the values. That is for a deployment that wants the data gone, not only unreadable.

- The values stay encrypted under the same keys, so everything above holds unchanged, and copies already in the WAL,
  on replicas and in backups are still covered by the destroyed key.
- Keys are destroyed first, values deleted second. The two cannot share a transaction (the keys may not live in the
  database), and if the second step fails, what remains is ciphertext nobody can decrypt. Repeating the erasure finishes
  the deletion.
- The setting decides writes only. A storage switched from one placement to the other reads both kinds of event and
  rewrites nothing.
- It costs on read: on PostgreSQL a 500-event page with two sealed values per event went from about 5.3 to 8.8 ms in a
  Testcontainers measurement on a developer machine, mostly from rewriting each payload to put the value back in place.
  Appends did not change measurably.

## What erasure does not reach

Crypto-shredding reaches every copy of an event. It does not reach copies of the *data* that your code made:

- **Read models.** A projection that wrote a name into a table keeps it. Erasure notifies nothing, and projectors hold
  bookmarks so they never re-read old events. Either keep personal data out of read models, or rebuild the affected
  ones after an erasure; a rebuild reads the values as shredded.
- **Caches, search indexes, logs, downstream systems** that received the plaintext.
- **Plain fields, tags and subject ids.** Only `Shreddable` values are sealed.

An event whose field was a plain value when it was written cannot be read as a `Shreddable` afterwards: the stored
value is bare, and nothing says whose data it is. Guessing a subject would leave old data unprotected and impossible to
erase, so the read fails and names the two ways out: migrate the events with the importer, or read the old shape
through a legacy class and an upcaster.

Raw reads, exports and the importer never decrypt. They copy the envelope as stored, which is what lets an import run
without keys or domain classes. It also means that moving a store means moving its keys; see
[Back up and restore PostgreSQL](/eventstore/how-to/back-up-and-restore-postgresql/#4-copy-the-shredding-keys).

## On post-quantum cryptography

The design uses no public-key cryptography, so quantum attacks on RSA and elliptic curves have nothing to target here.
Grover's algorithm leaves AES-256 at about 128 bits of effective security. And the threat crypto-shredding answers, a
backup read after the key is destroyed, has no computational shortcut at all: a destroyed key cannot be recovered. The
question only comes up inside a codec of your own that wraps data keys with RSA or elliptic-curve encryption, which is
the decision the codec seam leaves to you.

## Summary

- Personal data is a `Shreddable<T>` value, sealed under a key per data subject and category.
- Erasing destroys keys. Every copy of every event becomes unreadable at once, and no event is rewritten.
- `Present`, `Shredded` and `Withheld` are three different answers; an outage is an exception, never "erased".
- The key store is the record of what was erased, and the audit reports it without key material.
- Read models, caches and anything else holding plaintext are yours to clear.
