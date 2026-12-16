# Convert extension implementation status

Review baseline `acd8bc997460a993dfc84bc31388ec2302aa4125`. The working tree continues that commit. Validation uses fixtures, mocked VS Code and Convert APIs, and local HTTP listeners. Desktop acceptance is reserved for a combined user test.

| Area | Implemented | Verification |
| --- | --- | --- |
| Code file selection | The permanent native **Files Drop Zone**, the multi-file picker and the Explorer action **convert vscode extension** use the local JS/CSS validation path. Single-sidebar dragging is deferred. | Automated URI, cancellation, file validation, startup delivery and stale picker tests. Electron gesture delivery still needs the user's installation. |
| Shared MCP | The application setting `convert.mcpPort` defaults to 8765. Windows elect the listener by binding the port, verify the owner, sign private RPCs and enumerate window IDs with `list_sessions`. Multiple windows require explicit targeting. | Loopback tests cover simultaneous startup, routing, owner exit, foreign listeners, stale registry entries, single-window calls and endpoint health. Actual extension-host teardown and restart remain desktop checks. |
| Named connections | Profile-specific SecretStorage, verified legacy key migration, connection controls and window-local runtime selections. The originating OAuth flow keeps its verifier and receives its matching redirect through SecretStorage, including when the redirect opens another window. | Tests cover concurrent mocked OAuth logins, opposite-window callback delivery, independent profile selection, and legacy storage. Real VS Code keychain migration and browser redirects are unverified. |
| AI memory | Local global, profile, project and experiment scopes, tags, sources, verification dates and revision history. MCP advertises search, CRUD, context summary and a guidance resource. **AI memory** supports review, content edits, deletion and JSON import/export. | Tests cover isolation, blocked fixture secrets, atomic imports and discovery/retrieval through the HTTP endpoint. Actual client use of discovery instructions is unverified. |
| Appearance | Classic is the default. Modern, Ocean, Grove, Iris and Ember use a shared stylesheet for the sidebar and creation wizard. The application setting persists across windows. Theme changes update the open documents in place. | Sidebar tests cover all six options and queued files. Automated Chromium checks cover sidebar and wizard draft retention and horizontal overflow at 240, 320, 500 and 900 px using simulated VS Code theme classes. Native theme rendering remains a desktop check. |
| Code history | Editor, file push and generic MCP code-update paths capture remote JS and CSS before writing. Snapshots are keyed by profile, account, project, experiment and variation/global target. **Restore snapshot…** confirms the target and timestamp and backs up the current pair before restoring. | Each editor opening uses its own draft directory under the workspace’s `.convert` folder. Cancelled tab closure stops the operation. Mocked tests cover both fields, empty values, partial updates, foreign snapshots, corrupt backup storage and failed remote writes. Unrecognized response shapes and mixed variation changes stop the operation. |
| Recents, favourites and mapping | Complete targets are recorded per profile. The picker supports pinning, removal and access-checked switching. Confirmed repository/branch mappings take precedence over folder bindings. Suggestions use normalized branch/folder and experiment names and successful upload directories. Checking out a branch can prompt for a switch. | Mocked tests cover branch precedence, cancellation, inaccessible targets, pinning and stale-entry removal. Live Git checkout and sidebar synchronization remain desktop checks. |

## Review fixes

- Selection updates invalidate dependent IDs and labels. Account-scoped list caches, request IDs and closed-tab checks prevent delayed dropdown updates from being applied to another target. Keyboard controls support arrow navigation, selection and dismissal.
- Upload confirmation rechecks the file list and destination. MCP fallback files are tied to the selected target. Successful upload history uses the submitted paths.
- The wizard initializes on its ready message. Reopening an active draft reveals it and protects its original project. Remote code is validated before opening replacement editor tabs.
- MCP keeps its window ID across restarts, coalesces concurrent restart calls, times out health requests and handles malformed or oversized requests.

See [HANDOFF.md](HANDOFF.md) for the review baseline and [MANUAL_TESTING.md](MANUAL_TESTING.md) for open desktop checks.

## Codeflame investigation

The existing server action materializes the selected configuration, updates the configured external server's `config.json` and runs `npm start` in its folder. This repository contains the extension side of that integration. The external build implementation and browser rules are unavailable in the checkout. The replacement prototype, navigation/CSP behavior and comparison against actual server output are deferred pending a representative Codeflame project. The current Server tab continues to use the existing workflow.

## Verification commands

Run `npm test` for compilation and the automated suite, `npm run lint` for TypeScript linting, and `git diff --check` for tracked patch whitespace. Testing uses the development checkout. Desktop testing and packaging are separate from these checks.
