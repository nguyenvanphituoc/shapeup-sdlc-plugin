# 05 — Verification & Quality Strategy

[← Back to index](README.md)

## How the harness proves itself

The plugin holds itself to the standard it imposes on the code it generates: a claim of correctness is not accepted
without a mechanical check behind it.

| Tier | What it proves | Cost |
|---|---|---|
| **0 — Structural** (`npm test`) | The plugin is well-formed and its gates discriminate: shipped code is executed against fixtures, and shipped files are validated against the things they name. The runner holds a floor on the check count. | Zero LLM calls, zero network — runs in CI on every push. |
| **Host** (`npm run test:grant`) | The permission grant the installer writes is honoured by a real `claude` session. | Needs the binary and auth. |
| **Release candidate** (`npm run verify:cross-dir`, `npm run verify:learning`) | The fence works from a copy at another path; the learning loop works with the loop's moves scripted. | Local. |

**What nothing proves.** No test drives a model, so nothing proves the evaluator's skeptical posture, a skill's
output quality or its activation, and no acceptance or cost figure is maintained. A real run is a manual exercise:
read a clean one as "nothing surfaced in the phases it reached".

The oracles (`oracles/`) are probe runners a check can call; each is tested against a deliverable that meets its
contract and one that does not.

### The honesty invariant

No measured number is written from anything but a run that produced it, and none is carried forward from a run whose
inputs have since changed. Review upholds this; no check does.

---
[← Functional Design](04-functional-design.md) · [Back to index](README.md) · [Next: Appendix →](06-appendix.md)
