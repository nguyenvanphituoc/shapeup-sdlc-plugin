# Building on Antigravity (`agy`)

**Experimental / not measured.** Antigravity hook payloads are mapped from the public Antigravity hooks specification (`toolCall.name` / `toolCall.args` and top-level `decision: "allow" | "deny"`) and have not yet been recorded from a live session.

## Setup

Install the plugin natively into Antigravity CLI:

```sh
npx shapeup-sdlc init --target antigravity
```

This runs `agy plugin install <pkgRoot>`, which loads `plugin.json`, root `hooks.json`, `skills/`, and `agents/` directly from the package, and writes the shared project scaffold (`AGENTS.md`, `.gitignore`, `shapeup/`).

## Running a pitch

1. Open Antigravity CLI (`agy`) in the project directory.
2. Invoke `/ship "<your idea>"` (or activate the `building` skill).
3. Pass `--host antigravity` when calling `init run`. The default model is `inherit` so workers run on the session's own model unless specified.
4. For unattended runs, pass `--mode accept-edits` (or `--mode auto`) and `--sandbox`. Use `--print-timeout` for non-interactive `-p` / `--print` runs.

## Notes

- Antigravity does not expand `${CLAUDE_PLUGIN_ROOT}` in skill text; the `SessionStart` hook (`hooks/antigravity-session-start.mjs`) injects the resolved plugin root.
- If a hook payload is unrecognised or a tool runs outside `hooks.json`'s matcher, Antigravity hooks fail open — verify `.shapeup/decisions.jsonl` records entries on the first tool call.
