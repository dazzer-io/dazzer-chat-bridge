// Voice notes work on both Mac types: transcription finds whisper-cli and ffmpeg wherever Homebrew
// put them (/opt/homebrew on Apple silicon, /usr/local on Intel), and install.sh checks the same
// places, so its "ready" means ready.
// Run: node --test tests/transcribe.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTool } from '../plugins/dazzer-chat-bridge/bridge/transcribe.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const INSTALL = fs.readFileSync(path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge', 'install.sh'), 'utf8');

test('a tool in an Intel Mac\'s Homebrew folder is found', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-tools-'));
  const intel = path.join(tmp, 'usr-local-bin');
  fs.mkdirSync(intel);
  fs.writeFileSync(path.join(intel, 'whisper-cli'), '#!/bin/sh\n', { mode: 0o755 });
  assert.equal(findTool('whisper-cli', [path.join(tmp, 'opt-homebrew-bin'), intel]), path.join(intel, 'whisper-cli'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('install.sh checks both Homebrew folders that transcription looks in', () => {
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) assert.ok(INSTALL.includes(dir), `install.sh does not look in ${dir}`);
});
