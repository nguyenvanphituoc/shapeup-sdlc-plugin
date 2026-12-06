# Codex payload fixtures

These are built from the Codex CLI's own source, not recorded from a session: `openai/codex` at tag
`rust-v0.174.0` (commit `2d42293d1d32079068f1e4ed8aa70fdbf146ec01`), read on 2026-12-04. Paths below are
under `codex-rs/` at that commit.

| Fixture | What it pins | Where the shape comes from |
|---|---|---|
| `bash-rm.json` | the shell is reported as `Bash`, `tool_input.command` a string | `hooks/src/schema.rs` (`PreToolUseCommandInput`), `core/src/tools/hook_names.rs`, `core/src/tools/handlers/unified_exec/exec_command.rs` |
| `apply-patch-*.json` | the whole patch text in `tool_input.command` | `core/src/tools/handlers/apply_patch.rs` |
| `spawn-agent-pre.json`, `spawn-agent-post.json` | `tool_name` `spawn_agent`, the arguments as the model wrote them (`message`, `task_name`, `agent_type`, `model`), `tool_response` a JSON text naming the agent | `core/src/tools/registry.rs`, `core/src/tools/handlers/multi_agents*/spawn.rs`, `multi_agents_common.rs` |
| `spawn-agent-v2-*.json` | the second multi-agent version, the default for current models: `tool_name` is the namespace and the name with no separator (`collaborationspawn_agent`), no `Agent` alias, and a result naming only the task | `core/src/tools/multi_agent_tool.rs`, `core/src/tools/mod.rs` (`flat_tool_name`), `multi_agents_v2/spawn.rs`, `models-manager/models.json` |
| `subagent-stop.json` | `agent_id`, `agent_type`, the agent's own transcript path and the model it ran on; no token usage, and nothing that names the spawn call | `hooks/src/schema.rs`, `core/src/hook_runtime.rs` |
| `session-start.json` | no `turn_id`, `source` as the matcher input | `hooks/src/schema.rs` |
| `shell-rm.json` | an older CLI's shell name (`shell`) with an argv command, still judged | kept so an older CLI is never waved through |

`ORDER_PATH` in the spawn fixtures is replaced by a test with a real order path. Any extra key in a hook's
answer makes Codex mark the hook failed instead of obeying it, so the deny answer carries only the
`hookSpecificOutput` fields. When a newer CLI changes a shape, re-read the files above at its tag and update
the fixture together with the tag in this README.
