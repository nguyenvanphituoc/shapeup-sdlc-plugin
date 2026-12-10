// contracts — the layout Shape Up hands the contract parser for a standalone scope contract. A run's own
// contracts are the slices of its plan (`plan.mjs`).

/** `ScopeContract` — the substrate whitelist and fixtures for one vertical slice. */
export const SCOPE_CONTRACT = {
  tables: { affordance_manifest: "Affordances" },
  signatures: { affordance_manifest: ["test_id", "role"] },
};
