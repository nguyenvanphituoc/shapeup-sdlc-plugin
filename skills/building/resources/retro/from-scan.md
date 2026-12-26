# Candidates from a scan — what the project on disk says about itself

| Contract | |
|---|---|
| Order | `none` |
| Done when | the candidate rules are listed, each with the evidence line that produced it |

Run before the first feature, or again after the project's toolchain changes, so the first run finds the platform's
habits already filed instead of learning them across three rounds.

- **Read** what the project says about itself, in this order and no further: build/toolchain files (package.json,
  pyproject.toml, build-profile.json5, *.gradle, Package.swift, Cargo.toml, go.mod, …), CI config, the project's
  CLAUDE.md / AGENTS.md / README, an existing project-profile.md, the test runner's config, and the language of the
  entry point. Do not read the feature code: the scan seeds habits, it does not review work.
- **Draft** each rule with its *why* and its evidence line (`file:line` or the command you ran), against the readers
  `resources/guidance.md` lists, never against a wish list:

  | Whoever | What a scan finds for them |
  |---|---|
  | builds | the real build/check command; idioms this language rejects that its nearest popular relative allows; what "done" must run before a result is reported |
  | plans | test APIs the toolchain lacks or forbids; invariants a platform API silently contradicts (self-persisting settings); config files that wire code in (a route map, a module manifest, package.json's bin/exports) and must have one owner; where the entry point really is when the template lies |
  | hunts edges | cold-start, reinstall, offline or permission edges the platform makes likely |
  | opens a run | Suggested run config: archetype, entry_point, run_cmd, build_probe, launch_probe, stack hint — each with evidence |

A scanned rule is a claim made by reading files, not evidence the command works: a project whose scan says "the build is
`hvigorw assembleHap`" still has to declare it as `run_cmd` when a run opens. The scan proposes, a person agrees, the kernel runs it.

List the candidates, 15 per reader at most. Provenance: `from project-scan @ <short sha>`. While a run is open this writes
nothing, and nothing is filed: `kb add` refuses.
