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
NODE="$(command -v node)"
[ -n "$NODE" ] || { echo "Node.js is not installed. Install it (brew install node) and run this again."; exit 1; }
mkdir -p "$WA_HOME" && chmod 700 "$WA_HOME"

echo "==> Stopping the collector so nothing races the link..."
launchctl bootout "gui/${UID_NUM}/${LABEL}" 2>/dev/null || launchctl unload "$PLIST" 2>/dev/null
pkill -f "(${BRIDGE}|${WA_HOME}/app)/(collector|link)\.js" 2>/dev/null
for _ in $(seq 1 20); do lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
echo "    stopped."

AUTH="$WA_HOME/auth"
BK=""
if [ -d "$AUTH" ]; then
  BK="$WA_HOME/auth.previous-$(date +%Y%m%dT%H%M%S)"
  echo "==> Backing up the current session (kept, never reused)..."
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
    launchctl bootstrap "gui/${UID_NUM}" "$PLIST" 2>/dev/null || launchctl load "$PLIST" 2>/dev/null
    echo "Link did not complete. Your previous connection is restored and capture is running again."
  else
    echo "Link did not complete. Run this again to retry."
  fi
  exit $RC
fi

echo
echo "==> Starting the collector in the background..."
# The job runs through a stable link to the current code, so a plugin update
# (which moves the code) only needs install.sh to re-point it.
ln -sfn "$BRIDGE" "$WA_HOME/app"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${NODE}</string><string>${WA_HOME}/app/collector.js</string></array>
  <key>WorkingDirectory</key><string>${WA_HOME}/app</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>WA_HOME</key><string>${WA_HOME}</string>
    <key>WA_PORT</key><string>${PORT}</string>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${WA_HOME}/launchd.out.log</string>
  <key>StandardErrorPath</key><string>${WA_HOME}/launchd.out.log</string>
</dict>
</plist>
PLIST
launchctl bootout "gui/${UID_NUM}/${LABEL}" 2>/dev/null
launchctl bootstrap "gui/${UID_NUM}" "$PLIST" 2>/dev/null || launchctl load "$PLIST" 2>/dev/null
sleep 2

echo
if curl -s "http://localhost:${PORT}/health" | grep -q "^ok"; then
  echo "Linked, and the collector is up and connected."
else
  echo "Linked. Collector starting, status:"
  curl -s "http://localhost:${PORT}/status" 2>/dev/null || echo "   (starting...)"
fi
echo
echo "Choose chats: http://localhost:${PORT}"
