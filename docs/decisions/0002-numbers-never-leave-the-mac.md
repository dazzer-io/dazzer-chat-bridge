---
status: accepted
date: 2026-12-15
---

# Phone numbers never leave the Mac

## Context and Problem Statement

A Dazzer Brain is shared with a team. A phone number or WhatsApp chat id saved there passes to every
other member, and a person's contacts did not agree to that. Several people may also link numbers on
one machine, or re-link a different number into the same folder.

## Considered Options

- **Save messages as they arrive, numbers included.** Simplest, but every member of the team's
  Brain would hold numbers the contacts never agreed to share.
- **Ask the AI to leave numbers out.** No code to keep, but one missed instruction leaks a number.
- **Strip numbers before the AI reads, and block any save that still holds one.** Two guards in
  code that do not depend on the AI following an instruction.

## Decision Outcome

Numbers are stripped before the AI sees a message, blocked at the save, and kept per number.

- The reader names chats and senders and removes numbers from message text. What counts as a
  number is written at the top of `bridge/redact.js` and tested in `tests/numbers.test.mjs`: any
  number with a + and 7 to 15 digits, 7 to 15 digits grouped with spaces, dashes, dots or brackets
  in any country's style (en dashes and slashes too, glued to a word or not), 10 to 15 digits
  written together or 9 starting with 0, and WhatsApp chat ids. Dates, year
  ranges, amounts grouped in thousands and times are left alone.
- A chat's own id in Claude (a whole, well-formed UUID) is left alone too, though its digits and
  dashes can look like a number: about 3 in 10 ids were refused, so a chat's place could not be
  saved. The id is set aside before the search, so a number beside it is still caught. Anything
  only shaped like an id is searched as before.
- A plugin hook denies any save to Dazzer (remember, remember_many, track, hand over, checkpoint)
  whose input holds a phone number or chat id, and tells the AI to use the name. It is on whenever the
  plugin is installed, for every Dazzer save in every project, not only WhatsApp work: a contact's
  number cannot be saved to Dazzer at all while it is installed. It matches a connection whose name
  holds "dazzer", or one named by an id (as Claude's desktop app names connectors), when the tool is
  one of those five; so it can also stop a same-named tool of another connector the app names by
  id. When it cannot read a save it refuses it.
- A folder belongs to the number first linked into it. Linking a different number moves the earlier
  files aside, and the collector refuses to capture into another number's folder.
- Items from chats the owner marks as family, and from contacts Dazzer knows as family, wait on the
  Mac for the owner's approval.
- The repository's git hooks and CI refuse any committed phone number, chat id or personal data
  file. Test numbers are assembled at run time.

## Consequences

- The AI cannot recover a number even when asked; a person who needs one looks on their phone.
- The number pattern is broad, so a long figure in a message can be blocked as a number. The fix is
  to write the figure in words, never to weaken the check.
