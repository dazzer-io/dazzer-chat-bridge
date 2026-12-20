// "It never sends a message": no shipped file calls a Baileys function that sends a message, marks
// one read, shows the person online or typing, changes a chat, a group or the profile, or joins a
// group; and every connection is opened without showing the person online.
// Run: node --test tests/never-sends.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PLUGIN = path.join(ROOT, 'plugins', 'dazzer-chat-bridge');
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(m?js)$/.test(e.name)) files.push(p);
  }
};
walk(PLUGIN);

const ACTS = /\.(sendMessage|relayMessage|readMessages|sendReceipt|sendReceipts|sendPresenceUpdate|presenceSubscribe|chatModify|star|groupCreate|groupAcceptInvite|groupAcceptInviteV4|groupLeave|groupParticipantsUpdate|groupUpdateSubject|groupUpdateDescription|groupSettingUpdate|updateProfileName|updateProfileStatus|updateProfilePicture|removeProfilePicture|updateBlockStatus|updateLastSeenPrivacy|updateOnlinePrivacy|newsletterFollow|sendPeerDataOperationMessage)\s*\(/;

test('there is code to check', () => assert.ok(files.length >= 8));

for (const f of files) {
  const rel = path.relative(ROOT, f);
  const text = fs.readFileSync(f, 'utf8');
  test(`${rel} calls nothing that sends or changes the account`, () => {
    const hit = text.split('\n').findIndex((l) => ACTS.test(l));
    assert.equal(hit, -1, `${rel}:${hit + 1}`);
  });
  if (/makeWASocket\(/.test(text)) {
    test(`${rel} connects without showing the person online`, () => {
      const opened = text.match(/makeWASocket\(\{[\s\S]*?\}\)/g) || [];
      assert.ok(opened.length > 0);
      for (const o of opened) assert.match(o, /markOnlineOnConnect:\s*false/);
    });
  }
}
