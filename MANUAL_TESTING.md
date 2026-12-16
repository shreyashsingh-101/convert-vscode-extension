# Convert 0.0.10 preview — manual testing checklist

Run this against the complete working tree. Mark a box only after observing the expected result. Record failures, blocked checks and skipped optional integrations in the results table. All boxes start open because the automated suite does not verify desktop behavior.

| Run detail | Value |
| --- | --- |
| Date / tester | |
| OS / VS Code version | |
| Revision / local changes | |
| Window A / window B workspace aliases | |
| Test connection aliases / MCP client | |
| Starting theme / MCP port | |

**Test data** — Use an isolated VS Code profile, two disposable workspaces and two test connections with different accessible targets. Prepare a Git repository with two branches, two JS files, a CSS file, a text file, a duplicate selection, a filename containing spaces, an empty file and an image. Use recognizable dummy code such as a JS comment and a CSS comment. Keep secrets, private paths, actual account IDs and customer data out of this document.

**Write tests** — Sections 8–10 can change Convert data. Use an authorized disposable project with an inactive experiment and a test variation. Record the starting JS and CSS separately for both variation and global targets. Stop if the displayed connection or destination is unexpected. For unavailable integrations, mark the affected IDs blocked and continue with independent sections.

## 1. Launch and appearance

- [ ] **UI-01** From the repository root run `npm ci` on a fresh checkout, then `npm test`. Open the repository in VS Code, choose **Run Extension**, press F5 and open the Convert Activity Bar view in the development host. Both the sidebar and **Files Drop Zone** appear.
- [ ] **UI-02** Start with no theme override. Classic is selected. Switch using **Appearance**, then change `convert.theme` in Settings. Both controls agree and the selection survives a window reload.
- [ ] **UI-03** After choosing a test project, keep a wizard draft open, type an unsaved experiment name and queue a file in the sidebar. Run the matrix below. Verify both views change in place, preserve input and retain every action.
- [ ] **UI-04** Try narrow and wide sidebars, light, dark and high-contrast VS Code themes. Check long names, tab wrapping or scrolling, button labels, dialogs, toast visibility, disabled states, focus rings and footer overlap.
- [ ] **UI-05** Navigate controls with Tab and Shift+Tab. In a dropdown use arrows, Enter, Space and Escape. Verify selection, dismissal and visible focus.

| Appearance | Sidebar | Wizard | Draft and files preserved |
| --- | --- | --- | --- |
| Classic | ☐ | ☐ | ☐ |
| Modern | ☐ | ☐ | ☐ |
| Ocean | ☐ | ☐ | ☐ |
| Grove | ☐ | ☐ | ☐ |
| Iris | ☐ | ☐ | ☐ |
| Ember | ☐ | ☐ | ☐ |

## 2. Connections and migration

- [ ] **AUTH-01** If a disposable older installation is available, open its saved state in the preview before adding connections. Verify legacy authentication, client ID and account selection still work after two reloads. The saved key field stays masked or empty. Use a fresh test profile for the remaining checks.
- [ ] **AUTH-02** Add and rename a connection. Try a blank name and a case-insensitive duplicate. Only valid, unique names persist.
- [ ] **AUTH-03** Enter a test API key and account ID. Check the unverified status before **Load Projects** and verified status after success. Replace the key with a dummy invalid value, verify a clear failure, then restore a valid test key and reload.
- [ ] **AUTH-04** Add a second connection. Use **Change Client ID**, start OAuth, cancel, then retry. Verify the callback returns to VS Code, the expected accounts appear and the selected account survives a switch away and back.
- [ ] **AUTH-05** Start OAuth in two windows with different test connections. Complete in reverse order. Each window receives its own accounts. If an expired test token is available, verify the re-login status and recovery.
- [ ] **AUTH-06** Switch profiles with different selected targets and queued files. Verify each restores its own data. While a request or wizard is active, try switching. Check for an explicit block or safe completion without cross-profile results.
- [ ] **AUTH-07** Inspect visible fields, MCP profile listings, logs, exports and Git status for accidental credential exposure. Report only the affected surface, never the value.

## 3. Selection and file intake

