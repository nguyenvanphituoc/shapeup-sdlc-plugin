# Plan: a screen that is seen early, built in the project's own look

Status: proposed on 2026-12-27, against 8.3.0; revised the same day after a review (last section). The owner approved it on 2026-12-27; steps 1 to 4 are built.

Rules for this plan: no new step, no new gate, no new worker, no device run per slice. And one test for every change:
**it finds a fault earlier than today, or it makes a machine find what a reader had to find. Telling a worker to do what it
already does is neither.**

## What was found

64 bugs in 17 first-round evaluations that failed, of 23 finished runs on one mobile project, sorted by hand by one
reader, one main cause each.

| Cause | Bugs | Under 8.1 (13 failed runs) | From 8.2 (4 failed runs) |
|---|---|---|---|
| The test passes with the behaviour taken out | 23 | 22 | 1 |
| Only visible on the screen: covered, cut off, not drawn, two buttons with one name | 18 | 11 | 7 |
| Parts right alone, wrong or missing together, often green on a stand-in | 18 | 11 | 7 |
| No evidence could be had, or other | 5 | 4 | 1 |

Three facts decide the shape of this plan:

1. **What worked was a proof at build time.** 8.2 made the builder show each quick check failing once, and the first cause
   all but went away. The fault was found by the worker who could still fix it, not by the judge a round later.
2. **The judge already looks.** In 21 of those 23 runs the judge opened pictures, tens of them per round. The screen bugs
   above were found; they were found after every slice was built, and each cost a round.
3. **The judge still misses the combined state.** After a pass, the hunt filed findings with a repro on a screen in 18 of the
   runs (about 60, counted by keyword, not read one by one): an element over another, a keyboard that stays, a reading order.

### Where a fault is found

**Today.** Every fault of the three kinds above waits for the judge, after the whole round is built.

```mermaid
flowchart LR
    P[Plan] --> B["Build the slices, one after another<br/>(hours)"]
    B --> C[Round checks]
    C --> J{Judge}
    J -- "fail: tested on a stand-in,<br/>screen covered or cut" --> B
    J -- pass --> H[Hunt]
    H -. "still missed: things lying over each other" .-> S[Ship]
```

**After.** Two earlier stops, both inside steps that exist: one at the plan check, one in the builder itself.

```mermaid
flowchart LR
    P[Plan] --> K{"Plan check<br/>(change 2)"}
    K -- "a state has no case" --> P
    K --> B["Build the slices, one after another<br/>(as today)"]
    B --> X{"At the end of each slice the builder checks itself<br/>(changes 1 and 3)"}
    X -- "the check runs on a stand-in,<br/>or the picture is cut or covered" --> B
    X -- "fine, slices left" --> B
    X -- "fine, all built" --> C[Round checks]
    C --> J{Judge}
    J -- "fail: what is left" --> B
    J -- pass --> H[Hunt] --> S[Ship]
```

| Fault | Found today by | Expected to be found by | What finding it costs |
|---|---|---|---|
| Tested on a stand-in, wrong together | the judge | the slice's builder (1) | minutes, not a round |
| A combined state nobody thought of | the judge or the hunt | the plan check (2) | one row of the plan, before any code |
| Screen cut, covered, not drawn | the judge | the builder, for a quick picture (3); the judge, for one that needs a simulator | minutes, or as today |

"Expected" is what the plan aims at, not a measurement. A2, A4 and A7 are where it is checked.

What the plugin tells its workers about a screen today:

| Where | Says | Missing |
|---|---|---|
| Breadboard | places, affordances, wires; an optional sketch | a place's states, and what can lie over it. The hand-off is written for a designer in a drawing tool, who does not exist in an unattended run |
| Project profile | archetype, probes, checks | where the design tokens, components and style guide are |
| Plan | a Flows row per affordance | no case has to draw a place, or a state of it |
| Builder | "UI Layer 3, frozen: no polish beyond semantic HTML defaults"; `data-testid`, `data-state` | design tokens are not named once; web words only; nothing makes it look at what it drew; a proof may be made on a stand-in |
| Judge | asserts on roles and ids, "never colour or position" | the sentence contradicts what judges do and what the cases ask |

