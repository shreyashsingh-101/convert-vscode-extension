# Convert extension handoff

## Start here

Version **0.0.10 preview**. The last reviewed checkout was on `work` at WIP commit `acd8bc997460a993dfc84bc31388ec2302aa4125`, with further local edits and new files. The current review includes those edits. A checkout of the WIP commit alone is incomplete.

When moving platforms, transfer the full source tree including new files under `media/`, `src/` and `tests/` and the root Markdown files. A plain `git diff` omits untracked files. Exclude private transcripts, local credentials, `.convert/`, installed dependencies and generated output. On arrival, compare the file inventory with [AGENTS.md](AGENTS.md), install with `npm ci` and run the verification commands there.

**Next step** — the user runs [MANUAL_TESTING.md](MANUAL_TESTING.md) in the Extension Development Host. Record failures with the checklist ID, platform, VS Code version, reproduction steps and redacted evidence. Reproduce confirmed issues with automated fixtures before changing behavior. The current review has no release or publication step.

## What landed

The WIP already contained the permanent tree, picker, Explorer command and initial implementations of the coordinator, profiles, memory and history. Subsequent work completed integrations, corrected compile errors and added regression coverage. See [implementation status](IMPLEMENTATION.md) and [preview changes](CHANGELOG.md).

- **Files and selection** — All three input paths validate local JS/CSS. Tabs sync the MCP file queue. Request IDs and parent checks discard stale list results. Changing accounts clears dependent fields and code. Keyboard navigation works in dropdowns. Push confirmation checks for changed files or targets.
- **Connections** — Named API-key and OAuth profiles use SecretStorage. Migration covers legacy global state, secrets and webview state. The initiating OAuth window completes its own exchange when another window receives the callback. Caches include parent IDs.
- **MCP** — One public loopback endpoint per configured port, default 8765. The coordinator verifies ownership, signs private calls and takes over after owner exit. Use `list_sessions` and pass `windowId` in tool arguments. Restarts preserve the window ID. Health checks have timeouts and malformed or oversized requests are handled.
- **Memory** — Four scopes, searchable notes, tags, verification metadata, revision history, credential checks, MCP discovery and management actions. The sidebar **AI memory** menu supports review, content edits, deletion and JSON transfer.
- **Code and workflow** — Remote JS and CSS are captured before writes and restores, including supported generic MCP updates. Snapshot history retains 30 entries per target. New editor directories protect saved drafts and cancelled tab closure stops reopening. Recents, pins, permission checks and confirmed Git branch/folder mappings are per profile. Matching can use previous upload directories.
- **Appearance and wizard** — Classic plus Modern, Ocean, Grove, Iris and Ember. Shared styles cover the sidebar and wizard, compact layouts and keyboard focus. Reopening the wizard preserves the existing draft. Finish or close it before changing connections or creating in another project.

## Data boundaries

| Location | Contents |
| --- | --- |
| VS Code SecretStorage | Profile credentials, OAuth account metadata and temporary login state |
| Workspace state and webview state | Last connection, selections, tab state, upload paths and local server configuration |
| Extension global storage | Profile metadata, local memory, target mappings, snapshot history and private MCP window registry |
| Workspace `.convert/` | Per-profile, per-window editor drafts. Reopening creates another directory. Keep wanted drafts before cleaning up. |
| External Codeflame folder | **Run Server** writes its `config.json` and starts `npm start` |

A connection name and a VS Code window ID identify different things. Check both before reproducing routing issues. Global memory is shared across connections. Use synthetic notes only for scope tests.

## Evidence and remaining questions

The last application run passed 21 Node tests, compilation, lint, unused-local/parameter checks and Git whitespace checks. An additional ad hoc headless Chromium sweep exercised both webviews at 240, 320, 500 and 900 px with simulated light, dark and high-contrast classes. That sweep is separate from the checked-in npm suite.

- Native gestures, keychain migration, OAuth callback delivery, actual MCP clients, Git checkout prompts, visual parity and remote writes await desktop verification. The README callback now matches the extension constant. Confirm it against the registered OAuth application before live sign-in.
- **Single-panel drop** remains deferred. VS Code 1.151.0 delivered zero drag events to the sidebar in the previous desktop test. Focus, overlay and Shift experiments failed. Recheck [VS Code issue 339036](https://github.com/microsoft/vscode/issues/339036) and [PR 344153](https://github.com/microsoft/vscode/pull/344153) before revisiting. Retain the second panel.
- **Codeflame replacement** remains lowest priority. The external builder and browser rules are absent from this checkout. Obtain a representative project before comparing build output, browser injection or navigation behavior.
- The release decision is pending user acceptance. No testing VSIX is needed.
