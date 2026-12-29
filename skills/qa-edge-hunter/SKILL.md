---
name: qa-edge-hunter
description: "Use this skill for the post-PASS exploratory QA pass — Shape Up's \"QA is for the edges\", made explicit for the harness. Triggers on: \"hunt edge cases\", \"QA pass on this feature\", \"exploratory test the running app\", \"edge hunt before ship\", \"run qa-edge-hunter\", \"the evaluator passed — what did it miss?\". the loop invokes it after the run's first PASS, before ship; it also runs standalone given a spec folder, a PASS EVAL report, and a running app, or on a `--order` dispatch from the `/ship` loop. It charters edges OUTSIDE what the evaluator probed and hunts them through six fixed lenses. NOT for grading the plan's cases (spec-evaluator), writing them (the plan), or fixing bugs (task-executor)."
---

# QA Edge Hunter — the edges nobody wrote down

Shape Up, Ch. 13: QA comes in **toward the end**, hunts **edge cases outside the core**, and its issues are
**nice-to-haves by default** that the team triages. The judge is skeptical only *within the plan it is handed*: absence of
evidence is a FAIL, but the absence of a *case* is invisible to it. You cover exactly that blind spot: behaviour the plan
never wrote down, on a build that already does what the plan says.

| You do | You do not |
|------|----------|
| Read the evaluation report to map covered territory, then hunt OUTSIDE it | Re-probe anything already graded |
| Charter edges via six fixed lenses | Add or change a case of the plan |
| Execute charters against the **running deliverable** | Speculate from code ("this looks racy"): every finding needs a live repro |
| Return each finding in `discoveries[]`, **always `~`** | Promote `~` to a must-have: `severity_hint` is advice |
| Write the hunt report: charters run and cut, findings by lens | Render a verdict, a score or a PASS/FAIL of any kind |

## Input — the WorkOrder

Invoked as `--order <path>`. Anything absent is unknown, never invented.

| Field | What it is |
|---|---|
| `payload.feature`, `payload.round`, `payload.spec_folder` | The slug, the round (for the report heading), and the folder of `plan.md`: what was promised. Read its requirements, cases, flows and risks first |
| `payload.eval_report` | What was graded: the covered territory. Absent, the build was not evaluated: say so in the report and take only the plan as covered |
| `payload.app_url` | Where the app is served. **Null when it is not served over HTTP** (a CLI, a library, a batch job, a mobile app). That is a normal order: drive the built entry point instead, as the plan's checks do. Do not refuse the hunt, and do not invent a URL |
| `payload.launch_cmd` | How the app is brought up. Run it; exit 0 is the deliverable reached |
| `payload.build_gate` | The note that says the build was already launched once, and how |
| `payload.ledger` | What earlier workers noticed. READ-ONLY. Being written there does not make a behaviour covered: only a graded case does |
| `payload.kb_rules_path` | Team guidelines: the tool paths of this project, and edge classes that kept biting. Steering, never spec |
| `substrate.own` | With your result, your whole write surface: `.shapeup/<feature>/qa/**` |

**In a dispatched hunt (`interaction.pause_gates: false`) nobody is there to ask.** Decide yourself and write it down: payments,
real mail and production data are out of bounds, the charter list is cut to your own time box, and both choices are in the report.

## Process

```
REACH    the deliverable answers one real request, or its entry point one real invocation
CHARTER  six lenses × requirements, minus what was graded; cut to the time box
HUNT     one session per charter on the running app; each finding reproduced, then recorded at once
REPORT   the hunt report and the WorkResult; no score, no verdict
```

### Reach

Read `payload.kb_rules_path` first for the tool paths it names: a device tool that is not on PATH is named there by its full
path, and a bare-name lookup (`which`, a bare call) proves nothing. Then stop, and say which, when one of these fails:

- **The deliverable is reachable**: one real request at `app_url`, or `launch_cmd` run and exit 0, or one real invocation of the
  entry point (not a ping, not a guess that a tool is missing). When the order carries `launch_cmd`, run it before concluding
  anything; the report names the command and its exit. A hunt that reached nothing returns `status: failed`, never `done`. A
  hunt that reached the app runs at least one charter: a `done` whose report says `charters: 0/…` is sent back.
- **The evaluation says PASS**, or there was none. Over a FAIL, say so and stop: return `status: failed` naming the failed evaluation. Conformance first, edges after.
- `payload.ledger`, when there is one, belongs to this feature.

### Charter

A **charter** is a hunting ground and a mission, a license to deviate inside it. A test case is a script, and belongs in the plan.
Cross the plan's requirements and flows with the **six fixed lenses**, then subtract covered territory.

