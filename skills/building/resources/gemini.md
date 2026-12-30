# Running the loop on Gemini CLI

**The plugin's folder.** No variable is expanded in a skill on Gemini CLI: `${CLAUDE_PLUGIN_ROOT}` is the path the
session was given when it started ("shapeup-sdlc-plugin is installed at …"), and without that line it is the folder
that holds this plugin's `skills/` folder.

**Opening a run.** Pass `--host gemini` to `init run` so the default model is `inherit` and the launch record names
the host. When testing the write fence canary, write the canary line with `write_file`; it must be refused by
`sandbox-guard` and recorded in the decision ledger.

**Starting an agent.** `npx shapeup-sdlc init --target gemini` installs each worker under `~/.gemini/agents/<worker>.md`.
Invoke that worker subagent (or `delegate_to_agent` with the worker name) and pass:

1. the line `--order "<run>/orders/<stem>.json"`, which is where the dispatch check and the receipt read the order;
2. "Before any other work, call `activate_skill` with `<worker>` and run `node \"${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs\" attest skill <worker> --order <the order path>`."

**Permissions.** For unattended runs, use `--approval-mode=auto_edit`. The installer writes
`.gemini/policies/shapeup-sdlc.toml` to allow `run_shell_command` only for `kernel/harness.mjs`.

The host records that the agent ran (`host-dispatch`); which skill it loaded is the worker's own word (`attest`).
