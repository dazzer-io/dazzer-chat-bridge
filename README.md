<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-dark.svg">
  <img src="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-light.svg" alt="Dazzer" height="48">
</picture>

**The business side of your WhatsApp chats, in Dazzer.**

[![Gates](https://github.com/dazzer-io/dazzer-chat-bridge/actions/workflows/gates.yml/badge.svg)](https://github.com/dazzer-io/dazzer-chat-bridge/actions/workflows/gates.yml)

</div>

Deals, intros and decisions that happen on WhatsApp reach your Dazzer, and the personal lines around them stay out of it.

It works like WhatsApp Web, linked to your own number, except it only reads, and only the chats you pick. Your AI reads the chats you pick, with phone numbers removed, and saves the business items alone to your Dazzer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img src="docs/images/flow-light.svg" alt="Your phone links to your Mac like WhatsApp Web. On your Mac, only the chats you picked are read and voice notes become text. Your AI reads those chats with numbers removed, and only business items, with people named and no phone numbers, reach your Dazzer.">
</picture>

For people who run business on WhatsApp, use Claude Code on a Mac, and keep their memory in a [Dazzer](https://dazzer.io) Brain. It is for personal use: each person links their own number on their own Mac.

> **Read this before you link.** This connects through an unofficial WhatsApp library. WhatsApp's terms do not allow unofficial clients, so a linked number can be suspended. Link a number only if you accept that risk.
>
> **Not affiliated with WhatsApp or Meta.** Dazzer Chat Bridge is not affiliated with, authorised or endorsed by WhatsApp or Meta. "WhatsApp" is a trademark of its owner. It is for personal use on your own account only: it reads, and it never sends a message or marks one read. Unofficial clients may break WhatsApp's terms, and the account can be restricted or banned. You use it at your own risk.
>
> **The people in your chats are not asked.** The people in the chats you pick are not asked before their messages are captured, transcribed and read by your AI. You are responsible for having the right to do that where you and they live, including recording and data-protection law. Pick only chats where that is fine.

## What you get: an example

Capture starts when you pick your chats: messages that arrive after that are kept, so the first item comes with the next new message. Then ask "what came in on WhatsApp?" and your AI saves items like these to your Dazzer, and shows you each one:

```
Saved: Dana Levi (Acme Supplies) confirmed the pilot starts on 3 March.
       Source: "we're good to start the pilot on the 3rd"
Saved: Sam Cohen introduced Northwind's head of operations, call to be set this week.
       Source (voice note, heard not typed): "I'll connect you with their ops lead"
Held for your yes: 1 item from a chat you marked as family.
```

## What stays where

| Lives in | What |
|---|---|
| This plugin | The code. Replaced on every update. |
| `~/.dazzer/whatsapp/` on your Mac | Everything personal: the linked session, your chosen chats, captured messages, your settings. |
| Your AI's conversation | The text of the chats you pick, with phone numbers removed, while your AI reads it. It goes to your AI provider like the rest of the conversation. |
| Your Dazzer | Business items only, people named, no phone numbers. |

## What it promises

Each promise is held by a test in [`tests/`](tests/), named after it.

- **It never sends a message.** No code in it sends, marks read, shows you online or typing, or
  changes a chat, a group or your profile (`never-sends`). Like WhatsApp Web, the link itself still
  exchanges protocol traffic with WhatsApp: delivery acknowledgements, history requests to your own
  phone, and a request to resend a voice note whose download failed.
- **Only the chats you pick are captured.** WhatsApp tells your Mac every chat's name and when it was
  last active, so the picker can list them; that list stays on your Mac. Only messages from the chats
  you pick are kept.
- **Your AI reads the chats you pick, and saves only business items.** It reads them with numbers
  removed, so their text passes through your AI provider; it saves only business items to Dazzer
  (`promise`, which records exactly what your AI is handed).
- **Numbers stay on your Mac.** Phone numbers in US, UK, European and Israeli formats, landlines
  included, written with spaces, dashes, dots or brackets, and WhatsApp chat ids, are removed before
  your AI reads anything, and a hook blocks any save to Dazzer that carries one (`numbers`,
  `save-guard`). Dates, amounts and times are left alone. Any unbroken figure of 10 or more digits
  is hidden; one of 8 or 9 digits is hidden when it stands on its own, and a 9-digit one starting
  with 0 is hidden always.
- **Voice notes stay on your Mac.** They are transcribed locally with whisper.cpp and the audio is
  deleted.
- **Items from family wait for your yes.** Chats you mark as family, and contacts your Dazzer already
  knows as family, never reach Dazzer without your yes. A new Dazzer knows no family, so the first
  run asks you which chats are. Those chats are recorded by id and marked `hold_for_yes` in what
  your AI reads; your AI holds their items and asks you (`second-review`, `cold-read`).
- **The control page answers only your Mac.** No website you visit can read it or change your chosen
  chats (`panel`).
- **Nothing touches your account before your yes.** Your AI shows you the risk and records your yes;
  the link script refuses to start until that yes is recorded (`first-run`).
- **One number per folder.** Linking a different number moves the previous owner's chats aside
  (`safety`).

## Quick start

<!-- generated: install -->
In a terminal on your Mac, add the plugin, then start Claude Code on its first run:

```sh
claude plugin marketplace add dazzer-io/dazzer-chat-bridge
claude plugin install dazzer-chat-bridge@dazzer-chat-bridge
claude "/chat-bridge"
```

You need a Dazzer account (access is by request at dazzer.io), connected to Claude Code. The first `/chat-bridge` checks that, installs the
speech tools, links your number by QR code once you say yes, and asks which chats to read and
which days you work. Step by step, with connecting Dazzer, update and removal:
[docs/install/claude-code.md](docs/install/claude-code.md).
<!-- /generated: install -->

## Contributing

Issues are welcome; security problems go to the [security policy](SECURITY.md) instead. Pull
requests follow the [organisation's contributing guide](https://github.com/dazzer-io/.github/blob/main/CONTRIBUTING.md).
A pull request from a fork shows the leak check red with "no key": GitHub hands no secret to a
fork, and that check needs one. That is expected. A maintainer reads the change and runs the
checks again from a branch of this repository before it can merge.

## More

- [Install, update and remove](docs/install.md), and the [step-by-step guide for Claude Code](docs/install/claude-code.md)
- [How it works](docs/how-it-works.md)
- [Why it is built this way](docs/decisions/)
- [Security policy](SECURITY.md)

MIT licensed. Made by [Dazzer](https://dazzer.io).
