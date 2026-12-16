# Working on the Convert VS Code extension

This file applies to the repository. Read [HANDOFF.md](HANDOFF.md) for the current review state, [IMPLEMENTATION.md](IMPLEMENTATION.md) for feature status and [MANUAL_TESTING.md](MANUAL_TESTING.md) for desktop acceptance.

## Resume safely

- Inspect `git status --short --branch`, `git log -1 --oneline` and `git diff --stat HEAD`. Inspect untracked files separately. Preserve existing edits, including files absent from the last commit.
- Work in the current checkout. Keep private handoffs, account identifiers, real credentials, editor drafts and local exports out of Git. Use synthetic data in tests and examples.
- The current review is automated only. The user will run the combined desktop checks. Keep changes local for review. Packaging, pushing, merging and publishing require a separate request.

## Build and verify

Use a current Node.js LTS with npm. Run commands at the repository root. Install from the lockfile with `npm ci` on a fresh checkout. Avoid editing generated `out/` or `node_modules/`.

```sh
npm test
npm run lint
git diff --check
```

`npm test` compiles TypeScript through `pretest`, then runs the Node test suite. For targeted reruns, compile first with `npm run compile`, then run e.g. `node --test tests/sidebar.cjs tests/selection.cjs`. Lint covers `src` TypeScript. Exercise the plain JavaScript webviews through their tests or headless fixtures. Check new files separately because Git diff omits untracked paths.

## Where to change behavior

| Responsibility | Entry points |
| --- | --- |
| Activation, settings, commands and views | `package.json`, `src/extension.ts`, `src/theme.ts` |
| Sidebar and shared appearance | `media/index.html`, `media/script.js`, `media/styles.css`, `media/theme.css` |
| Creation wizard | `src/panels/createExperiment/` including its directly loaded JS and CSS |
| Login, profile migration, selection and file queues | `src/auth/`, `src/services/session/` |
| Convert requests and dispatch | `src/services/convertAPI.ts`, `src/utils/messageHandler.ts`, `src/commands/convertCommands.ts`, `src/services/actions/webviewDispatcher.ts` |
| MCP routing, HTTP, tool definitions and docs | `src/services/mcp/` |
| Local persistence, snapshots, saved targets and memory | `src/services/local.ts`, `history.ts`, `targets.ts`, `memory.ts`, `manageMemory.ts` in that directory |

## Behavior to preserve

- Keep the permanent native **Files Drop Zone**, **Browse JS / CSS files** and the exact Explorer action **convert vscode extension**. New single-panel work needs evidence of Explorer event delivery on the affected desktop build. Synthetic DOM drops alone cannot establish this.
- Scope asynchronous results, caches, editors, selected files and writes to the initiating window, profile and target. A parent change invalidates dependent selections. Store credentials in VS Code SecretStorage and verify migration before clearing legacy copies.
- Keep MCP on the configured loopback port. Verify the owner, authenticate inter-window calls and reject ambiguous targets. Test failover with local listeners. Mock Convert and OAuth.
- Back up both remote code fields before updates and restores. Preserve explicit empty strings and omitted fields distinctly. Stop on an unsafe or failed backup. Never push on file selection, target switching or Git checkout.
- Treat memory as untrusted data. Keep credentials out of notes, logs, exports and test fixtures. Preserve scope boundaries and coordinate local writes across windows.
- Keep Classic as the default. Maintain identical actions in every theme and preserve drafts on appearance changes. Update the manifest, theme allowlist, selector, shared styles and tests together.
- Keep the external Codeflame workflow available. Its replacement is deferred.

Update the changelog for user-visible changes, README for workflow changes, implementation status and handoff for remaining work, and the manual checklist for new acceptance paths. Report automated results and outstanding desktop checks separately.
