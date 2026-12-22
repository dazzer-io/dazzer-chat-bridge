# dazzer-chat-bridge in Claude Code

For Claude Code in a terminal on a Mac. An AI agent installing this for someone follows these steps
in order, says what it is about to do before each one, and stops where a step says to wait for the
person.

## Before you start

- A Mac, with Node.js 20 or newer (`node -v`) and [Homebrew](https://brew.sh) (`brew -v`).
- Claude Code, and a Dazzer account (access is by request at [dazzer.io](https://dazzer.io)).
- About 2 GB free: the speech model is about 1.6 GB.
- Your phone, with WhatsApp, in hand for linking.
- Capture runs only while the Mac is on, awake and logged in to your account.

## Sign in

There are two sign-ins: Dazzer, first, here; and WhatsApp, by linking your number, in
[Link your number](#link-your-number), only after you say yes to the risk.

### Connect Dazzer

Business items are saved to your Dazzer through Claude Code's connection to it. If Claude Code
already answers "What does my Dazzer Brain know about me?" from your Brain, skip to [Install](#install).

- **With a Claude account:** in Claude on the web or the desktop app, open **Customize >
  Connectors**, click **+ Add**, then **Add custom connector**. Name it **Dazzer**, give it the
  address `https://graph.dazzer.io/mcp`, click **Add**, then **Connect**, and sign in.
- **Terminal only, no Claude account:** run

  ```sh
  claude mcp add --transport http dazzer --scope user https://graph.dazzer.io/mcp
  ```

  then start Claude Code, type `/mcp`, choose **dazzer** and sign in.

Then ask Claude Code `What does my Dazzer Brain know about me?`. An empty Brain answers that nothing
is recorded yet, which still means you are connected. The full Dazzer guide, with the Dazzer plugin
that adds its reminders: [dazzer-io/dazzer-plugin](https://github.com/dazzer-io/dazzer-plugin/blob/main/docs/install.md#claude-code).

## Install

In a terminal on your Mac:

```sh
claude plugin marketplace add dazzer-io/dazzer-chat-bridge && claude plugin install dazzer-chat-bridge@dazzer-chat-bridge
```

Then start Claude Code and say `/chat-bridge` (Claude Code may list it as
`/dazzer-chat-bridge:chat-bridge`; both work). It walks the first run in this order:

1. checks Dazzer is connected (above) and that the Mac has what it needs,
2. tells you about the 1.6 GB download, then runs `bridge/install.sh`, which installs ffmpeg and
   whisper.cpp with Homebrew, the bridge's libraries, and the speech model (checked against its
   SHA-256). It links nothing and starts nothing,
3. shows you the warning below and waits for your yes. If a guided setup from Dazzer already told you
   the risk in short and you said yes, it does not ask again; the whole text is below.

## Read this, then say yes or no

This connects through an unofficial WhatsApp library. WhatsApp's terms do not allow unofficial
clients, so a linked number can be suspended or banned. Nothing touches your account until you say
yes: your AI records your yes, and the link script refuses to run until it is recorded.

Not affiliated with WhatsApp or Meta. Dazzer Chat Bridge is not affiliated with, authorised or
endorsed by WhatsApp or Meta. "WhatsApp" is a trademark of its owner. It is for personal use on your
own account only: it reads, and it never sends a message or marks one read. Unofficial clients may
break WhatsApp's terms, and the account can be restricted or banned. You use it at your own risk.

The people in the chats you pick are not asked before their messages are captured, transcribed
and read by your AI. You are responsible for having the right to do that where you and they live,
including recording and data-protection law. Pick only chats where that is fine. Messages are kept
once captured, even view-once, disappearing or later deleted ones. While the plugin is installed,
no save to Dazzer from any project can carry a phone number.

What it reads and what leaves your Mac: it reads only the chats you pick. Your AI reads their text,
with phone numbers removed, so that text passes through your AI provider like the rest of your
conversation. Only business items, with people named and no numbers, are saved to your Dazzer. The
full list of what the plugin talks to is in [how it works](../how-it-works.md#what-leaves-your-mac).

## Link your number

Linking works like WhatsApp Web. On your yes, `/chat-bridge`:

1. runs `bridge/link.sh`, which opens a page with a QR code. On your phone open WhatsApp, Settings,
   Linked Devices, Link a Device, and scan it. No second screen? It can use a pairing code instead:
   give your number country code first, digits only (it passes through your AI conversation, so
   prefer the QR code when you can), and enter the code on your phone under Link a Device, "Link
   with phone number instead",
2. starts the background collector once the link succeeds. Only now does `127.0.0.1:4599/status`
   answer. The collector keeps running after Claude Code closes and after a restart. macOS may show
   that a background item was added, and may ask to allow notifications: that is how alerts reach you,
3. opens the chat picker in your browser (only for you: other users of the Mac get a refusal), and
   asks you to pick chats and click Save,
4. asks which of those chats are family, so their items wait for your yes,
5. asks which days you work, so capture can pause on days off,
6. once a chosen chat has a message, reads it and saves the first business item to your Dazzer.

## Update

Updates do not arrive on their own. Update with this command, then say `/chat-bridge` once: it sees
the new plugin folder, runs the installer, and hands the running collector the new code:

```sh
claude plugin marketplace update dazzer-chat-bridge && claude plugin update dazzer-chat-bridge@dazzer-chat-bridge
```

To have them arrive on their own, run `/plugin` in Claude Code, open **Marketplaces**, choose
`dazzer-chat-bridge`, and turn on auto-update. The collector keeps running its own copy of the code until you
next say `/chat-bridge`.

## Remove

Stop the collector, and remove your data, the speech model and, if nothing else uses them, the
tools it installed:

```sh
launchctl bootout gui/$(id -u)/io.dazzer.whatsapp
launchctl enable gui/$(id -u)/io.dazzer.whatsapp
rm ~/Library/LaunchAgents/io.dazzer.whatsapp.plist
rm -rf ~/.dazzer/whatsapp
rm ~/.cache/whisper/ggml-large-v3-turbo.bin
brew uninstall whisper-cpp ffmpeg
```

Also remove the linked device on your phone: WhatsApp, Settings, Linked Devices. Last, remove the
plugin itself:

```sh
claude plugin uninstall dazzer-chat-bridge@dazzer-chat-bridge
```

What was saved to your Dazzer stays there.

## When something is wrong

`/chat-bridge` reads the status for you. The logs are in `~/.dazzer/whatsapp`: `collector.log`,
`launchd.out.log` (a start failure) and `link-debug.log` (the last link attempt).
