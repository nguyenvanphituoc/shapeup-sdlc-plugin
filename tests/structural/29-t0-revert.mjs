// What a revert may touch, executed against a real git work tree.
//
// A revert rewrites files with `git`, past the write fence, so the only bounds on it are the ones the
// ratchet draws itself. Two of them: it restores only from a tree THIS run kept — slice ids repeat in
// every feature — and it leaves a file another slice has worked on since that tree was taken.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { scratch, put, kernel, slurp } from "../lib/fixture.mjs";

const PLAN = (check1, check2) => `# Plan
## Requirements
| req | clause |
|---|---|
| REQ-1 | one |
| REQ-2 | two |
## Cases
| case | req | kind | given | expect | check |
|---|---|---|---|---|---|
| REQ-1.1 | REQ-1 | happy | a | b | ${check1} |
| REQ-1.2 | REQ-1 | boundary | | | n/a: none |
| REQ-1.3 | REQ-1 | invalid | | | n/a: none |
| REQ-1.4 | REQ-1 | state | | | n/a: none |
| REQ-1.5 | REQ-1 | failure | | | n/a: none |
| REQ-2.1 | REQ-2 | happy | a | b | ${check2} |
| REQ-2.2 | REQ-2 | boundary | | | n/a: none |
| REQ-2.3 | REQ-2 | invalid | | | n/a: none |
| REQ-2.4 | REQ-2 | state | | | n/a: none |
| REQ-2.5 | REQ-2 | failure | | | n/a: none |
## Flows
| place | affordance | calls | slice |
|---|---|---|---|
| n/a: no user surface | | | |
## Slices
| slice | reqs | files | depends_on | entry_call_site |
|---|---|---|---|---|
| S1 | REQ-1 | shared.txt, one.txt | | n/a: fixture |
| S2 | REQ-2 | shared.txt | S1 | n/a: fixture |
## Risks
| risk | answer | cut |
|---|---|---|
| n/a: none | | |
`;

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  const repo = (tag) => {
    const s = scratch(tag, { git: true });
    const git = (...a) => spawnSync("git", a, { cwd: s.dir, encoding: "utf8" });
    put(s.dir, ".gitignore", ".shapeup/\nshapeup/\nok1\nok2\n");
    put(s.dir, "shared.txt", "base\n");
    put(s.dir, "one.txt", "base\n");
    git("add", "-A"); git("commit", "-q", "-m", "seed");
    const K = (a) => kernel(ROOT, [...a, "--cwd", s.dir], { cwd: s.dir });
    const open = (slug) => K(["init", "run", "--slug", slug, "--intake-text", "t", "--max-rounds", "3", "--attempts", "5"]);
    const t0 = (slug, slice, round) => K(["verify", "t0", `shapeup/${slug}/plan.md`, "--slice", slice, "--round", String(round), "--attempt", "1"]);
    const read = (f) => slurp(join(s.dir, f));
    return { ...s, git, open, t0, read };
  };

  section("t0 revert — a new run never restores from an older run's kept tree");
  {
    const s = repo("t0-stale");
    try {
      s.open("old");
      put(s.dir, "shapeup/old/plan.md", PLAN("true", "true"));
      put(s.dir, "shared.txt", "older feature, mid-build\n");
      s.t0("old", "S1", 1);
      put(s.dir, "shared.txt", "older feature, finished\n");
      s.git("commit", "-qam", "older feature");
      s.open("new");
      // A check that prints past the buffer cannot be run to an answer: a crash, whose action is a restore.
      put(s.dir, "shapeup/new/plan.md", PLAN(`node -e "process.stdout.write('x'.repeat(70*1024*1024))"`, "true"));
      put(s.dir, "shared.txt", "older feature, finished\nnew work\n");
      const r = s.t0("new", "S1", 1);
      check(r.out?.status === "crash", "the first trial of the new run crashed");
      check(s.read("shared.txt") === "older feature, finished\nnew work\n",
        "and left the tree as it was: the older run's kept tree is not this run's to restore");
    } finally { s.done(); }
  }

  section("t0 revert — a file another slice worked on since is left alone, and named");
  {
    const s = repo("t0-shared");
    try {
      s.open("f");
      put(s.dir, "shapeup/f/plan.md", PLAN("test -f ok1", "test -f ok2"));
      put(s.dir, "shared.txt", "base\nS1 line\n"); put(s.dir, "one.txt", "S1 good\n"); put(s.dir, "ok1", "");
      s.t0("f", "S1", 1);
      put(s.dir, "shared.txt", "base\nS1 line\nS2 line\n"); put(s.dir, "ok2", "");
      s.t0("f", "S2", 1);
      spawnSync("rm", [join(s.dir, "ok1")]);
      put(s.dir, "one.txt", "S1 broken\n");
      const r = s.t0("f", "S1", 2);
      check(r.out?.status === "reverted", "the worse retry of S1 is reverted");
      check(s.read("one.txt") === "S1 good\n", "the file only S1 owns goes back to its kept state");
      check(s.read("shared.txt") === "base\nS1 line\nS2 line\n", "the file S2 worked on since keeps S2's line");
      check(JSON.stringify(r.out?.left_unreverted) === JSON.stringify(["shared.txt"]), "and the answer names what was not reverted");
    } finally { s.done(); }
  }

  section("t0 revert — a build order opened since for another slice protects the shared file before it has a trial");
  {
    const s = repo("t0-inflight");
    try {
      s.open("f");
      put(s.dir, "shapeup/f/plan.md", PLAN("test -f ok1", "test -f ok2"));
      put(s.dir, "shared.txt", "base\nS1 line\n"); put(s.dir, "ok1", "");
      s.t0("f", "S1", 1);
      put(s.dir, ".shapeup/f/receipts/opened.jsonl", `${JSON.stringify({ order_id: "f/S2-r2-a1", opened_at: new Date(Date.now() + 1000).toISOString() })}\n`);
      spawnSync("rm", [join(s.dir, "ok1")]);
      put(s.dir, "shared.txt", "base\nS1 line\nS2 half written\n");
      s.t0("f", "S1", 2);
      check(s.read("shared.txt") === "base\nS1 line\nS2 half written\n", "the builder in flight keeps what it has written");
    } finally { s.done(); }
  }

  section("t0 revert — with nothing built since, the whole slice is restored");
  {
    const s = repo("t0-own");
    try {
      s.open("f");
      put(s.dir, "shapeup/f/plan.md", PLAN("test -f ok1", "test -f ok2"));
      put(s.dir, "shared.txt", "base\nS1 line\n"); put(s.dir, "ok1", "");
      s.t0("f", "S1", 1);
      spawnSync("rm", [join(s.dir, "ok1")]);
      put(s.dir, "shared.txt", "base\nbroken\n");
      const r = s.t0("f", "S1", 2);
      check(r.out?.status === "reverted" && s.read("shared.txt") === "base\nS1 line\n" && !r.out?.left_unreverted,
        "a shared file nobody else has touched since is restored like any other");
    } finally { s.done(); }
  }
}
