# AGENTS.md

This repository holds the Dazzer WhatsApp plugin for Claude Code: it reads the chats a person picks,
transcribes voice notes on their Mac, and lets their AI save business items to their Dazzer Brain.
How it works is in [docs/how-it-works.md](docs/how-it-works.md); why it is built this way is in
[docs/decisions/](docs/decisions/). Read the decisions before changing what it reads, what it keeps,
or what reaches Dazzer.

This repository is public. Every file, commit message and branch name is public.

## What is where

| Path | What it is |
| --- | --- |
| `plugins/dazzer-whatsapp/` | What installs on people's machines: the bridge, the save hook and the skill. Never put a test or fixture here. |
| `plugins/dazzer-whatsapp/.claude-plugin/plugin.json` | The one place the version is written. |
| `.claude-plugin/marketplace.json` | The marketplace listing Claude Code installs from. |
| `scripts/baseline.mjs`, `scripts/check-personal-data.mjs` | The check script and the personal-data check it runs. Plain Node, no dependencies. |
| `tests/` | Every test. Nothing here installs. |
| `.githooks/` | Local git hooks: the personal-data check on commit, and the full check on push. |
| `docs/` | The install guide, how it works, and the decision records. |
| `.github/` | The workflows, Dependabot, and `CODEOWNERS`. |

## Rules that never bend

- **It never sends.** Do not import or add any WhatsApp send path.
- **No real person's data, ever.** No real names, numbers, chat ids or messages in code, tests,
  docs, examples or commit messages. Test numbers are assembled at run time so no literal sits in a
  file; the personal-data check refuses one.
- **Numbers never reach Dazzer.** Do not weaken `hooks/no-numbers.mjs` or the redaction in
  `bridge/redact.js` to let a save through.
- **Linking is only `link.sh`.** The collector never requests a pairing code.
- **Baileys stays on the pinned fork** until linking is proven on a test number with another
  version.

## Run the checks

```sh
git config core.hooksPath .githooks
node scripts/baseline.mjs
```

The check script runs the personal-data check, every test in `tests/`, the workflow pinning checks,
and shellcheck on the shipped shell scripts when shellcheck is installed. Any failure fails the run.

## How a change ships

1. Open a pull request. CI runs the job **Gates** (the check script, shell lint, a workflow audit and
   the shared workflow lint) and **CodeQL**.
2. Changes meant to reach people bump the version in `plugin.json`. An installed copy changes only
   when the version does.
3. On merge to `main`, a workflow tags `v<version>` and publishes a release with its notes.
