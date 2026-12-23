// ratchet — `keep(commit)` and `revert(commit)` for the slice-check attempt loop.
//
// WHY THIS FILE EXISTS.
//
// The attempt loop branched a red slice check two ways, and only one of them reverted anything:
//
//   • a trial that scored worse than the incumbent → `git stash push -u`;
//   • a red on the scope's OWN fixtures → "loop to the next attempt", and no revert at all.
//
// So the failing tree stayed on the branch, and attempt N+1's fresh, zero-memory subagent began
// from code it did not write, cannot see the history of, and is told about only through error
// strings. The paper's `revert(commit)` is the MORE COMMON branch, and it was the absent one.
//
// Under a ratchet there is one rule for both (see ``harness verify slice`` → `decideStatus`): keep the tree
// when the score strictly improved, restore the last kept tree when it did not.
//
// NO COMMITS ON THE BRANCH UNDER TEST. The harness's standing convention is that it never writes
// commits to the user's branch, so the snapshot is a `git stash create` object published under a
// SHADOW REF — `<namespace>/<scope_id>/kept`, the namespace being the caller's — which is invisible to `git log`, `git status` and
// every branch operation, and is reachable for `git restore` and for forensics afterwards.
//
// NON-REGRESSION. Every operation here is best-effort: outside a git work tree, with no
// `git` on PATH, or with no snapshot yet taken, the functions report `{ ok: false, reason }` and
// the caller proceeds exactly as it does today. A ratchet that can break a build by failing to
// take a snapshot would get the whole mechanism disabled, which costs more than it saves.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * Run one git subcommand, capturing its outcome. Never throws.
 * @param {string[]} argv - Git arguments (without the leading "git").
 * @param {string} cwd - Repository working directory.
 * @param {object} [env] - Extra environment variables.
 * @returns {{ok:boolean, stdout:string, stderr:string, status:(number|null)}} Trimmed output and
 *   the exit status; `ok` is true only on status 0.
 */
function git(argv, cwd, env) {
  const r = spawnSync("git", argv, { cwd, encoding: "utf8", timeout: 60_000, ...(env ? { env: { ...process.env, ...env } } : {}) });
  return {
    ok: r.status === 0,
    stdout: (r.stdout || "").trim(),
    stderr: (r.stderr || "").trim(),
    status: r.status ?? null,
  };
}

/**
 * The shadow ref a scope's kept tree is published under.
 * @param {string} scopeId - Scope id (e.g. "SC-02").
 * @param {string} refNamespace - The ref namespace the caller owns (under which the shadow refs are published).
 * @returns {string} The full ref name, with anything ref-unsafe in the id replaced by "-".
 */
export function keptRef(scopeId, refNamespace) {
  return `${refNamespace}/${String(scopeId || "unscoped").replace(/[^\w.-]/g, "-")}/kept`;
}

/**
 * Is `cwd` inside a git work tree with git available?
 * @param {string} cwd - Directory to test.
 * @returns {boolean} True when git can answer for this directory.
 */
export function isRepo(cwd) {
  return git(["rev-parse", "--is-inside-work-tree"], cwd).stdout === "true";
}

/**
 * One id for the files on disk right now, untracked ones included and ignored ones not: two equal ids are the
 * same code. Built in a throwaway index, so the user's own index and tree are never touched.
 *
 * @param {string} cwd - Repository working directory.
 * @param {string[]} [exclude=[]] - Folders whose content is not the code (the workflow's own files).
 * @returns {(string|null)} The id, or null when git cannot answer: unknown is never "unchanged".
 */