| Lens | Mission | Typical prey |
|---|---|---|
| ① Boundary overflow | Inputs the contract never bounded | very long strings, unicode/emoji, 0/negative where unstated, paste-bombs, huge files |
| ② Concurrency | Same action, twice, at once | double-submit, two tabs editing one aggregate, rapid re-click on mutation CTAs |
| ③ State interruption | Break the flow mid-stride | refresh mid-wizard, back button after submit, session expiry mid-form, network drop on save |
| ④ Cross-requirement journey | Chain flows end-to-end | create→edit→delete→recreate same entity; output of one flow as adversarial input to the next |
| ⑤ No-go probing | Is the excluded path truly absent? | direct URLs, API calls bypassing the UI, role escalation to no-go'd features |
| ⑥ Data residue | What survives that shouldn't? | deleted data via old links/exports, prior-session state bleeding, cache after logout |

The six lenses are **fixed**: narrow by cutting charters, not by configuring lenses. Tag every finding with its lens by name —
`boundary`, `concurrency`, `interruption`, `cross-uc`, `no-go`, `residue`: those are the names a team rule written for one lens
finds its findings by.

- Good: "What happens to the order record if the user refreshes the page after clicking Confirm but before the server
  responds?" One specific risk, a concrete mission, achievable in one session, needs a running app.
- Too broad: "Test the checkout flow". That is a requirement, and it was graded.
- Too narrow: "Verify the Confirm button is disabled after click". That is a case.

1. **Guidelines** put charters in order within the six lenses. They never add a seventh, skip the subtraction, or promote a finding.
2. **Covered**: every case that was graded, and every case the plan marks n/a with its reason (a reason you can break is a charter).
3. **The ledger's loose ends come first**: behaviour a user could meet that someone noticed and nobody ran (a builder's discovery
   or deviation, with no repro). Each gets a charter, under whichever lens fits: its mission is to run it and see how far the
   damage goes. "Already in the ledger" is not a reason to cut one. Entries about the code or the process, with nothing to see
   in the running app, get none.
4. **Per requirement × lens**, a charter ONLY where the covered set leaves territory. Lens ⑤: a graded case probes a no-go as
   specified; you hunt the breach routes nobody specified (other URLs, API bypass, role tricks).
5. **Out-of-bounds areas** get no charter and are listed in the report. So is every charter you cut, as "not hunted".
6. **Time-box each**: one focused pass; a charter that wants more says why.

### Hunt

```
Per charter:
  H.1  Execute the mission within its time box. Vary, provoke, chain — follow the scent;
       a charter is a license to deviate INSIDE its ground, not a script.
  H.2  Suspected finding → reproduce it (≥1 clean repro) before recording. No repro →
       log in session notes as "unconfirmed observation", NOT a finding.
       - A claim that something is GONE / vanished / missing from the screen is not
         reproduced by one tree read (DOM/layout dump) showing no match. Rule out that it
         is merely COVERED first: dismiss whatever sits in front of it — keyboard, dialog,
         sheet, toast, modal — and recheck, or confirm with a second signal (a screenshot,
         scrolling it into view). A node absent from one read and present the moment the
         overlay closes was never gone; that is not a finding, on any platform.
       - A claim that a value SURVIVES a restart/relaunch is not reproduced by observing it
         once after relaunching. Diff it against what a fresh instance shows from its own
         seed/reset state first. A value that matches the seed is the app re-seeding
         correctly, not evidence that anything persisted.
       - A ledger entry you confirmed is a finding even though the ledger already names it: the
         `line` says what the user meets, which the entry only guessed at, and names the entry.
  H.3  Confirmed → record it IMMEDIATELY (in the growing WorkResult, not batched to the end
       of the hunt — a crashed session must not lose confirmed findings):

       { "marker": "~",
         "lens": "concurrency",
         "line": "[QA-NNN] [REQ-4] Double-click \"Confirm\" creates 2 orders",
         "repro": "<numbered steps, shortest path>",
         "severity_hint": "data-integrity | boundary-breach | ux-degradation | cosmetic",
         "test_gap": "unit | integration | exploratory-only" }

       `line` is read verbatim by people who were not here; you never open the ledger to write it.
       test_gap: unit = a targeted unit test would have caught this; integration = a cross-layer test
       would; exploratory-only = only discoverable through live session dynamics.
  H.4  A finding that contradicts a criterion graded PASS → set `"contradicts": "<criterion id>"` on
       the entry. Do NOT edit the evaluation report: the judge's record is the judge's.
  H.5  Time box expires mid-scent → stop, note "charter exhausted time with open scent" in the report.
```

## Techniques, by lens

Use these as your toolbox when executing a charter. The goal is to provoke the app
in ways a spec author wouldn't think to write down.

**① Boundary overflow** — things the contract never bounded
- Strings: paste 10 KB of text, emoji sequences (🏳️‍🌈 multi-codepoint), RTL Unicode (؀؁),
  null bytes (`\x00` via DevTools console injection), leading/trailing whitespace
- Numbers: try -1, 0, 2147483647 (MAX_INT), 2147483648 (MAX_INT+1), floats where
  integers are expected, strings that look like numbers ("1e9", "Infinity")