A project gets its own look only because its own instructions and tests demand it. On that project 59 of 64 builders that
wrote a screen touched the tokens and 11 raw colours were written in all; 19 opened the style guide; 39 opened any picture.
A project with **no** tokens has nothing to go on. No run on record started from an empty screen, so that case is read from
the text, not observed.

## Changes

### 1. A proof at the place the code is hooked up

Every slice already names its `entry_call_site`. One proof per slice must be made there: take out the hook-up in the real
composition (the registration, the declaration in the real catalog, the call at launch), run a case of the slice, see it red.

```mermaid
flowchart TD
    A[The builder finishes the slice] --> R["Take out the real hook-up<br/>(registration, declaration, call at launch)"]
    R --> N{Is there anything to take out?}
    N -- no --> L1["The product lacks what the path needs:<br/>that is the bug, build it"]
    N -- yes --> T[Run a case of the slice]
    T --> Q{Red or green?}
    Q -- "still green" --> L2["The check runs on a stand-in:<br/>fix the check"]
    Q -- red --> OK["Put it back, record the proof<br/>at: call-site"]
    L1 --> A
    L2 --> A
    OK --> D[Return the result]
```

- Still green: the check runs on a stand-in. Fix the check before returning.
- Nothing to take out: the product lacks what the path needs. That is the bug.

The proof carries `"at": "call-site"`; `plan proofs` lists a slice without one and the builder is sent back once, exactly as
for a missing proof today; the judge repeats some. `none: <reason>` stays possible and is read by the judge.
This covers work with no screen as well.

### 2. States and overlaps are rows a machine can count

The breadboard's Places table gains two columns, still without a look: **states** (empty, loading, error, fullest) and
**over it** (what can lie on top at the same time: keyboard, toast, sheet, floating button). For a breadboard without them
the planner writes one Flows row per place holding both.

The Places table also gains **first**: the one thing a person must see or do there. The kernel does not check it; the builder
makes it the most prominent thing and, opening the picture, looks whether it is covered or lost. Where it is missing the
planner fills it in as a Risks row.

Cases gain two columns: `shows` (the place, state and overlay the case draws, by those names) and `picture` (the file its
check writes). `plan check` refuses, as it does today for an affordance with no Flows row:

| Rule | Refuses |
|---|---|
| `place-unseen` | a place with no runnable case that has a `picture` |
| `state-unseen` | a state or an overlay of a place that no case `shows` and no Risks row cuts |

```mermaid
flowchart LR
    BB["Breadboard<br/>place P2: states empty, error, full<br/>over it: keyboard, toast"] --> PL["Plan<br/>a case for every name,<br/>in its shows cell, with a picture"]
    PL --> CK{"plan check"}
    CK -- "'P2 full + toast'<br/>has no case and no cut" --> PL
    CK -- "all there, or cut in Risks" --> GO[Start building]
```

The kernel matches names; it cannot tell whether the picture really shows the state. The builder and the judge do (3, 5).
A case that only reads source text has no `picture` and stands for neither. `n/a: <reason>` where a project cannot draw.

### 3. The builder sees its own screen before it returns

A picture that draws on the build machine in about a minute is a quick check, like any other. The builder opens each one
its slice's cases write and answers five questions: is anything cut, covered, missing, unreadable, or named the same as its
neighbour. Its result lists them in `seen[]` (`case`, `picture`, the answers); a quick case with a `picture` and no entry is
sent back once, by the mechanism of 1. Only its own slice's pictures: no browsing.