export function treeId(cwd, exclude = []) {
  if (!isRepo(cwd)) return null;
  const dir = mkdtempSync(join(tmpdir(), "tree-id-"));
  try {
    const env = { GIT_INDEX_FILE: join(dir, "index") };
    const own = resolve(cwd, git(["rev-parse", "--git-path", "index"], cwd).stdout);
    if (existsSync(own)) copyFileSync(own, env.GIT_INDEX_FILE);
    if (!git(["add", "-A", "--", "."], cwd, env).ok) return null;
    if (exclude.length && !git(["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", ...exclude], cwd, env).ok) return null;
    return git(["write-tree"], cwd, env).stdout || null;
  } catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * `keep` — publish the current TRACKED working tree as this scope's kept tree.
 *
 * `git stash create` builds the stash commit WITHOUT touching the index, the working tree, or the
 * stash list; `update-ref` then points the shadow ref at it. Nothing the user can see changes.
 *
 * TRACKED ONLY, and the limit is real rather than a nicety: `stash create` takes no `-u`, so a file
 * the attempt CREATED is not in the snapshot. {@link restore} therefore cannot remove it — which is
 * the behaviour that function already documents, stated here too so the pair reads honestly from
 * either end.
 *
 * @param {string} scopeId - Scope id the snapshot belongs to.
 * @param {string} cwd - Repository working directory.
 * @param {{refNamespace:string, stashLabel:string}} names - The shadow-ref namespace and the stash label the caller owns.
 * @returns {{ok:boolean, ref?:string, sha?:string, reason?:string}} `ok:true` with the ref and the
 *   snapshot commit sha; `ok:false` with a reason when git is unavailable, the directory is not a
 *   repo, or there was nothing to snapshot (a clean tree — the caller has nothing to restore to
 *   that HEAD does not already provide).
 */
export function snapshot(scopeId, cwd, { refNamespace, stashLabel }) {
  if (!isRepo(cwd)) return { ok: false, reason: "not a git work tree" };
  const created = git(["stash", "create", `${stashLabel}: kept tree for ${scopeId}`], cwd);
  if (!created.ok) return { ok: false, reason: created.stderr || "git stash create failed" };
  // An empty stdout means the tree is clean relative to HEAD — a legitimate state, not an error.
  const sha = created.stdout || git(["rev-parse", "HEAD"], cwd).stdout;
  if (!sha) return { ok: false, reason: "no commit to snapshot" };
  const ref = keptRef(scopeId, refNamespace);
  const updated = git(["update-ref", ref, sha], cwd);
  if (!updated.ok) return { ok: false, reason: updated.stderr || "git update-ref failed" };
  return { ok: true, ref, sha };
}

/**
 * `revert` — restore THIS SCOPE'S OWN FILES from its last kept snapshot.
 *
 * `git restore --source=<ref> --worktree -- <pathspec>`: it rewrites tracked files back to the kept
 * state and leaves the index and HEAD alone. It does NOT delete files created since the snapshot —
 * removing a file the harness cannot prove it created is not a revert, it is data loss, and the
 * attempt's own fixtures are what decide whether the leftover matters.
 *
 * THE PATHSPEC IS THE WHOLE POINT, and it used to be `.`. A scope's snapshot is a stash of the
 * ENTIRE tree, so a repo-wide revert rolled every other scope back to whatever state it happened to
 * be in when THIS scope last went green. With scopes building side by side that is silent
 * cross-scope data destruction, and no other control can see it: `sandbox-guard` fences the Edit and
 * Write tools, and this is a `git` subprocess. Measured directly — one scope's red attempt reverted
 * a neighbour's committed file back to the baseline while the neighbour was still working in it.
 *
 * Substrate globs are usable as git pathspecs unchanged (`src/parse/**`, `apps/web/cart/*.tsx`).
 * `allowed` only, never `shared`: a shared path is by definition one another scope may also be
 * writing, so reverting it is the very thing this bound exists to prevent. An empty pathspec
 * restores NOTHING and says so, rather than falling back to a repo-wide revert — a scope that
 * declares no writable surface has nothing of its own to roll back.
 *
 * @param {string} scopeId - Scope id whose kept tree should be restored.
 * @param {string} cwd - Repository working directory.
 * @param {string[]} [pathspec=[]] - The scope's `substrate.allowed` globs; the bound on what may be
 *   rewritten.
 * @returns {{ok:boolean, ref?:string, sha?:string, paths?:number, reason?:string}} `ok:true` when
 *   the tree was restored; `ok:false` with a reason when there is no snapshot yet (the first trial,
 *   by definition), no pathspec to bound the revert, or git refused.
 */
export function restore(scopeId, cwd, pathspec = [], { refNamespace }) {
  if (!isRepo(cwd)) return { ok: false, reason: "not a git work tree" };
  const paths = (pathspec || []).filter((p) => typeof p === "string" && p.trim());
  if (!paths.length) return { ok: false, reason: `no substrate pathspec for ${scopeId} — refusing a repo-wide revert` };
  const ref = keptRef(scopeId, refNamespace);
  const resolved = git(["rev-parse", "--verify", "--quiet", ref], cwd);
  if (!resolved.ok || !resolved.stdout) return { ok: false, reason: `no snapshot at ${ref}` };
  const restored = git(["restore", `--source=${resolved.stdout}`, "--worktree", "--", ...paths], cwd);
  if (!restored.ok) return { ok: false, reason: restored.stderr || "git restore failed" };
  return { ok: true, ref, sha: resolved.stdout, paths: paths.length };
}
