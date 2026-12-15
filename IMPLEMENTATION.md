# Convert extension implementation checklist

Updated 2026-12-16. Base commit `f7267b6`. Work is in the working tree. Read this file and check `git status` before resuming. Keep this list current after each milestone.

## Resume here

**Test with F5 in the Extension Development Host. Ask the user to verify desktop gestures there. Do not build a VSIX for testing.** The existing 0.0.10 VSIX predates the latest edits. The user tested it and the development host. The picker worked but dragging from VS Code Explorer showed only a cursor, with no overlay even with Shift.

The installed VS Code 1.151.0 has the drag monitor but lacks the relay proposed in [VS Code PR 344153](https://github.com/microsoft/vscode/pull/344153). See [issue 339036](https://github.com/microsoft/vscode/issues/339036). A blocked drag cannot be recovered by JavaScript inside the sidebar. Latest source claims dragenter in capture phase and provides Explorer → Add to Convert for multiple selected files. Confirm both in the dev host. Next milestone is shared MCP.

Run `npm test` (includes compilation), `npm run lint` and `git diff --check`. For packaging use `vsce package --no-dependencies --out <new-versioned-path>` after checking package.json, package-lock.json, the sidebar footer and existing output paths. The local 0.0.9 VSIX was rebuilt from the base commit after packaging initially reused its name. Its extension files match the installed 0.0.9, excluding manifest formatting and installation metadata.

## 1. One sidebar for code and file selection

- [x] Remove the separate convertDropZone tree and keep convertSidebar. Handle drops throughout a code tab, including when files are already listed.
- [x] Support Explorer multi-file URI lists, ResourceURLs, absolute paths and a native multi-file picker. Validate local files before adding them. Do not upload on drop.
- [x] Reject late picker responses when the selection changes. Replace the MCP fallback file list as tabs change. Keep image, server and AI tabs separate.
- [x] Test the real sidebar script in jsdom and file resolution on disk. See tests/sidebar.cjs and tests/codeFiles.cjs.
- [x] Add Explorer context menu, startup handshake and capture-phase drag handlers. Five automated tests passed. Synthetic events cannot test Electron delivery.
- [x] User confirmed Add to Convert works. Shift-drop still fails on VS Code 1.151.0 with a drop cursor and no sidebar overlay. The user starts dragging before pressing Shift.
- [x] Development-only Drop diagnostics in the Files section collects counts, Shift state, known transfer formats, modal and tab state, parsed path counts and validation results. No paths or file contents are logged.
- [x] User's VS Code 1.151.0 trace shows zero dragenter, dragover, dragleave and drop events. Removed unrelated pointer logging. Direct webview drops remain blocked on this build.
- [x] Added opt-in temporary native tree in src/services/session/nativeDrop.ts. The default layout stays single-view. No Shift needed on the native target.
- [x] User verified manual native drop but wants fewer clicks. Shift-hover produced ordinary pointer movement with buttons=0. An HTML overlay cannot receive blocked drops. Claude Code users report the same problem (anthropics/claude-code#100023).
- [x] Added experimental convert.fileDropMode. Automatic uses the VS Code focusedView key for Explorer and Open Editors. Always keeps the native target available on code tabs. Manual retains the button. Tests cover file routing, cancellation and mode-dependent focus.
- [ ] Restart F5 with Explorer and Convert side by side. Start dragging without clicking Drop files or holding Shift. Confirm the native target appears on Explorer focus, accepts multiple files and disappears when Convert regains focus. Verify the always and manual modes. Desktop focus timing and view placement require a live test.

## 2. Stable MCP across VS Code windows

- [ ] Replace preferred-port increments in src/services/mcp/server.ts with one configurable loopback port (default 8765). Separate configured port from per-window runtime health in sessionStore.ts. Ignore previously drifted status ports.
- [ ] Implement owner election, authenticated local window registration and RPC forwarding. Verify owner identity, report unrelated port conflicts and handle simultaneous starts, host exit and recovery. Never silently change the public URL.
- [ ] Give each window a stable target for its lifetime. Expose list_sessions and explicit session targeting. Reject ambiguous writes. Ensure commands use the target window's own selection and files, including after failover.
- [ ] Test two workspaces, two windows on one workspace, restart, host close, unrelated busy port and stale sessions. Verify existing single-window clients and health checks.

## 3. Named connections

- [ ] Introduce profile IDs, labels, OAuth client IDs and API key login. Store credentials per profile in SecretStorage. Migrate legacy credentials once and verify before removing old copies from global and webview state.
- [ ] Show active, connected, unverified and re-login states separately. Add switch, add, rename, edit, logout and delete. Preserve account selection within each OAuth profile.
- [ ] Scope selections, caches, file memory, editor sessions and MCP commands by profile and window. Audit convertAuth.ts, messageHandler.ts, convertCommands.ts and media/script.js. Prevent delayed responses or writes reaching another account. Test two simultaneous logins.

## 4. AI memory

- [ ] Add local searchable entries with global, profile, project and experiment scopes, tags, source, verification date and edit history. Coordinate writes across windows. Keep credentials out and treat retrieved notes as data.
- [ ] Add MCP search, read, save, update, list, delete and context summary tools. Include discovery instructions and a resource. Provide review, edit, delete, import and export controls.
- [ ] Test a verified goal creation recipe in a fresh AI chat and verify client isolation. Do not promise automatic use by every AI client.

## 5. Classic and Modern UI

- [ ] Preserve Classic by default. Add a persistent theme switch, shared design tokens, compact Modern sidebar and matching create wizard. Both themes must expose the same features.
- [ ] Check narrow widths, keyboard navigation, light, dark and high contrast. Preserve unsaved state when toggling themes.

## 6. Approved workflow additions

- [ ] **Local rollback without a diff view.** Before variation or global JS/CSS writes, fetch and save both remote fields locally by profile, account, project, experiment and variation. Cover editor, file and MCP push paths. Fail clearly if the backup fails. Confirm target and timestamp before restoring and back up the pre-restore state. Test empty fields and failed writes.
- [ ] **Recents and favourites.** Restore complete targets per profile, support pin/unpin, remove stale entries, and verify permissions before switching.
- [ ] **Branch and folder mapping.** Use VS Code Git branch information when available. Prefer confirmed repository + branch bindings, then explicit folder bindings. Suggest candidates from normalized test codes, experiment titles and prior successful upload paths (see rememberUploadedFiles). Confirm approximate matches and conflicts before saving. Re-evaluate on checkout without auto-pushing. Keep credentials outside repositories.

## 7. Low priority preview investigation

- [ ] Inspect Codeflame build behavior and browser rules before replacing anything. Prototype bundling and watching JS/CSS inside the extension, launching an isolated installed browser via bundled Playwright Core and injecting only into approved target pages. Reapply on navigation, reload on JS changes and replace styles on CSS changes. Check CSP, SPA navigation, authentication, timing, cleanup and duplicate injection. Keep the existing server workflow available during evaluation.
- [ ] No external server or browser add-on should be required for the prototype. An arbitrary existing browser tab still requires browser cooperation.

Code diff, templates, QA checklists, snippets, separate pre-push checks and quick actions are outside the approved scope.