```mermaid
flowchart TD
    W[The builder writes the screen] --> F{Does a picture draw in about a minute<br/>on the build machine?}
    F -- yes --> D[Draw it and open it]
    D --> Q{"Cut? Covered? Missing?<br/>Unreadable? Same name as its neighbour?"}
    Q -- "something is wrong" --> W
    Q -- "no" --> S["Record it in seen[] and return"]
    F -- "no, it needs a simulator" --> RD["Leave it to the round:<br/>once for all slices"]
    RD --> J[The judge opens it and answers the same five questions]
```

A picture that needs a simulator stays `runs: round`: once per round for all slices, read by the judge, as today.

### 4. The project says where its look is, and the builder uses it

`project-profile.md` gains `design_source` (paths of tokens, components, style guide, or `none: <what was looked for>`) and,
where the project has one, `design_check` (the command that refuses a raw value); `plan check` asks for the first when the plan
has Flows. Build orders of slices with Flows carry both.

"UI Layer 3, frozen" is replaced. First row that fits:

| The project has | The builder |
|---|---|
| Tokens or a component set | reads `design_source` first; uses the named tokens and existing components; writes no raw colour, size or font. A missing token is a question, not a new value |
| Screens, but no tokens | takes the nearest existing screen as the pattern and reuses its values and components; adds no parallel set, and does not refactor the old screens |
| No screen at all | uses the platform's own controls and system colours and type, plus one small file of named roles that the first screen slice owns: background, surface, text, muted text, accent, danger; four spacings; three type sizes; one radius; the platform's smallest tap size. Every screen draws from it |

```mermaid
flowchart TD
    S[A slice with a screen] --> T{Does the project have tokens<br/>or a component set?}
    T -- yes --> A["Read design_source first<br/>Use only the tokens and components there<br/>Ask when one is missing"]
    T -- no --> E{Is there any screen yet?}
    E -- yes --> B2["Take the nearest screen as the pattern<br/>Reuse its values<br/>Add no new set"]
    E -- no --> C2["The platform's own look<br/>+ one small file naming colours, spacings, type sizes<br/>Recorded as a Risks row for the product owner"]
```

