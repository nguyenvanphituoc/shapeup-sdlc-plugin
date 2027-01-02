# Surface guide — mobile (simulator, emulator, device)

Use this guide when `payload.surfaces` names `simulator`, `emulator`, or `device`.

## Reach and exclusivity

- Mobile surfaces are `exclusive`: run one session at a time on the target device. Never run parallel sessions against the same simulator, emulator, or physical device.
- Read `payload.kb_rules_path` and `payload.surfaces[].driver` for the full path to the device tool. Run `payload.launch_cmd` (or the surface's `start` command) and confirm exit 0 and the first screen before concluding anything.

## Techniques by lens

- **Boundary overflow**: enter long text, emoji, negative/zero numbers, and unusual locale formats via the CLI driver; test keyboard overlap and small viewports.
- **Concurrency**: tap mutation buttons rapidly; trigger pull-to-refresh while a save request is in flight; toggle navigation tabs rapidly during submission.
- **State interruption**: background and foreground the app mid-form; rotate or kill-and-relaunch mid-wizard; drop network connectivity on save and restore it.
- **Cross-requirement journey**: create → edit → delete → recreate the same record across screens; return from a deep screen to verify list consistency.
- **No-go probing**: invoke deep links to excluded routes; send backend requests directly without the mobile client's UI guards.
- **Data residue**: sign out and sign in as another user on the same device; force-quit and relaunch, diffing every observed value against `.shapeup/<feature>/seed-manifest.json` (or a fresh seeded instance) before claiming persistence.

## Evidence capture (during clean repro)

Save artifacts directly inside `.shapeup/<feature>/qa/evidence/`:
- `screenshot`: real PNG/JPEG screenshot from the device driver.
- `ui-tree`: layout/accessibility tree dump after dismissing keyboard, sheets, dialogs, or toasts.
- `device-log`: captured crash/runtime log excerpt from the simulator, emulator, or device.
