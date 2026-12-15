---
name: chat-bridge
description: Brings the business side of the person's WhatsApp chats into Dazzer. Links their own number, lets them pick chats, transcribes voice notes on their Mac, and saves only business items (never personal lines, never phone numbers). Use when the person says "/chat-bridge", "link WhatsApp", "pick my WhatsApp chats", "what came in on WhatsApp", "process WhatsApp", "WhatsApp status", or when a daily sweep reaches its WhatsApp step. Do NOT use for sending WhatsApp messages (this never sends), for reading chats the person did not pick, or for Slack, email or calls.
---

# Dazzer Chat Bridge

Read-only. Nothing here sends a WhatsApp message. Raw messages and audio stay on
this Mac in `~/.dazzer/whatsapp`; only business items, written in your own
words with the person named, reach Dazzer.

Commands below run from this skill's plugin folder: `BRIDGE="${CLAUDE_PLUGIN_ROOT}/bridge"`.
The first time, and after every plugin update, run `bash "$BRIDGE/install.sh"`. It installs the speech tools and libraries, downloads the speech model once (about 1.6 GB), and re-points a running collector at the new version. Tell the person about the download before starting it. The full install, update and removal steps are in the repository's docs/install/claude-code.md.

## Status

`curl -s localhost:4599/status`. `state` is `open` (capturing), `paused` (a day
off by their setting), `unlinked`, `loggedout`, `loop`, or `owner-mismatch`.
A collector that is not running or not `open`/`paused` is a skip, never a
claim that nothing came in: say which, and offer to link.

## Extract business items (the main job)

1. `node "$BRIDGE/sweep.js" --since-last`. Chats and senders arrive named, with
   every number already removed. Never try to recover a number.
2. Keep only business: a deal, an investment, an intro, a company, Dazzer, a
   date or deadline, a decision, a commitment, a status change on shared work.
   Drop everything personal, and drop anything you are unsure about. The same
   rule runs on every chat; work contacts send personal lines too.
3. Before saving anything from a chat, check whether Dazzer knows that contact
   as family of the person (recall "<contact name>: relationship to <owner>").
   If it says family (a relative, a partner, a cousin), do not save. Hold each
   item with `node "$BRIDGE/pending.js" add '<json {chat, summary, quote, at}>'`
   and show it to the person; save only what they approve, then
   `node "$BRIDGE/pending.js" done <id>`. At the start of every run, list
   `node "$BRIDGE/pending.js" list` and ask about anything still waiting.
4. Save each item to Dazzer: the fact in one plain sentence, the person by name,
   the source as the shortest business quote that supports it. Voice-note items
   are marked as heard, not typed, because names and figures heard from speech
   are less reliable.
5. Never put a phone number or a WhatsApp chat id in a save. A plugin hook blocks
   it; if it fires, rewrite with the name instead of working around it.
6. When the run is done, `node "$BRIDGE/sweep.js" --mark <newest_ts>` with the
   `newest_ts` the read returned, so the next run starts after it.

Validate before finishing: every saved item names a person or company, quotes a
business line, carries no number, and nothing from a family chat was saved
without the person's yes.

## Link, pick chats, set working days

- Link: `bash "$BRIDGE/link.sh"` (QR) or `bash "$BRIDGE/link.sh" --code <number>`.
  If a different number was linked here before, its chats are moved aside, not
  inherited; say so.
- Pick chats: open `http://localhost:4599` (this Mac only).
- Working days: ask whether capture should pause on days off, and which days
  they work. Then `node "$BRIDGE/setup.js" workdays every-day`, `... israel`,
  or `... weekly mon,tue,wed,thu,fri`. Confirm with `node "$BRIDGE/setup.js" show`.

## Before the first link

This connects through an unofficial WhatsApp library, which WhatsApp's terms do
not allow; a linked number can be suspended. Say so before the first link and
link only on the person's yes.

Tell the person, in these words or close to them:

> Dazzer Chat Bridge is not affiliated with, authorised or endorsed by WhatsApp
> or Meta. "WhatsApp" is a trademark of its owner. It is for personal use on
> your own account only: it reads, and it never sends a message or marks one
> read. Unofficial clients may break WhatsApp's terms, and the account can be
> restricted or banned. You use it at your own risk.