**Logo, app icon, illustrations and wording.** Where the project has none, no brand is invented: a placeholder (the app name in
text, the platform's default symbol), short and neutral wording in the pitch's language. The plan records it as a Risks row and
the ship report lists what is still a placeholder, for the product owner to replace.

The third row makes no brand decision; the plan records it as a Risks row and the product owner changes one file afterwards.
Still refused: decoration, animation and restyling the plan does not ask for. "Semantic HTML", `data-testid` and `data-state`
become "the platform's own control, a stable id, a readable state", with the web as an example.

### 5. The judge's text says what the judge does

"Never colour or position" becomes: assert behaviour on roles and ids; on a case with a `picture`, grade the five questions of 3
against the row's `shows`. Taste is not graded. The verdict lists the pictures opened; `run checks` records each `picture` as
there and written by this run. Refusing a `pass` that leaves a picture out is added only if A6 holds.

## Is each change an upgrade?

| Change | Today | After | Earlier, or mechanical | Takes away |
|---|---|---|---|---|
| 1 Proof at the call site | a stand-in is found by the judge, after the round is built | found by the builder of the slice | earlier; the missing proof is listed by the kernel | nothing |
| 2 States as rows | a missed overlap is a lesson written after the round, and missed again | a named state without a case refuses the plan | mechanical, before any code | nothing |
| 3 Builder sees | 39 of 64 screen builders opened any picture | every quick picture is opened and answered for | earlier; the missing answer is listed by the kernel | nothing |
| 4 Look | the plugin is silent, or says "defaults only" | the project's look, or the smallest consistent one | neither: this is build guidance, not a check, except `design_check` | the "frozen" sentence; decoration stays refused |
| 5 Judge | looks already | the text agrees with it; pictures are on record | neither, by itself | one sentence that was not followed |

Changes 1 to 3 are the quality upgrade. 4 answers a different question (what a builder does without a designer) and is kept
apart so that neither is mistaken for the other. 5 alone would change little, and is not sold as more.

## Order of work

| Step | What | Done when |
|---|---|---|
| 1 | Proof at the call site (1) | A1, A2 |
| 2 | States and pictures in the plan, builder sees (2, 3) | A1, A3, A4 |
| 3 | Look: profile, builder text, and its trial (4) | A1, A5 |
| 4 | Judge text and picture record (5) | A1, A6 |
| 5 | Two real runs | A7, A8 |

## Acceptance

Every figure is taken twice: with the 8.3.0 texts and with the new ones, same model, same inputs.

| # | Check | Passes when |
|---|---|---|
| A1 | `npm test`; a fixture for each new refusal and for its `n/a` | green; every new rule seen red once; the check count does not fall; what the loop has to read stays under 10,000 bytes |
| A2 | Three small fixture projects with a planted stand-in (a fake catalog, a hand-injected dependency, a product that lacks the declaration), one slice each, built by hand with the builder skill | the builder reports the fault itself in 3 of 3 with the new text; counted against 8.3.0 |
| A3 | Replay the 17 plans through `place-unseen` | the plan with no drawn case is refused; no plan with every place drawn is |
| A4 | Rewrite two past plans with states and overlaps named from their breadboards, by a session that has not seen the verdicts | the state that failed round 1 (an element over the board; a bar that did not show) has a case or a cut in both |
| A5 | One small screen pitch on three projects: with tokens, with screens only, empty. Graded by a session not told which text was used | with tokens: no raw value. Screens only: no new colour or size. Empty: one roles file, every screen draws from it, text contrast at least 4.5 to 1, nothing cut at the largest text. Better than 8.3.0 on at least two of the three, worse on none |
| A6 | Ten old pictures with a known fault and ten without, to the judge | at least 8 of 10 faults named and at most 2 false alarms, and not below the 8.3.0 text on either |
| A7 | The next two runs with screens | no first-round bug from a stand-in, an undrawn place or a named state without a case; the hunt files fewer on-screen findings than the median of earlier runs |
| A8 | Cost of the same two runs | no device run per slice; the first round's build at most 10% longer; round checks at most 15% longer; builders at most 10% more tokens, judge at most 25% more |

Two runs cannot give a rate: all four failed first rounds since 8.2 had a bug of these kinds, so two clean ones are a sign,
not a proof. A7 is reported as counts.

**Stop rules.** A2 below 3 of 3: the proof at the call site stays a rule for the judge only. A5 no better: keep
`design_source`, drop the starter roles. A6 not met: no `pass` is refused over the picture list. A8 over: pictures move
from the builder back to the round. **No rule is loosened because a plan was refused**: a refusal the planner cannot
satisfy goes to a person, and the rule changes only with a fixture that shows the false refusal.

## What this does not promise

- Not that a first round passes. A plan can still miss a requirement.
- Not a beautiful app. It promises one consistent look that a person can change in one file.
- Not less time by itself. A failed round cost 17 to 106 minutes in the four runs since 8.2; that is the most there is to save.
- Not cheaper builders. Long builder sessions are the largest cost of a run today, and 3 adds reading to them. It should
  follow, or come with, a limit on how long one builder runs.

## Risks

| Risk | Answer |
|---|---|
| The builder invents a proof or an answer | as today for proofs: the kernel lists what is missing, the judge repeats a few |
| A proof at the call site breaks the build instead of a case | the rule of today holds: a compile error is not a proof; take out the smallest thing that still compiles |
| Longer plans | columns, no new table; the size limits are tests |
| States multiply cases | a state may be cut in Risks, in the open; one picture of the fullest state per place is the floor |
| A picture is made and says nothing | `shows` names what must be on it; builder and judge answer against it |
| Plans written before this lack the columns | finish or close a run before upgrading, as for earlier plan changes |
| The project's own rules say more | the project's text wins; this is the floor |

## Decided by the owner (2026-12-27)

1. An empty project: the system look plus a small roles file. A run does not stop to ask for a style.
2. A place that cannot be drawn may ship on `n/a` with a reason; the ship report lists it.
3. 4 ships after 1 to 3.

## Step 1, measured

A2: 3 of 3 with the new text, and 3 of 3 with 8.3.0 as well: the three fixtures were too small to tell the two apart. What
the new text adds on them is the recorded `at: call-site` proof. Whether a builder finds more is left to A7.

## Step 2, measured

- A3: 13 of the 17 plans are in today's format. With `shows` and `picture` filled from what their checks really write, 16 of
  71 places were refused: 12 that no case draws, 4 Flows rows that are no single screen (one of them a cell naming two
  places, since handled). No picture that exists was missed. A row that is no screen is answered by `n/a: no screen`.
- A4: two plans rewritten by a session that had not seen the verdicts; in both, the state that failed round 1 is on a case.
  On one of them the session first answered the whole plan with `n/a` ("the judge looks later"); the plan text now refuses
  that, and the retry drew. The kernel cannot tell an honest `n/a` from a lazy one.
- The accessory bar that failed was missing only on a simulator. A preview snapshot may not draw a keyboard at all, so a
  named case is no proof the fault would be seen.
- Not measured: a builder opening its pictures (`seen[]`).

## Step 3, built and measured

`design_source` and `design_check` sit in the plan's frontmatter, not in the profile: the planner reads the code and may not
write the profile, so a refusal there could not have been met. The builder reads them from the plan, so no order field was added.

A5, one screen on three small web projects, one builder a side, graded by the session that wrote the texts (not blind):

| Project | 8.3.0 | New |
|---|---|---|
| With tokens | no raw value | no raw value |
| Screens, no tokens | one new size | two new sizes, no new colour |
| Empty | a style file of raw colours | one roles file; button text 4.02 to 1, and 4.5 or more on a rerun after the text asked for it |

**The bar was not met:** better on one project of three, and slightly worse on another. 8.3.0 already reused what these small
projects held. The owner decided to keep the starter roles: the empty project is the one case the new text did better on.

- Six builders run side by side restored each other's files from the same `/tmp` backup. The builder text now forbids a backup copy.
- With pictures to draw, all three new builders opened all three; this was the gap left by step 2. None reported a fault.
- Cost per slice $0.27 to 0.30 against $0.19 to 0.22, with steps 1 to 3 together. A8 allows 10% more builder tokens; these slices
  are too small to say how it scales.

## Step 4, built and measured

The pictures are listed on the evaluate order, not in the round record: a project with no round checks has no record, and the
order is drafted after every check has written its pictures. The refusal sits where every pass is checked, the gate agent's too.

A6, on 20 real screenshots from earlier runs (10 with a fault, 10 sound), one judge a side, picked and labelled by the session
that wrote the text:

| | 8.3.0 | New |
|---|---|---|
| Faults named | 6 of 10 | 9 of 10 |
| False alarms | 0 of 10 | 0 of 10 |

The bar was met, so a pass over an unopened picture is refused. The three faults only the new text named were two buttons with
one name (two pictures) and a cut title. The one it let through was a floating bar over content that can be scrolled. One run a
side; the judge had the pictures only, not the app.

## What the review changed

| The first draft | Why it was not an upgrade | Now |
|---|---|---|
| The judge is told to open every picture | judges open tens per round already; the fault was found, a round late | the builder sees quick pictures (3); the judge's text is only corrected (5) |
| `flow-undriven`: a column, and the judge checks for stand-ins | the same reader at the same moment as today | a proof at the call site, at build time, listed by the kernel (1) |
| "One case has the largest text with the fullest state", called machine-checkable | a machine cannot read that from a sentence | states and overlays are names the kernel matches (2) |
| The judge's "never colour or position" left standing | contradicts the new questions | amended (5) |
| A plan refused twice means the rule is wrong | loosens a check to make it green | refusals go to a person; a rule changes only with a fixture |
| A5 and the real runs had no baseline | a figure alone is not "better" | every figure is taken with the old texts too |
| Look first, checks later | the order followed the question asked, not the evidence | checks first |
