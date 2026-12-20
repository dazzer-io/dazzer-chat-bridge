#!/bin/bash
# Gives the background collector its own copy of the code, in $WA_HOME/app, and
# the launcher it starts from. Run by link.sh after a link and by install.sh after
# a plugin update.
#
# Why a copy and not a link to the plugin folder: a plugin update replaces that
# folder, and a job pointing into it would die with nothing left to raise the
# alarm, since the collector is what raises alarms. The copy keeps running the
# version it was given until install.sh hands it a new one.
#
# The launcher, run.sh, finds a Node.js 20 or newer each time it starts: the one
# found at link time, then the usual places. If there is none (Node removed or
# moved), it shows a macOS notification, at most once a day, instead of failing
# without a word.
#   bash deploy.sh              copy this folder's code to $WA_HOME/app
set -u
BRIDGE="$(cd "$(dirname "$0")" && pwd)"
WA_HOME="${WA_HOME:-$HOME/.dazzer/whatsapp}"
APP="$WA_HOME/app"
NODE="${WA_NODE:-$(command -v node || true)}"
mkdir -p "$WA_HOME" && chmod 700 "$WA_HOME"

rm -rf "$APP.new"
mkdir -p "$APP.new"
# The code and its installed libraries, nothing else.
cp -R "$BRIDGE"/. "$APP.new"/ || { echo "Could not copy the collector's code to $APP."; rm -rf "$APP.new"; exit 1; }
[ -n "$NODE" ] && printf '%s\n' "$NODE" > "$APP.new/node-path"

cat > "$APP.new/run.sh" <<'RUN'
#!/bin/bash
# Started by the background job. Finds Node.js 20 or newer and runs the collector.
APP="$(cd "$(dirname "$0")" && pwd)"
recorded="$(cat "$APP/node-path" 2>/dev/null)"
# The usual Homebrew places on Apple silicon and Intel Macs (WA_NODE_DIRS overrides, for tests).
for n in "$recorded" "$(command -v node)" $(for d in ${WA_NODE_DIRS:-/opt/homebrew/bin /usr/local/bin}; do echo "$d/node"; done); do
  [ -n "$n" ] && [ -x "$n" ] || continue
  "$n" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null || continue
  exec "$n" "$APP/collector.js"
done
msg="Dazzer Chat Bridge stopped: it needs Node.js 20 or newer, and none was found. Install it, then say /chat-bridge in Claude Code."
echo "$msg" >&2
stamp="${WA_HOME:-$HOME/.dazzer/whatsapp}/no-node-alerted"
if [ ! -f "$stamp" ] || [ -n "$(find "$stamp" -mmin +1440 2>/dev/null)" ]; then
  touch "$stamp"
  "${WA_NOTIFY_BIN:-/usr/bin/osascript}" -e "display notification \"$msg\" with title \"Dazzer Chat Bridge\"" >/dev/null 2>&1
fi
exit 1
RUN
chmod 755 "$APP.new/run.sh"

# Swap in the new copy in one step. A link left by an older version is replaced too.
if [ -L "$APP" ]; then rm -f "$APP"; elif [ -d "$APP" ]; then rm -rf "$APP.old"; mv "$APP" "$APP.old"; fi
mv "$APP.new" "$APP"
rm -rf "$APP.old"
echo "    the collector runs from its own copy of the code, in $APP"
