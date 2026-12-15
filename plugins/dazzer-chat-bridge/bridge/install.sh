#!/bin/bash
# One-time setup on this Mac, and re-run after a plugin update. Safe to repeat.
#   1. checks Node.js, and installs ffmpeg and whisper.cpp with Homebrew if missing,
#   2. installs the bridge's own libraries,
#   3. downloads the speech model (about 1.6 GB, once) to ~/.cache/whisper,
#   4. re-points a running collector at this version of the code.
# Never links WhatsApp and never sends anything: linking is link.sh.
set -u
BRIDGE="$(cd "$(dirname "$0")" && pwd)"
WA_HOME="${WA_HOME:-$HOME/.dazzer/whatsapp}"
LABEL="${WA_LABEL:-io.dazzer.whatsapp}"
MODEL="${WA_WHISPER_MODEL:-$HOME/.cache/whisper/ggml-large-v3-turbo.bin}"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin"
ok=1

command -v node >/dev/null || { echo "Node.js is missing. Install it (brew install node), then run this again."; exit 1; }
if ! command -v brew >/dev/null; then
  echo "Homebrew is missing, so ffmpeg and whisper.cpp cannot be installed for you. Get it at https://brew.sh, then run this again."; exit 1
fi
for f in ffmpeg whisper-cpp; do
  brew list --formula "$f" >/dev/null 2>&1 || { echo "==> Installing $f..."; brew install "$f" || ok=0; }
done

echo "==> Installing the bridge's libraries..."
npm ci --prefix "$BRIDGE" --no-audit --no-fund --loglevel=error || ok=0

if [ ! -s "$MODEL" ]; then
  echo "==> Downloading the speech model (about 1.6 GB, once)..."
  mkdir -p "$(dirname "$MODEL")"
  curl -fL --progress-bar -o "$MODEL.part" "$MODEL_URL" && mv "$MODEL.part" "$MODEL" || { rm -f "$MODEL.part"; ok=0; }
fi

mkdir -p "$WA_HOME" && chmod 700 "$WA_HOME"
if [ -L "$WA_HOME/app" ] && [ "$(readlink "$WA_HOME/app")" != "$BRIDGE" ]; then
  ln -sfn "$BRIDGE" "$WA_HOME/app"
  launchctl kickstart -k "gui/$(id -u)/${LABEL}" 2>/dev/null && echo "==> Collector restarted on this version."
fi

BIN="$(brew --prefix)/bin"
[ -x "$BIN/whisper-cli" ] && [ -x "$BIN/ffmpeg" ] && [ -s "$MODEL" ] && echo "Voice notes: ready (transcribed on this Mac)." || echo "Voice notes: NOT ready, they will be logged without text until this is fixed."
[ $ok = 1 ] && echo "Install done. Next: link your number with link.sh, or say /chat-bridge." || { echo "Install finished with errors above."; exit 1; }
