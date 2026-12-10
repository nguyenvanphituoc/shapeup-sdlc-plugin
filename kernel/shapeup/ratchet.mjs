// ratchet — Shape Up's names for the core ratchet: the shadow-ref namespace and the stash label.
import { snapshot as snap, restore as rest, keptRef as kept } from "../core/ratchet.mjs";

// The run is part of the name: slice ids repeat in every feature, and a ref keyed by the id alone would hand
// one run the tree another kept.
const names = (runId) => ({ refNamespace: runId ? `refs/shapeup/${runId}` : "refs/shapeup", stashLabel: "shapeup" });

export const snapshot = (scopeId, cwd, runId) => snap(scopeId, cwd, names(runId));
export const restore = (scopeId, cwd, pathspec = [], runId) => rest(scopeId, cwd, pathspec, names(runId));
export const keptRef = (scopeId, runId) => kept(scopeId, names(runId).refNamespace);
