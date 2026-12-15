# dazzer-chat-bridge in Claude Code

For Claude Code in a terminal on a Mac. An AI agent installing this for someone follows these steps
in order, and stops where a step says to wait for the person.

## Install

In a terminal on your Mac, run this one command:

```sh
claude plugin marketplace add dazzer-io/dazzer-chat-bridge && claude plugin install dazzer-chat-bridge@dazzer-chat-bridge
```

Then start Claude Code and say `/chat-bridge`. The first run:

1. installs the speech tools and the bridge's libraries (`bridge/install.sh`), and says before it
   starts that it downloads a speech model of about 1.6 GB once,
2. starts the background collector, which keeps running after you close Claude Code.

## Sign in

Read this first: this connects through an unofficial WhatsApp library. WhatsApp's terms do not allow
unofficial clients, so a linked number can be suspended. The skill says so and links only on your
yes. An agent never links without that yes.

Not affiliated with WhatsApp or Meta. Dazzer Chat Bridge is not affiliated with, authorised or
endorsed by WhatsApp or Meta. "WhatsApp" is a trademark of its owner. It is for personal use on your
own account only: it reads, and it never sends a message or marks one read. Unofficial clients may
break WhatsApp's terms, and the account can be restricted or banned. You use it at your own risk.

Linking is your sign-in, and it works like WhatsApp Web:

1. `/chat-bridge` opens a page with a QR code.
2. On your phone open WhatsApp, Settings, Linked Devices, Link a Device, and scan it.
3. Pick which chats to read in the picker at `http://localhost:4599` (open only on your Mac), and
   say which days you work.

Your Dazzer sign-in is the one your Claude Code already uses.

## Update

Updates do not arrive on their own. Update with this command, then say `/chat-bridge` once so the
installer points the running collector at the new code:

```sh
claude plugin marketplace update dazzer-chat-bridge && claude plugin update dazzer-chat-bridge@dazzer-chat-bridge
```

To have them arrive on their own, run `/plugin` in Claude Code, open **Marketplaces**, choose
`dazzer-chat-bridge`, and turn on auto-update.

## Remove

```sh
claude plugin uninstall dazzer-chat-bridge@dazzer-chat-bridge
```

Then stop the collector and remove your data, if you want it gone:

```sh
launchctl bootout gui/$(id -u)/io.dazzer.whatsapp
rm ~/Library/LaunchAgents/io.dazzer.whatsapp.plist
rm -rf ~/.dazzer/whatsapp
```

Also remove the linked device on your phone: WhatsApp, Settings, Linked Devices.