- [ ] **FILE-01** Load projects, search by pressing Enter, then select an experiment and variation. Repeat with **Global JS and CSS**. Check the active summary and preview-link availability.
- [ ] **FILE-02** Change the account, project and experiment in turn. Dependent selections, editor indicators and stale files clear. Issue rapid searches, switch tabs and close a tab while results load. Only the latest matching response appears.
- [ ] **FILE-03** Drag multiple local JS/CSS files from Explorer onto the permanent **Files Drop Zone** without Shift. Repeat with files already listed. Verify order, spaces in paths, duplicate handling and no automatic upload.
- [ ] **FILE-04** With the sidebar initially hidden, right-click multiple files in Explorer and choose **convert vscode extension**. The sidebar opens and adds the selected files once.
- [ ] **FILE-05** Use **Browse JS / CSS files** to add multiple files and cancel a second pick. Try unsupported files and folders via the drop target. Only valid local JS/CSS files appear. Remove one file and verify the remaining list.
- [ ] **FILE-06** Add a second code tab. Queue different files, alternate tabs and close one. Check the correct queue and target each time. Try adding code from Image Upload, Server and AI / MCP. Those tabs must not receive a code queue.
- [ ] **FILE-07** Cancel a push confirmation. If the target or file list can be changed while the dialog is open, confirm afterward and verify the stale push is rejected.

## 4. Shared MCP and multiple windows

- [ ] **MCP-01** Open **AI / MCP**. Use **Check Status**, **Get MCP Config** and **Show MCP Logs**. Check transport, tools and active-session health. The default URLs are `http://localhost:8765/mcp` and `http://localhost:8765/health`.
- [ ] **MCP-02** Connect a desktop MCP client using the copied config. In a single window call `get_active_session` without a window ID. Verify the workspace selection. Check `list_profiles`, API documentation discovery and a read-only project listing.
- [ ] **MCP-03** Start a second host using the same VS Code profile and port. Try different workspaces and, where supported, two windows on the same workspace. Run `list_sessions`. Expect distinct window IDs and one owner. Verify each explicit `windowId` returns its own selection.
- [ ] **MCP-04** With two windows, omit the ID on `set_active_selection`, then try an unknown ID. Both requests must fail without changing either selection. Retry with a valid ID and verify only that window changes.
- [ ] **MCP-05** Restart MCP in one window. Verify the same window ID and port. Close the owner, wait a few seconds and reconnect. The survivor takes ownership at the same URL. The closed ID is rejected.
- [ ] **MCP-06** Set `convert.mcpPort` to an unused alternate port and restart all hosts. Verify config and health agree. In an isolated run, choose a port already occupied by a harmless test listener. Expect a visible conflict with no silent port increment. Restore the original setting.

## 5. AI memory

- [ ] **MEM-01** In a fresh MCP chat check discovery of `convert://memory/guide` and memory tools. Use `save_memory` to create distinct synthetic notes in global, profile, project and experiment scope. Include a tag, a source and a valid verification date on a sample goal recipe.
- [ ] **MEM-02** Use `search_memory`, `list_memories`, `get_memory` and `get_context_summary`. Search by title, tag and content. Open a fresh chat and explicitly request a search for the recipe. Verify the stored note is available.
- [ ] **MEM-03** Switch experiment, project and profile in turn. A narrower note disappears outside its scope, including direct lookup by ID. A global note remains visible. Save different notes concurrently in two windows and check both survive.
- [ ] **MEM-04** Use `update_memory` and **AI memory → Review or edit**. Verify content and revision history. Reject a duplicate title in the same scope, an invalid verification date and synthetic text such as `password=fixture-only`.
- [ ] **MEM-05** Export disposable notes to JSON outside the repository. Delete a test note and import it into the intended scope using a single-note file. Verify malformed or duplicate imports leave no partial entries. Test deletion cancellation and confirmed deletion via the UI and `delete_memory`.

## 6. Recents, favourites and Git mappings

- [ ] **MAP-01** Select two complete targets. Open **Recents & favourites**, pin one, reload, switch to it and unpin. Verify the full account, project, experiment and variation. A different connection has a separate list.
- [ ] **MAP-02** Try an inaccessible or removed test target. The switch fails and the previous selection stays intact. Remove the stale entry.
- [ ] **MAP-03** Use **Map folder** for target A and **Map branch** for target B in the same repository. Change branches and accept the prompt. The exact branch wins, and the unbound branch uses the folder mapping. Cancel another switch and verify the current target remains.
- [ ] **MAP-04** Try replacing a binding and cancel before confirming. Test a branch or folder named after a saved experiment and, after a successful test upload, its upload directory. Review suggestions and confirm before saving. Verify no checkout, mapping or suggestion pushes code.

## 7. Editor and creation draft checks

