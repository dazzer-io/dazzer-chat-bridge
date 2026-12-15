# How it works

## The pieces

| Piece | What it does |
|---|---|
| `bridge/link.sh`, `bridge/link.js` | Links your number as a companion device, by QR code or a pairing code, then starts the collector. One client at a time: it stops the collector first, keeps the previous session aside, and restores it if the link fails. |
| `bridge/collector.js` | Always on, under launchd as `io.dazzer.whatsapp`. Captures the chosen chats into `~/.dazzer/whatsapp/msgs.jsonl`, serves the chat picker and `/status` on `localhost:4599`. |
| `bridge/transcribe.js` | Turns voice notes into text with ffmpeg and whisper.cpp on your Mac. One at a time; the audio is deleted after each attempt. A note that cannot be transcribed is still logged as a placeholder, so it never vanishes. |
| `bridge/sweep.js` | Prints what was captured since the last run, grouped by chat, with names and no numbers. `--coverage` lists chosen chats that look active but saved nothing. |
| `bridge/pending.js` | Holds items from family chats until you approve them. |
| `bridge/setup.js`, `bridge/workdays.js` | Your settings, including which days you work: `every-day`, `weekly mon,tue,...`, or `israel` (Sunday to Thursday, minus Israeli office-closed days). |
| `hooks/no-numbers.mjs` | Blocks any save to Dazzer that carries a phone number or a WhatsApp chat id. |
| `skills/chat-bridge/SKILL.md` | Tells your AI how to link, pick chats, and pull out business items. |

## Staying connected

- WhatsApp asks a newly linked device to restart (close 515); the collector reconnects at once.
- Other drops back off up to a minute. More than 12 reconnects in 2 minutes is a loop: the collector
  stops, alerts you, and waits 5 minutes.
- A stale client version is refused (close 405); the collector fetches the current WhatsApp Web
  version and tries again.
- Down for 30 minutes after having worked: you get an alert.
- Connected but silent for 20 minutes: the collector reconnects, which pulls in anything WhatsApp
  was holding back. Nothing captured for 90 minutes in the day: you get an alert.
- On a day off, it disconnects without logging out and catches up on the next working day.

## Status

`curl -s localhost:4599/status` returns the state: `open`, `paused` (a day off), `reconnecting`,
`loop`, `unlinked`, `loggedout` or `owner-mismatch`. `/health` answers `ok` only when linked and
connected, or paused on purpose.

## What reaches Dazzer

Your AI reads the sweep, keeps business items only (a deal, an intro, a company, a date, a decision,
a commitment, a change on shared work), names people instead of numbers, and quotes the shortest
business line as the source. Voice-note items are marked as heard, not typed.
