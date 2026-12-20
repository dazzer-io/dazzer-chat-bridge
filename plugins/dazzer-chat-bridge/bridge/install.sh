#!/bin/bash
# One-time setup on this Mac, and re-run after a plugin update. Safe to repeat.
#   1. checks for Node.js 20 or newer and Homebrew, and installs ffmpeg and
#      whisper.cpp with Homebrew if missing,
#   2. installs the bridge's own libraries,
#   3. downloads the speech model (about 1.6 GB, once) to ~/.cache/whisper, from a
#      fixed revision, and checks its SHA-256 before using it,
#   4. if a collector is already running, hands it this version of the code.
# Never links WhatsApp and never starts a collector that was not running: linking
# (and the first start) is link.sh. Never sends anything.
set -u
BRIDGE="$(cd "$(dirname "$0")" && pwd)"
WA_HOME="${WA_HOME:-$HOME/.dazzer/whatsapp}"
LABEL="${WA_LABEL:-io.dazzer.whatsapp}"
MODEL="${WA_WHISPER_MODEL:-$HOME/.cache/whisper/ggml-large-v3-turbo.bin}"
# Pinned: one revision of the model repository and the file's SHA-256 at it.
MODEL_REV="5359861c739e955e79d9a303bcbc70fb988958b1"
MODEL_SHA256="1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/${MODEL_REV}/ggml-large-v3-turbo.bin"
ok=1

command -v node >/dev/null || { echo "Node.js is missing. Install Node.js 20 or newer (brew install node), then run this again."; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' \
  || { echo "Node.js $(node -v) is too old. This needs Node.js 20 or newer (brew upgrade node), then run this again."; exit 1; }
if ! command -v brew >/dev/null; then
  echo "Homebrew is missing, so ffmpeg and whisper.cpp cannot be installed for you. Get it at https://brew.sh, then run this again."; exit 1
fi
for f in ffmpeg whisper-cpp; do
  brew list --formula "$f" >/dev/null 2>&1 || { echo "==> Installing $f..."; brew install "$f" || ok=0; }
done

echo "==> Installing the bridge's libraries..."
npm ci --prefix "$BRIDGE" --no-audit --no-fund --loglevel=error || ok=0

sha() { shasum -a 256 "$1" | awk '{print $1}'; }
# A model the person chose with WA_WHISPER_MODEL is theirs: used as it is, never checked or replaced.
CUSTOM_MODEL=0; [ -n "${WA_WHISPER_MODEL:-}" ] && CUSTOM_MODEL=1
if [ "$CUSTOM_MODEL" = 1 ]; then
  [ -s "$MODEL" ] || { echo "    WA_WHISPER_MODEL points at $MODEL, which is missing."; ok=0; }
elif [ -s "$MODEL" ] && [ "$(sha "$MODEL")" != "$MODEL_SHA256" ]; then
  echo "==> The speech model on this Mac does not match the expected checksum. Downloading it again..."
  mv "$MODEL" "$MODEL.mismatch"
fi
if [ "$CUSTOM_MODEL" = 0 ] && [ ! -s "$MODEL" ]; then
  echo "==> Downloading the speech model (about 1.6 GB, once)..."
  mkdir -p "$(dirname "$MODEL")"
  # -C - picks up where a cut-off download stopped, so running install.sh again continues it.
  if ! curl -fL -C - --progress-bar -o "$MODEL.part" "$MODEL_URL"; then
    echo "    The download stopped before the end. Run install.sh again to continue it."
    ok=0
  elif [ "$(sha "$MODEL.part")" = "$MODEL_SHA256" ]; then
    mv "$MODEL.part" "$MODEL"
  else
    echo "    The download did not match its checksum, so it was not kept."
    rm -f "$MODEL.part"
    ok=0
  fi
fi
rm -f "$MODEL.mismatch"

mkdir -p "$WA_HOME" && chmod 700 "$WA_HOME"
# A collector set up by link.sh runs from its own copy of the code. Hand it this
# version, and restart it, only when the code differs.
if [ -e "$WA_HOME/app" ]; then
  same=1
  if [ -L "$WA_HOME/app" ]; then same=0
  else
    for f in "$BRIDGE"/*.js "$BRIDGE/package-lock.json"; do
      cmp -s "$f" "$WA_HOME/app/$(basename "$f")" || { same=0; break; }
    done
  fi
  if [ $same = 0 ]; then
    bash "$BRIDGE/deploy.sh" && launchctl kickstart -k "gui/$(id -u)/${LABEL}" 2>/dev/null && echo "==> Collector restarted on this version."
  fi
fi

# The same places transcribe.js looks, so "ready" here means ready there.
found() { for d in "$(brew --prefix)/bin" /opt/homebrew/bin /usr/local/bin; do [ -x "$d/$1" ] && return 0; done; return 1; }
if found whisper-cli && found ffmpeg && [ -s "$MODEL" ]; then
  echo "Voice notes: ready (transcribed on this Mac)."
else
  echo "Voice notes: NOT ready, they will be logged without text until this is fixed."
fi
if [ $ok = 1 ]; then
  echo "Install done. Nothing is linked yet: linking comes after the person says yes to the risk."
else
  echo "Install finished with errors above."; exit 1
fi
