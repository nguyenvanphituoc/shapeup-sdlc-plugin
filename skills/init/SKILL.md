---
name: init
description: Set up this project for the harness when the plugin is already installed — the kernel grant, the harness block, the ignore rules
argument-hint: "[--dry-run | --check] [-d <dir>]"
allowed-tools: Bash(node "*/installer/init-plugin.mjs" *)
---
Set up the current project for the Shape Up harness by running the installer that ships with this plugin.
Run exactly this one command, from the project's root, with nothing rewritten and nothing added but the flag named below:
On Codex and the ChatGPT desktop app no variable is expanded in a skill: there `${CLAUDE_PLUGIN_ROOT}` is the path the session was given when it started ("shapeup-sdlc-plugin is installed at …"), and without that line it is the folder that holds this plugin's `skills/` folder.

```bash
node "${CLAUDE_PLUGIN_ROOT}/installer/init-plugin.mjs" -d . -y $ARGUMENTS
```

On Codex and the ChatGPT desktop app, add `--target codex` to that one command: it then writes the harness block
and the ignore rules and no Claude settings.

It writes what an installed plugin still lacks in a project, and nothing else:

- the kernel permission grant (two Bash rules) merged into `.claude/settings.json`, keeping every rule already there;
- the harness block in `AGENTS.md`, beside the project's own text, and the `@AGENTS.md` import in `CLAUDE.md`;
- the ignore rules for the run trace and the per-member local files (`.claude/settings.local.json`, `.env.shapeup.local`); the two example templates stay committed;
- the `.shapeup/metrics/` folder and a copy of the two example settings templates;
- a one-time split of an older whole-file knowledge base into one rule per file, leaving the old files where they are.

It does **not** register the plugin again at project scope: the plugin is already installed, and a second copy
would sit beside the first. A team that wants the plugin to arrive with the repository runs
`npx shapeup-sdlc init` instead, which registers it as well.

`--dry-run` prints the plan and writes nothing; `--check` reports whether the project is set up and writes nothing.

Afterwards, report to the user what the installer printed — every file it changed, and any warning word for word,
above all the one about an untrusted workspace, which means the grant will be ignored until the workspace is
trusted. Then tell them to start a new session in this project before `/shapeup-sdlc-plugin:ship`: the session
reads the `@AGENTS.md` import only when it starts. Do not edit any of the files yourself, and do not trust the
workspace on their behalf.

_On Codex and the ChatGPT desktop app, where skills take no argument list, `$ARGUMENTS` means whatever the user typed after the skill's name (flags such as `--no-qa` included)._
