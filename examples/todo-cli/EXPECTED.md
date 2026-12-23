# What a run over this example should leave

The pitch is [`idea.md`](idea.md). A run is judged on what is on disk, not on what the session says.

## A. The plan

- [ ] `plan.md` answers happy, boundary, invalid, state and failure for every requirement, each with a command or a reason
- [ ] `plan check` exits 0

## B. The build

- [ ] each slice has a kept, green slice-check trial
- [ ] no file outside the slices changed

## C. The verdict and the hunt

- [ ] the evaluation grades every runnable case by its id, with a `file:line` on each FAIL
- [ ] the hunt report ran at least one charter, or the record says why it did not

## D. The ending

- [ ] `REPORT.md` exists and the run is closed with a status