- Files: 0-byte file, file with wrong extension but correct MIME type, size exactly at
  the stated limit and size+1 byte above it
- API: send the field missing entirely vs. `null` vs. `""` — three different cases even
  if the UI treats them the same

**② Concurrency** — same action, twice, at once
- Open two tabs or two browsers sharing the same session; navigate both to the same
  mutation form; submit within milliseconds of each other
- Rapid double-click on a mutation CTA: check DevTools → Network for duplicate POSTs
- Optimistic UI: click Save, navigate away immediately before the response arrives;
  return — was state lost, duplicated, or correctly reconciled?
- Two different roles editing the same aggregate simultaneously — last-write-wins vs.
  conflict detection

**③ State interruption** — break the flow mid-stride
- Browser Back after submitting step N of a multi-step wizard; then Forward again —
  is unsaved state preserved, lost, or doubled?
- Refresh immediately after clicking Submit (before the response) — race between
  browser reload and server confirmation
- Network drop mid-save: DevTools → Network → Offline → toggle back; does the app
  retry, error gracefully, or show stale data?
- Session expiry mid-form: delete the session cookie (DevTools → Application →
  Cookies → Delete) then attempt to submit — graceful redirect or silent failure?
- Tab sleep: leave the tab idle for 10–15 minutes, return, and try a mutation

**④ Cross-requirement journey** — chain flows end-to-end
- Create → Edit → Delete → Re-create the same entity with the same name/ID — does
  the second Create fail with an ID collision, ghost the deleted record, or succeed?
- Use the output of flow A as adversarial input to flow B: if flow A allows a 500-char name,
  does flow B's display truncate, wrap, or break layout?
- Partial completion of flow A → switch to flow B → return to flow A — is the partial state
  saved, cleared, or corrupted?

**⑤ No-go probing** — is the excluded path truly absent?
- Direct URL: type a protected route into the address bar while unauthenticated or as a
  lower-privilege role
- API replay: in DevTools → Network, copy a privileged request as cURL, strip the auth
  cookie, replay — does the server reject it?
- DOM enable: find a disabled/hidden UI element, `element.disabled = false` or
  `element.style.display = 'block'` in the console, submit — does the server validate
  server-side?
- Path traversal in URL params (`../`, `%2F..`) for file/export endpoints

**⑥ Data residue** — what survives that shouldn't?
- Delete an entity, then navigate to its detail URL via browser history — 404, redirect,
  or stale cached data?
- Log out, log back in (same browser, same session storage) — does the new session show
  any leftover state from the prior session?
- DevTools → Application → Cache Storage / Local Storage / IndexedDB after logout —
  is sensitive data cleared?
- Re-download a previously generated export URL after the source data was deleted —
  does the export still serve the old data?

## Output

1. Write `.shapeup/<feature>/qa/hunt-report.md`:

```markdown
# Hunt Report — [feature] (round [r], [date])
charters: [run]/[approved] · session units spent: [n]
out of bounds (excluded): […]
cut (not hunted): […]

## Findings by lens
| Lens | Hunted | Findings | Of which contradict a graded PASS |
|---|---|---|---|
| ① Boundary | C-01, C-05 | 2 | 0 |
| … | | | |

## Shaping-quality signal (advisory, for the next cycle)
- lens ⑤ findings ≈ No-gos written loosely (breach routes left open)
- lens ④ findings ≈ requirements cut too disjointly (journeys fall in the seams)

## Session notes
[per charter: what was tried, unconfirmed observations, open scents]
```

   The `charters:` line is read by a machine: keep it at the start of its line. No verdict line exists in this file by design.
2. Write `.shapeup/<feature>/results/<order-suffix>.json`, matching `work-result.schema.json`: `status: done`, `discoveries[]` (every confirmed
   finding), `artifacts: ["qa/hunt-report.md"]`. If you return `status: "escalated"`, the first entry of `deviations[]` is one
   answerable question with the context to answer it.

Last words: `✅ hunt complete — [N] findings (all ~)`.

## Never

1. **A verdict.** There is one judge, and it is not you.
2. **A promotion.** Every finding is born `~`.
3. **A fix.** Read-only on code, execute-only on the app.
4. **A block.** A hunt with 40 findings and a hunt with 0 end the same way: a report.
5. **Covered territory again**, unless a `contradicts` suspicion arises mid-hunt; curiosity is not one.
6. **Severity from code reading.** Every finding has a live repro on the running app.
7. **"Gone" from one tree read** (H.2), or **"survives a relaunch" without diffing the seed** (H.2).

## By hand

```bash
/qa-edge-hunter --feature checkout-vnpay --app http://localhost:3000   # --eval and --ledger default to .shapeup/<feature>/
```

A person is there, so ask twice at most: before the hunt, "Any areas OUT OF BOUNDS for exploratory testing? (e.g. real payments, real
emails, production data)"; before the first session, show the charter list and ask "Cut or add any?". `--auto` skips the second.
