# Launch — build the feature and start it, once a round

| Contract | |
|---|---|
| Order | `none` |
| Done when | `<run>/build/r<R>.md` says on its first line how it came out |

A slice's checks can all be green while the feature does not compile or does not start. A judge has nothing to grade
then, so you find it out first.

1. Run the build command collected at intake, then the profile's `build_probe` and `launch_probe`, those it has. When the profile
   declares `serve_cmd` or `## Surfaces` with `start`, `K run warm --slug <slug>` starts or reuses the warmed surface, and `K run seed --slug <slug>` resets the default seed if declared. Keep the surface warm through evaluation and edge hunting; stop it with `K run warm --stop --slug <slug>` after edge hunting, when a round fails/stops, or when closing the run.
2. Write the note: its first line is `green` or `red: <the step that failed>`; under it each step's command, exit code
   and output tail. With nothing to build or start the first line is `green: nothing to launch`.
3. **Red**: the round is not judged, and the note is what the next one fixes. Stop any warmed surface and start nothing else.
4. **Green, and the profile names earlier features' end-to-end scenarios**: start them in the background now, so they
   run beside the evaluation and add nothing to the round. This feature's own are not among them; the checks just ran those. Where the
   profile says they cannot run beside it (a shared database or port, or a surface marked `isolation: exclusive`), or the host has no background commands, run them
   when the evaluator is back.

While they run, nothing rebuilds or edits the tree. Before the round's verdict, append each one's command, exit code and
output tail to the note. Run a red one again, alone; one that is still red is raised as a question, because an old scenario
can be stale rather than broken.
