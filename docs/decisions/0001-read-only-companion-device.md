---
status: accepted
date: 2026-12-15
---

# A read-only companion device on the person's own Mac

## Context and Problem Statement

Business happens on WhatsApp: deals, intros, dates and decisions. People want it in their team's
Dazzer without forwarding messages by hand. WhatsApp's official Business API serves business
numbers talking to customers; it cannot read a person's own chats. The only way to read them is to
link as a companion device, the way WhatsApp Web does, through an unofficial library.

## Decision Outcome

Link as a companion device with Baileys, on the person's own Mac, and never send.

- **Read-only.** No send function is imported anywhere. The collector connects without showing
  as online and sends no read receipts.
- **On the person's Mac, never a server.** The linked session, the messages and the audio stay in
  `~/.dazzer/whatsapp`. Only business items the person's AI writes reach Dazzer.
- **Only the chats the person picks.** Everything else is never captured.
- **Baileys from a fork.** WhatsApp broke QR linking in late July 2026; the fix is pinned from a
  fork until it is merged upstream. Do not move off it without linking a test number first.

## Consequences

- WhatsApp's terms do not allow unofficial clients, so a linked number can be suspended. The README
  says so first, and the skill says so before the first link and links only on the person's yes.
- WhatsApp changes break linking from time to time. The collector alerts rather than failing
  silently, and the person re-links with `/whatsapp`.
