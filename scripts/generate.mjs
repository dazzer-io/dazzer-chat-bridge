// Writes every manifest, the hooks file, the install guides and the README's install section from
// one source: source/manifest.json and the install templates beside it. The version is written by
// hand there and nowhere else.
//   node scripts/generate.mjs           write every generated file
//   node scripts/generate.mjs --check   write nothing; name each file that differs and exit 1
// Plain Node, no dependencies.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const at = (f) => path.join(ROOT, f);
const read = (f) => (existsSync(at(f)) ? readFileSync(at(f), 'utf8') : null);
const json = (o) => `${JSON.stringify(o, null, 2)}\n`;

const src = JSON.parse(read('source/manifest.json'));
const { name, version, repository } = src;
const installSteps = [`claude plugin marketplace add ${repository}`, `claude plugin install ${name}@${name}`];
const install = installSteps.join(' && ');
const fill = (t) => t.replaceAll('{{name}}', name).replaceAll('{{repo}}', repository)
  .replaceAll('{{install}}', install).replaceAll('{{skill}}', src.skill);

const OPEN = '<!-- generated: install -->';
const CLOSE = '<!-- /generated: install -->';
const installSection = [
  OPEN,
  'In a terminal on your Mac, add the plugin, then start Claude Code on its first run:',
  '',
  '```sh',
  ...installSteps,
  `claude "${src.skill}"`,
  '```',
  '',
  `You need a Dazzer account (access is by request at dazzer.io), connected to Claude Code. The first \`${src.skill}\` checks that, installs the`,
  'speech tools, links your number by QR code once you say yes, and asks which chats to read and',
  'which days you work. Step by step, with connecting Dazzer, update and removal:',
  '[docs/install/claude-code.md](docs/install/claude-code.md).',
  CLOSE,
].join('\n');

const readme = () => {
  const t = read('README.md') ?? '';
  const a = t.indexOf(OPEN);
  const b = a === -1 ? -1 : t.indexOf(CLOSE, a);
  if (b === -1) return `${t}\n${installSection}\n`;
  return t.slice(0, a) + installSection + t.slice(b + CLOSE.length);
};

const targets = {
  [`plugins/${name}/.claude-plugin/plugin.json`]: () => json({
    name, version, description: src.description, author: src.author, license: src.license,
    homepage: `https://github.com/${repository}`, repository: `https://github.com/${repository}`, keywords: src.keywords,
  }),
  '.claude-plugin/marketplace.json': () => json({
    name, owner: src.author,
    plugins: [{ name, source: `./plugins/${name}`, description: src.listing }],
    description: src.tagline,
  }),
  [`plugins/${name}/hooks/hooks.json`]: () => json({ hooks: src.hooks }),
  'tools.manifest.json': () => json({
    tools: [{
      id: 'claude-code',
      name: 'Claude Code',
      vendor: 'Anthropic',
      installReminders: { steps: [{ kind: 'run', where: 'terminal', command: install }] },
    }],
  }),
  'docs/install.md': () => fill(read('source/install.md')),
  'docs/install/claude-code.md': () => fill(read('source/install-claude-code.md')),
  'README.md': readme,
};

const check = process.argv.includes('--check');
const stale = [];
for (const [f, make] of Object.entries(targets)) {
  const want = make();
  if (read(f) === want) continue;
  stale.push(f);
  if (!check) { mkdirSync(path.dirname(at(f)), { recursive: true }); writeFileSync(at(f), want); }
}
if (check && stale.length) {
  for (const f of stale) console.log(`out of date: ${f}`);
  console.log('run: node scripts/generate.mjs');
  process.exit(1);
}
console.log(check ? 'generated files are current' : stale.length ? `wrote: ${stale.join(', ')}` : 'nothing to write');
