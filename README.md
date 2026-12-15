<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-dark.svg">
  <img src="https://raw.githubusercontent.com/dazzer-io/.github/main/brand/logo-light.svg" alt="Dazzer" height="48">
</picture>

**The business side of your WhatsApp chats, in Dazzer.**

[![Gates](https://github.com/dazzer-io/dazzer-chat-bridge/actions/workflows/gates.yml/badge.svg)](https://github.com/dazzer-io/dazzer-chat-bridge/actions/workflows/gates.yml)

</div>

Deals, intros and decisions that happen on WhatsApp reach your team's Dazzer, and nothing personal does.

It works like WhatsApp Web, linked to your own number, except it only reads, only the chats you pick, and hands your AI the business items alone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img src="docs/images/flow-light.svg" alt="Your phone links to your Mac like WhatsApp Web. On your Mac, only the chats you picked are read and voice notes become text. Only business items, with people named and no phone numbers, reach your Dazzer.">
</picture>

For people who run business on WhatsApp, use Claude Code on a Mac, and keep their team's memory in a [Dazzer](https://dazzer.io) Brain.

> **Read this before you link.** This connects through an unofficial WhatsApp library. WhatsApp's terms do not allow unofficial clients, so a linked number can be suspended. Link a number only if you accept that risk.
>
> **Not affiliated with WhatsApp or Meta.** Dazzer Chat Bridge is not affiliated with, authorised or endorsed by WhatsApp or Meta. "WhatsApp" is a trademark of its owner. It is for personal use on your own account only: it reads, and it never sends a message or marks one read. Unofficial clients may break WhatsApp's terms, and the account can be restricted or banned. You use it at your own risk.

## What you get: an example

Ask "what came in on WhatsApp?" and your AI saves items like these to your Dazzer, and shows you each one:

```
Saved: Dana Levi (Acme Supplies) confirmed the pilot starts on 3 March.
       Source: "we're good to start the pilot on the 3rd"
Saved: Sam Cohen introduced Northwind's head of operations, call to be set this week.
       Source (voice note, heard not typed): "I'll connect you with their ops lead"
Held for your yes: 1 item from a family chat.
```

## What stays where

| Lives in | What |
|---|---|
| This plugin | The code. Replaced on every update. |
| `~/.dazzer/whatsapp/` on your Mac | Everything personal: the linked session, your chosen chats, captured messages, your settings. |
| Your Dazzer | Business items only, people named, no phone numbers. |

## What it promises

- **It never sends.** There is no send code anywhere in it.
- **Only the chats you pick.** Everything else is never read.
- **Numbers stay on your Mac.** Messages reach your AI with numbers removed, and a hook blocks any save to Dazzer that carries a phone number or chat id.
- **Voice notes stay on your Mac.** They are transcribed locally with whisper.cpp and the audio is deleted.
- **Family stays out.** Items from contacts your Dazzer knows as family wait for your yes.
- **One number per folder.** Linking a different number moves the previous owner's chats aside.

## Quick start

<!-- generated: install -->
In a terminal on your Mac, add the plugin, then start Claude Code on its first run:

```sh
claude plugin marketplace add dazzer-io/dazzer-chat-bridge
claude plugin install dazzer-chat-bridge@dazzer-chat-bridge
claude "/chat-bridge"
```

The first `/chat-bridge` installs the speech tools, links your number by QR code once you say yes,
and asks which chats to read and which days you work. Step by step, with update and removal:
[docs/install/claude-code.md](docs/install/claude-code.md).
<!-- /generated: install -->

## More

- [Install, update and remove](docs/install.md), and the [step-by-step guide for Claude Code](docs/install/claude-code.md)
- [How it works](docs/how-it-works.md)
- [Why it is built this way](docs/decisions/)
- [Security policy](SECURITY.md)

MIT licensed. Made by [Dazzer](https://dazzer.io).
