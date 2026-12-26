# Running the loop on Codex and the ChatGPT desktop app

**The plugin's folder.** No variable is expanded in a skill there: `${CLAUDE_PLUGIN_ROOT}` is the path the session was
given when it started ("shapeup-sdlc-plugin is installed at …"), and without that line it is the folder that holds this
plugin's `skills/` folder.

**Starting an agent.** Where an agent named `<worker>` exists (installed with `npx shapeup-sdlc init --target codex`),
spawn that one. Installed as a plugin there is none of that name: spawn the `default` agent, with the step's `model`
unless it is `inherit` (then pass none, and it runs on the session's model). Its message is, in this order:

1. the text of `${CLAUDE_PLUGIN_ROOT}/agents/<worker>.md`, after its frontmatter;
2. the line `--order "<run>/orders/<stem>.json"`, which is where the dispatch check and the receipt read the order;
3. "Before any other work, load the skill $<worker> and run `node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs" attest skill <worker> --order <the order path>`."

The host records that the agent started and the model it ran on; which skill it loaded is the worker's own word.
