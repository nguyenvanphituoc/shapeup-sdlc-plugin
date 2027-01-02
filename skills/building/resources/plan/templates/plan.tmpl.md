---
schema_version: 1
feature: FEATURE_SLUG
entry_point: "[the composition root every slice attaches to]"
design_source: "[the files the look comes from, as [a, b]; or none: <what was looked for>]"
design_check:
---

# Plan — [feature]

[Two or three sentences: what changes for the user, and where in the code.]

## Requirements

| req | clause | source |
|---|---|---|
| REQ-1 | [one atomic clause] | [R1 of the shaping document, or "pitch"] |

## Cases

Every requirement answers all five kinds: `happy`, `boundary`, `invalid`, `state`, `failure`. A kind that
does not apply is a row whose check is `n/a: <reason>`. `runs` is empty, or `round` for a slow check that runs once per round.

`shows` and `picture` are for a case that draws a screen: the place, its states and overlays (`P1: empty + toast`), and the
file the check writes. Optional `surface` and `seed` columns name the profile surface and seed profile (blank = profile default; `none` skips seeding).

| case | req | kind | given | expect | check | runs | surface | seed | shows | picture |
|---|---|---|---|---|---|---|---|---|---|---|
| REQ-1.1 | REQ-1 | happy | [input] | [result] | [a command that exits 0 when it holds] | | | | | |
| REQ-1.2 | REQ-1 | boundary | [the edge value] | [result] | [command] | | | | | |
| REQ-1.3 | REQ-1 | invalid | [wrong type, missing, not a number] | [rejection] | [command] | | | | | |
| REQ-1.4 | REQ-1 | state | | | n/a: [reason] | | | | | |
| REQ-1.5 | REQ-1 | failure | | | n/a: [reason] | | | | | |

## Flows

One row per affordance the user touches, from the breadboard's Places and UI affordances.

`states`, `over it` and `first` are said once per place, on any of its rows.

| place | affordance | calls | states | over it | first | slice |
|---|---|---|---|---|---|---|
| n/a: [reason, for work with no user surface] | | | | | | |

## Slices

A slice is what one worker builds and what the write fence lets it write: name the files, never a glob. Its
checks are those of its requirements' cases, so each requirement belongs to exactly one slice. One slice is
the normal plan; a second is for work that can be built at the same time.

| slice | reqs | files | depends_on | entry_call_site |
|---|---|---|---|---|
| S1 | [REQ-1] | [parse.mjs, parse.test.mjs] | | [where the entry point calls it, or n/a: reason] |

## Risks

| risk | answer | cut |
|---|---|---|
| [a rabbit hole or no-go from the pitch] | [how it is handled] | |