- [ ] **EDIT-01** Open variation and global editor files. Compare both JS and CSS to the remote fields. Edit without saving and try **Push Editor Changes**. The dirty-file warning prevents the write.
- [ ] **EDIT-02** Cancel closing a dirty editor while opening another target. The draft remains accessible. Save a local change without pushing, reopen and verify a new draft path and the original file contents on disk.
- [ ] **EDIT-03** Switch targets or close editor tabs, then try to push a stale editor session. Verify the operation stops or the control is disabled.
- [ ] **WIZ-01** Use **Create**. Exercise missing fields, URL normalization, Back and Next. Reopen **Create** during a draft. It retains the draft and original project. Try a different project and confirm the existing draft stays intact.
- [ ] **WIZ-02** Test searching locations, audiences and goals, adding and removing drafts, renaming Variation 1 and adding another variation. Compare the review summary against every step. Stop before submission unless using section 9.

## 8. Code writes and rollback — disposable project only

For each row use distinct marker content, verify the exact remote destination and compare **both** JS and CSS after the write. Select **Restore snapshot…**, check the target and timestamp, cancel once, then restore. Verify the prior pair and a new snapshot of the pre-restore state. Check that another target or profile cannot see that history.

| ID | Write path | Write verified | Restore verified |
| --- | --- | --- | --- |
| PUSH-01 | Sidebar files → variation | ☐ | ☐ |
| PUSH-02 | Sidebar files → global | ☐ | ☐ |
| PUSH-03 | Saved editor → variation | ☐ | ☐ |
| PUSH-04 | Saved editor → global | ☐ | ☐ |
| PUSH-05 | MCP `push_current_variation` and `push_global_code` with explicit target window | ☐ | ☐ |
| PUSH-06 | MCP `open_editor` then `sync_editor_files` | ☐ | ☐ |
| PUSH-07 | MCP `call_convert_api` using approved test variation and global update endpoints | ☐ | ☐ |

- [ ] **PUSH-08** Push JS alone and CSS alone. Omitted fields retain their previous contents. Clear one field and then both in saved editor files. Verify exact empty strings after write and after restoring a snapshot that originally contained empty fields.
- [ ] **PUSH-09** Try an empty upload file, a file over 200 KiB and a file removed after queuing. Check for a clear error and unchanged remote code. Confirm a successful upload restores its file list when reselecting the target.
- [ ] **PUSH-10** With a mock service or isolated failure fixture, simulate missing remote fields, an unavailable backup store and a failed remote write. The first two prevent writes. A failed remote write leaves the backup available. Use the automated history tests if fault injection is unavailable.

## 9. Creation, preview and images — disposable project only

- [ ] **CREATE-01** Submit the reviewed wizard once. Verify one experiment, intended locations, audiences, goals and variation names, and the correct sidebar selection. Check error recovery with a rejected fixture submission.
- [ ] **CREATE-02** Copy a variation preview link and check the base URL and experiment/variation IDs. Compare the MCP preview-link result. Global code should not produce a variation preview.
- [ ] **IMG-01** Select multiple test images, edit names and upload to the test project. Verify each status and returned CDN URL. Try an unsupported file and an image above 2 MiB. Cancel a picker, clear the queue and verify code-tab files remain intact.

## 10. Existing Codeflame integration — optional local fixture

- [ ] **SERVER-01** Use a disposable copy of an existing Codeflame setup. Check path validation, domain suggestions, variation entries, `clubJsCss` and `minimize`. Save, search and reload the config. **Preview Config** should leave the file on disk untouched.
- [ ] **SERVER-02** Use **Run Server** only on the copy. Verify the expected `config.json`, terminal working directory and startup. Stop the process. Check clear-current and clear-all behavior on disposable configs only.

## 11. Cleanup and results

- [ ] **END-01** Restore original remote test code and verify both fields. Remove disposable records where authorized. Stop test listeners and servers. Restore the initial port, appearance and Git branch.
- [ ] **END-02** In the disposable profile, cancel then confirm sign-out and connection deletion where prompts appear. Verify other connections remain usable. Try **Clear Project Details** and **Clear All Stored Data** only after preserving needed test state and server configs.
- [ ] **END-03** Review Git status, retain any wanted editor drafts and keep generated files, exports and sensitive logs outside the handoff. Record outstanding findings below.

| Check ID | Pass / fail / blocked / skipped | Expected and observed result | Reproduction or redacted evidence |
| --- | --- | --- | --- |
| | | | |
