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

- The reader names chats and senders and removes numbers from message text.
- A plugin hook denies any save to Dazzer (remember, track, hand over, checkpoint) whose input holds
  a phone number or chat id, and tells the AI to use the name.
- A folder belongs to the number first linked into it. Linking a different number moves the earlier
  files aside, and the collector refuses to capture into another number's folder.
- Items from contacts Dazzer knows as family wait on the Mac for the owner's approval.
- The repository's git hooks and CI refuse any committed phone number, chat id or personal data
  file. Test numbers are assembled at run time.

## Consequences

- The AI cannot recover a number even when asked; a person who needs one looks on their phone.
- The number pattern is broad, so a long figure in a message can be blocked as a number. The fix is
  to write the figure in words, never to weaken the check.
