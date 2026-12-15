# Install, update and uninstall

The plugin runs in Claude Code on a Mac. It needs Node.js and Homebrew; the first run
installs ffmpeg and whisper.cpp with Homebrew and downloads a speech model of about 1.6 GB once.

You also need a Dazzer Brain connected to Claude Code, which is where the business items are saved.
See [dazzer.io](https://dazzer.io).

## Claude Code

### Install

```
/plugin marketplace add tahel-dazzer/dazzer-whatsapp
/plugin install dazzer-whatsapp@dazzer-whatsapp
```

Then say `/whatsapp`. It:

1. installs the speech tools and the bridge's libraries (`bridge/install.sh`),
2. warns you that a linked number can be suspended, and links only on your yes,
3. links your number: a page opens with a QR code; on your phone open WhatsApp, Settings, Linked
   Devices, Link a Device, and scan it,
4. starts the background collector, which keeps running after you close Claude Code,
5. asks which chats to read (the picker at `http://localhost:4599`, open only on your Mac) and which
   days you work.

### Sign-in

Installing signs nobody in. Linking your WhatsApp number is step 3 above, and your Dazzer sign-in
is the one your Claude Code already uses.

### Update

Updates do not arrive on their own unless you turn on auto-update for this marketplace: in Claude
Code run `/plugin`, open **Marketplaces**, choose `dazzer-whatsapp`, and turn on auto-update. To
update by hand:

```
/plugin marketplace update dazzer-whatsapp
```

After an update, say `/whatsapp` once: it re-runs the installer, which points the running collector
at the new code.

### Uninstall

```
/plugin uninstall dazzer-whatsapp@dazzer-whatsapp
```

Then stop the collector and remove your data, if you want it gone:

```
launchctl bootout gui/$(id -u)/io.dazzer.whatsapp
rm ~/Library/LaunchAgents/io.dazzer.whatsapp.plist
rm -rf ~/.dazzer/whatsapp
```

Also remove the linked device on your phone: WhatsApp, Settings, Linked Devices.
