// The check script: every check and every test, in one command. Plain Node, no dependencies.
//   node scripts/baseline.mjs
// Any failure fails the run.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(ROOT);
let failed = 0;
const step = (name, cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  const ok = r.status === 0;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
};

// 1. No phone number, chat id or personal data file is tracked.
step('personal data', 'node', ['scripts/check-personal-data.mjs']);

// 2. No tracked file is empty, and nothing under plugins/ is a test or fixture.
const tracked = execFileSync('git', ['ls-files']).toString().split('\n').filter(Boolean);
const empty = tracked.filter(f => { try { return statSync(f).size === 0; } catch { return false; } });
const shippedTests = tracked.filter(f => f.startsWith('plugins/') && /(^|\/)(tests?|fixtures?)(\/|$)|\.test\.m?js$/.test(f));
console.log(`${empty.length ? 'FAIL' : 'pass'}  no empty files${empty.length ? ': ' + empty.join(', ') : ''}`);
console.log(`${shippedTests.length ? 'FAIL' : 'pass'}  nothing that installs is a test${shippedTests.length ? ': ' + shippedTests.join(', ') : ''}`);
failed += (empty.length ? 1 : 0) + (shippedTests.length ? 1 : 0);

// 3. The version is written in exactly one place.
const versioned = tracked.filter(f => f.endsWith('.json') && !f.endsWith('package-lock.json') && !f.includes('node_modules'))
  .filter(f => { try { return 'version' in JSON.parse(readFileSync(f, 'utf8')); } catch { return false; } });
const oneVersion = versioned.length === 1 && versioned[0] === 'plugins/dazzer-whatsapp/.claude-plugin/plugin.json';
console.log(`${oneVersion ? 'pass' : 'FAIL'}  the version lives only in plugin.json${oneVersion ? '' : ': ' + versioned.join(', ')}`);
if (!oneVersion) failed++;

// 4. Every test in tests/.
for (const f of readdirSync('tests').filter(f => f.endsWith('.mjs')).sort()) {
  step(`tests/${f}`, 'node', [f.endsWith('.test.mjs') ? '--test' : '', `tests/${f}`].filter(Boolean));
}

// 5. Shell lint on the shipped scripts, when shellcheck is installed (CI always has it).
const shells = tracked.filter(f => f.endsWith('.sh'));
if (spawnSync('shellcheck', ['--version']).status === 0) step('shellcheck', 'shellcheck', ['-S', 'warning', ...shells]);
else console.log('skip  shellcheck is not installed here; CI runs it');

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
