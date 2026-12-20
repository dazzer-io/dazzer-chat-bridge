#!/bin/bash
# Link (or re-link) WhatsApp to this Mac and bring the always-on collector up.
#   bash link.sh                      QR scan (a page opens by itself)
#   bash link.sh --code <your number, country code first, digits only>  pairing code instead
#
# One client at a time, so it:
#   1. stops the collector so nothing races the link (WhatsApp's 440 conflict),
#   2. backs up the current session, never reusing it, and starts clean,
#   3. links, reconnecting through the post-pair 515 until the device is linked,
#   4. writes the background job for THIS machine and starts it.
# On a failed link it restores the previous session, so capture is never left down.
# Read-only throughout: it never sends a WhatsApp message.
#
# The person must have said yes to the account risk first (node setup.js
# accept-risk); without it this prints the warning and changes nothing.
#
# Overrides (used to test a second number without touching a live bridge):
#   WA_HOME   data folder        (default ~/.dazzer/whatsapp)
#   WA_PORT   local panel port   (default 4599)
#   WA_LABEL  background job id  (default io.dazzer.whatsapp)
set -u
BRIDGE="$(cd "$(dirname "$0")" && pwd)"
WA_HOME="${WA_HOME:-$HOME/.dazzer/whatsapp}"
PORT="${WA_PORT:-4599}"
LABEL="${WA_LABEL:-io.dazzer.whatsapp}"
UID_NUM="$(id -u)"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"

# Nothing happens on the account until the person has read the risk and said yes.
# Their yes is recorded by `node setup.js accept-risk`; this checks it before
# stopping, moving or starting anything.
if [ ! -s "$WA_HOME/consent.json" ]; then
  cat <<WARN
Not linked: the person has not said yes to the risk yet. Show them this first:

  This connects through an unofficial WhatsApp library. WhatsApp's terms do not
  allow unofficial clients, so a linked number can be suspended or banned.
  Dazzer Chat Bridge is not affiliated with, authorised or endorsed by WhatsApp
  or Meta. It reads, and it never sends a message or marks one read. Link a
  number only if you accept that risk.

  The AI reads the chats you pick, with numbers removed, so their text passes
  through your AI provider. The people in those chats are not asked; pick only
  chats where that is fine. Messages are kept once captured, even view-once,
  disappearing or later deleted ones.

Only if they say yes: node "$BRIDGE/setup.js" accept-risk, then run link.sh again.
WARN
  exit 3
fi

NODE="$(command -v node)"
[ -n "$NODE" ] || { echo "Node.js is not installed. Install Node.js 20 or newer (brew install node) and run this again."; exit 1; }
"$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || { echo "Node.js $("$NODE" -v) is too old: this needs Node.js 20 or newer (brew upgrade node)."; exit 1; }
mkdir -p "$WA_HOME" && chmod 700 "$WA_HOME"

echo "==> Stopping the collector so nothing races the link..."
launchctl bootout "gui/${UID_NUM}/${LABEL}" 2>/dev/null || launchctl unload "$PLIST" 2>/dev/null
pkill -f "(${BRIDGE}|${WA_HOME}/app)/(collector|link)\.js" 2>/dev/null
for _ in $(seq 1 20); do lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
echo "    stopped."

AUTH="$WA_HOME/auth"
# A folder from before owners were recorded is stamped from the number still linked, before that
# session is moved aside, so its owner keeps their chats and a different number does not get them.
WA_HOME="$WA_HOME" "$NODE" "$BRIDGE/setup.js" stamp-owner >/dev/null 2>&1 || true
if [ -f "$AUTH/creds.json" ] && [ ! -f "$WA_HOME/owner.json" ]; then
  echo "    Note: the number linked here before could not be read, so its chats cannot be matched to it."
  echo "    They are moved aside (kept in this folder, not deleted), and you are asked for the yes again."
fi
BK=""
if [ -d "$AUTH" ]; then
  BK="$WA_HOME/auth.previous-$(date +%Y%m%dT%H%M%S)"
  echo "==> Backing up the current session (restored if this link fails)..."
  mv "$AUTH" "$BK"
fi
mkdir -p "$AUTH"

echo
if [ "${1:-}" = "--code" ]; then
  echo "==> Linking with a pairing code. On your phone: WhatsApp, Settings,"
  echo "    Linked Devices, Link a Device, \"Link with phone number instead\"."
else
  echo "==> Linking. A page with a QR opens in your browser. On your phone:"
  echo "    WhatsApp, Settings, Linked Devices, Link a Device, then scan it."
