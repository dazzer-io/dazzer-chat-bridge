// The check script: every check and every test, in one command. Plain Node, no dependencies.
//   node scripts/baseline.mjs
//   node scripts/baseline.mjs --reports <folder>   also writes, into that emptied folder, each test
//                                                file's JUnit XML and lcov report, which the
//                                                organisation's checklist reads
// Any failure fails the run.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(ROOT);
const at = process.argv.indexOf('--reports');
const REPORTS = at === -1 ? null : path.resolve(process.argv[at + 1] ?? '');
// The folder is emptied first, so it must lie outside this repository.
if (at !== -1 && (!process.argv[at + 1] || !path.relative(ROOT, REPORTS).startsWith('..'))) {
  console.error('--reports needs a folder outside this repository; it is emptied first');
  process.exit(2);
}
if (REPORTS) { rmSync(REPORTS, { recursive: true, force: true }); mkdirSync(REPORTS, { recursive: true }); }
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

// 3. Every manifest, the hooks file, the install guides and the README's install section match
// what scripts/generate.mjs writes from source/manifest.json, where the version is written by hand.
step('generated files are current', 'node', ['scripts/generate.mjs', '--check']);
const versioned = tracked.filter(f => f.endsWith('.json') && !/(^|\/)package(-lock)?\.json$/.test(f))
  .filter(f => { try { return 'version' in JSON.parse(readFileSync(f, 'utf8')); } catch { return false; } });
const generatedVersion = ['source/manifest.json', 'plugins/dazzer-chat-bridge/.claude-plugin/plugin.json'];
const loose = versioned.filter(f => !generatedVersion.includes(f));
console.log(`${loose.length ? 'FAIL' : 'pass'}  the version is written only in source/manifest.json${loose.length ? ': also ' + loose.join(', ') : ''}`);
if (loose.length) failed++;

// 4. Every test in tests/, by node --test, each file's JUnit and lcov written when --reports is given.
for (const f of readdirSync('tests').filter(f => f.endsWith('.mjs')).sort()) {
  const base = f.replace(/\.mjs$/, '');
  const reports = REPORTS ? [
    '--experimental-test-coverage',
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=junit', `--test-reporter-destination=${path.join(REPORTS, `${base}.xml`)}`,
    '--test-reporter=lcov', `--test-reporter-destination=${path.join(REPORTS, `${base}.lcov`)}`,
  ] : [];
  step(`tests/${f}`, 'node', ['--test', ...reports, `tests/${f}`]);
  // Node's junit reporter does not name the file on every version; the checklist reads a test as
  // run only when its file is named, so each report's tests are wrapped in a suite naming it.
  const junit = REPORTS && path.join(REPORTS, `${base}.xml`);
  let text = null;
  if (junit) { try { text = readFileSync(junit, 'utf8'); } catch { text = null; } }
  if (text !== null) {
    if (!/<testcase\b[^>]*\sfile=/.test(text)) {
      writeFileSync(junit, text.replace('<testsuites>', `<testsuites>\n<testsuite name="tests/${f}" file="tests/${f}">`)
        .replace('</testsuites>', '</testsuite>\n</testsuites>'));
    }
  }
}

// 5. Shell lint on the shipped scripts, when shellcheck is installed (CI always has it).
const shells = tracked.filter(f => f.endsWith('.sh'));
if (spawnSync('shellcheck', ['--version']).status === 0) step('shellcheck', 'shellcheck', ['-S', 'warning', ...shells]);
else console.log('skip  shellcheck is not installed here; CI runs it');

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
