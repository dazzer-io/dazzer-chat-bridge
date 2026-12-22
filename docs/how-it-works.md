# How it works

## The pieces

| Piece | What it does |
|---|---|
| `bridge/install.sh` | Installs the speech tools, the libraries and the speech model (from a fixed revision, checked against its SHA-256). Starts nothing; after an update it hands a running collector the new code. |
| `bridge/link.sh`, `bridge/link.js` | Links your number as a companion device, by QR code or a pairing code, then starts the collector. Refuses to run until your yes to the account risk is recorded (`setup.js accept-risk`, or `early-yes.js` when a guided setup told you the risk in short and you said yes at its start). One client at a time: it stops the collector first, keeps the previous session aside, restores it if the link fails, and deletes it once the new link works. |
| `bridge/deploy.sh` | Gives the collector its own copy of the code in `~/.dazzer/whatsapp/app`, so a plugin update cannot pull it out from under the running job, and a launcher that finds Node.js 20 or newer each time and notifies you if there is none. |
| `bridge/collector.js` | Always on, under launchd as `io.dazzer.whatsapp`. Captures the chosen chats into `~/.dazzer/whatsapp/msgs.jsonl`, serves the chat picker and `/status` on `127.0.0.1:4599`. |
| `bridge/panel.js` | Who may talk to `127.0.0.1:4599`: only requests naming this Mac as their host, from no web page or the page itself, and, for the chat list or any change, carrying the owner's secret. |
| `bridge/open-panel.js` | Opens the chat picker for this Mac user, after the collector on the port proves it holds their secret. |
| `bridge/link-page.js` | The live QR page while linking: opened only once this run serves it, readable only with this run's secret. |
| `bridge/watch.js` | One id per chat, the alerts' timing, the day-off gap report and the backfill budget. |
| `bridge/transcribe.js` | Turns voice notes into text with ffmpeg and whisper.cpp on your Mac. One at a time; the audio is deleted after each attempt. A note that cannot be transcribed is still logged as a placeholder, so it never vanishes. |
| `bridge/sweep.js` | Prints what was captured since the last run, grouped by chat, with names and no numbers. `--coverage` lists chosen chats that look active but saved nothing, and chats chosen by a private id whose phone id is not known yet. |
| `bridge/pending.js` | Holds items from family chats until you approve them. It reads each item from a file, never from a command line. |
| `bridge/setup.js`, `bridge/workdays.js` | Your settings: which days you work (`every-day`, `weekly mon,tue,...`, or `israel`: Sunday to Thursday, minus Israeli office-closed days), which chats are family, an alerts command, and your recorded yes to the risk. A change takes effect within a minute, with no restart. |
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
  was holding back. No message from any chat for 90 minutes between 9:00 and 21:00, counted from
  9:00 at the earliest: you get an alert, at most every 3 hours.
- On a day off, it disconnects without logging out and catches up on the next working day.

## Status

`curl -s 127.0.0.1:4599/status` returns the state: `open`, `paused` (a day off), `connecting`,
`reconnecting`, `loop`, `linking`, `unlinked`, `loggedout`, `owner-mismatch` or `needs-consent` (a
different number was linked and has not said yes to the account risk; nothing is captured until it does). `/health` answers
`ok` only when linked and connected, or paused on purpose. Nothing answers before the first link:
the collector starts when the link succeeds.

The page refuses any request that does not name this Mac as its host (which stops a DNS-rebinding
page) or that comes from another website. The port is shared by every user of the Mac, so the chat
list, saving chosen chats and asking for history all need the owner's secret, a fresh token each run
in `~/.dazzer/whatsapp/panel-token`, readable only by you. `bridge/open-panel.js` first asks the
collector on the port to prove it holds that secret (an HMAC of a fresh nonce, at `/whoami`), then
opens the picker with it; the browser keeps it as a cookie no script can read, and the page never
contains it. A script of your own sends it as the `X-Bridge-Token` header. While linking, the QR page
works the same way with a secret of its own, and opens in the browser only when this run is serving
it; on a taken port the code is shown in the terminal instead.

## What stays on your Mac

- The linked session, chosen chats, captured messages, settings and family list, in
  `~/.dazzer/whatsapp`. Voice-note audio lives only in a private temporary folder while it is
  transcribed.
- The name and last-active time of every chat WhatsApp tells the Mac about, so the picker can list
  them. Messages are kept only from chosen chats.
- The message log grows as messages arrive; it is read whole at each sweep. Remove it with the data
  folder.
- What is captured stays until you remove it, even where WhatsApp would not keep it: a view-once
  voice note or photo caption, a message in a disappearing-messages chat, and a message later
  deleted for everyone. Pick chats with that in mind.

## What leaves your Mac

| To | What | When |
| --- | --- | --- |
| WhatsApp | The linked-device connection, as WhatsApp Web makes it. No message, read receipt or online status; the protocol's delivery acknowledgements, history requests to your own phone, and a request to resend a voice note whose download failed. | While linked |
| `web.whatsapp.com`, `raw.githubusercontent.com` | A check of the current WhatsApp Web client version | At start and when WhatsApp refuses an old one |
| Your AI provider | The chosen chats' text, numbers removed, as your AI reads it | Each time you ask what came in |
| Your Dazzer | The business items your AI saves | Each time it saves |
| Homebrew, npm, Hugging Face | The tools, libraries and speech model being downloaded | At install and update |
| `hebcal.com` | A request for the Israeli holiday list | Only in the `israel` working-days setting, once a year |
| The program you name | Each alert's text | Only if you set an alerts command |

## What reaches Dazzer

Your AI reads the sweep, keeps business items only (a deal, an intro, a company, a date, a decision,
a commitment, a change on shared work), names people instead of numbers, and quotes the shortest
business line as the source. Voice-note items are marked as heard, not typed.