fi
echo
WA_HOME="$WA_HOME" WA_PORT="$PORT" "$NODE" "$BRIDGE/link.js" "$@"
RC=$?

if [ $RC -ne 0 ]; then
  echo
  if [ -n "$BK" ] && "$NODE" -e 'const c=require(process.argv[1]+"/creds.json"); process.exit(c.account && c.me ? 0 : 1)' "$BK" 2>/dev/null; then
    mv "$AUTH" "$WA_HOME/auth.failedlink-$(date +%Y%m%dT%H%M%S)"
    mv "$BK" "$AUTH"
    launchctl enable "gui/${UID_NUM}/${LABEL}" 2>/dev/null || true
    launchctl bootstrap "gui/${UID_NUM}" "$PLIST" 2>/dev/null || launchctl load "$PLIST" 2>/dev/null
    echo "Link did not complete. Your previous connection is restored and capture is running again."
  else
    echo "Link did not complete. Run this again to retry."
  fi
  exit $RC
fi

echo
# The link worked, so older sessions are no longer needed. Their keys are deleted,
# never left on disk; the one just replaced goes too.
for old in "$WA_HOME"/auth.previous-* "$WA_HOME"/auth.failedlink-*; do
  [ -e "$old" ] && rm -rf "$old"
done

if [ ! -s "$WA_HOME/consent.json" ]; then
  cat <<AGAIN
A different number was linked, so the previous chats were moved aside and the yes to the risk
went with them. Nothing is captured until this person says yes. Show them the risk again:

  This connects through an unofficial WhatsApp library. WhatsApp's terms do not
  allow unofficial clients, so a linked number can be suspended or banned.
  Dazzer Chat Bridge is not affiliated with, authorised or endorsed by WhatsApp
  or Meta. It reads, and it never sends a message or marks one read.

Only if they say yes: node "$BRIDGE/setup.js" accept-risk. The collector starts now and waits for it.
AGAIN
fi
echo "==> Starting the collector in the background..."
WA_HOME="$WA_HOME" WA_NODE="$NODE" bash "$BRIDGE/deploy.sh" || exit 1
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>${WA_HOME}/app/run.sh</string></array>
  <key>WorkingDirectory</key><string>${WA_HOME}/app</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>WA_HOME</key><string>${WA_HOME}</string>
    <key>WA_PORT</key><string>${PORT}</string>
    <key>PATH</key><string>$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardOutPath</key><string>${WA_HOME}/launchd.out.log</string>
  <key>StandardErrorPath</key><string>${WA_HOME}/launchd.out.log</string>
</dict>
</plist>
PLIST
launchctl bootout "gui/${UID_NUM}/${LABEL}" 2>/dev/null
launchctl enable "gui/${UID_NUM}/${LABEL}" 2>/dev/null || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST" 2>/dev/null || launchctl load "$PLIST" 2>/dev/null

echo
# The port is shared by every user of this Mac: trust its answers only once it proves it holds this
# user's secret, so another user's collector cannot read as "connected". The collector takes a few
# seconds to start (it loads the session and asks WhatsApp for its version), so wait up to 30.
# open-panel.js --check exits 1 while nothing answers, 3 when something answers without the proof.
check=1
for _ in $(seq 1 30); do
  WA_HOME="$WA_HOME" WA_PORT="$PORT" "$NODE" "$BRIDGE/open-panel.js" --check >/dev/null 2>&1; check=$?
  [ "$check" = 0 ] || [ "$check" = 3 ] && break
  sleep 1
done
if [ "$check" = 3 ]; then
  echo "Linked, but port ${PORT} is held by another program or another Mac user's collector, so your"
  echo "chat picker cannot open there. Give yours its own port: set WA_PORT (for example 4600) and link again."
elif [ "$check" != 0 ]; then
  echo "Linked. The collector is still starting. Check again in a minute with:"
  echo "  WA_HOME=\"$WA_HOME\" WA_PORT=${PORT} node \"$BRIDGE/open-panel.js\" --check"
elif curl -s "http://127.0.0.1:${PORT}/health" | grep -q "^ok"; then
  echo "Linked, and the collector is up and connected."
else
  echo "Linked. Collector starting, status:"
  curl -s "http://127.0.0.1:${PORT}/status" 2>/dev/null || echo "   (starting...)"
fi
echo
echo "Choose chats: node \"$BRIDGE/open-panel.js\" (opens the picker in your browser)"
