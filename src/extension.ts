import { currentTheme, setTheme } from "./theme";
import { Targets } from "./services/targets";
import { manageMemory } from "./services/manageMemory";
import { Memory } from "./services/memory";
import { profiles } from "./auth/profiles";
import * as vscode from "vscode";
import { readFileSync } from "fs";
import {
  handleEditorDocumentSave,
  handleMessage,
} from "./utils/messageHandler";
import {
  authenticate,
  registerOAuthCallback,
  clearToken,
  getClientId,
  getStoredAccounts,
  getToken,
} from "./auth/convertAuth";
import { CreateExperimentPanel } from "./panels/createExperiment/panel";
import { resolveCodeFiles } from "./services/session/codeFiles";
import { NativeDrop } from "./services/session/nativeDrop";
import { FileStore } from "./services/session/fileStore";
import {
  ActiveSelectionState,
  SessionStore,
} from "./services/session/sessionStore";
import { registerConvertCommands } from "./commands/convertCommands";
import { EmbeddedMcpServer } from "./services/mcp/server";

class SidebarProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private readonly targets: Targets;
  private ready = false;
  private pendingPaths: string[] = [];

  async addFromExplorer(resource?: vscode.Uri, selected?: vscode.Uri[]) {
    const uris = selected?.length ? selected : [resource ?? vscode.window.activeTextEditor?.document.uri];
    const paths = uris.filter((uri): uri is vscode.Uri => uri?.scheme === "file")
      .map(uri => uri.fsPath);
    if (!paths.length) {
      void vscode.window.showWarningMessage("Select local JS or CSS files in Explorer.");
      return;
    }
    await vscode.commands.executeCommand("convertSidebar.focus");
    this.pendingPaths.push(...paths);
    await this.flushExplorerFiles();
  }

  private async flushExplorerFiles() {
    if (!this.view || !this.ready || !this.pendingPaths.length) {
      return;
    }
    const paths = this.pendingPaths.splice(0);
    if (!await this.view.webview.postMessage({ type: "explorerFiles", paths })) {
      void vscode.window.showWarningMessage("Convert sidebar unavailable. Please add the files again.");
    }
  }

  constructor(
    private extensionUri: vscode.Uri,
    private store: FileStore,
    private context: vscode.ExtensionContext,
    private sessionStore: SessionStore,
  ) {
    this.targets = new Targets(context, sessionStore);
    void this.targets.watch().catch(e => vscode.window.showErrorMessage(String(e)));
    new NativeDrop(context, async paths => {
      await vscode.commands.executeCommand("convertSidebar.focus");
      this.pendingPaths.push(...paths);
      await this.flushExplorerFiles();
    });
    sessionStore.onDidChangeSelection((selection) => {
      void this.targets.remember(selection).catch(e => vscode.window.showErrorMessage(String(e)));
      void this.pushSelection(selection);
    });
    sessionStore.onDidChangeMcpState((mcpState) => {
      void this.view?.webview.postMessage({
        command: "mcpStatus",
        data: mcpState,
      });
    });
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    this.ready = false;
    view.onDidDispose(() => {
      if (this.view === view) {
        this.view = undefined;
        this.ready = false;
        this.pendingPaths = [];
      }
    });

    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")],
    };

    view.webview.onDidReceiveMessage(async (msg) => {
      if (msg.profileId !== profiles.id) { return; }
      try {
      if (msg.type === "targets") { await profiles.run(() => this.targets.manage()); return; }
      if (msg.type === "manageMemory") {
        await profiles.run(async () => manageMemory(new Memory(this.context.globalStorageUri.fsPath,
          this.sessionStore.getSelection(), await profiles.sensitiveValues())));
        return;
      }
      if (msg.type === "theme") {
        await setTheme(msg.value);
        return;
      }
      if (msg.type === "connection") {
        await this.connection(msg.action, msg.value ?? ""); return;
      }
      if (msg.type === "credential") {
        await profiles.run(async () => {
          await profiles.set("apiKey", msg.value.trim());
          this.sessionStore.clearCaches();
          await profiles.markVerified(false);
          await this.sendProfiles();
        }); return;
      }
      if (msg.type === "legacyCredentials") {
        await profiles.run(async () => {
          for (const field of ["apiKey","clientId"]) {
            if (typeof msg[field] === "string" && msg[field] && !await profiles.get(field,"default")) {
              await profiles.set(field,msg[field],"default");
            }
          }
          await view.webview.postMessage({type:"legacyMigrated"});
        });
        return;
      }
      if (msg.type === "sidebarReady") {
        await profiles.run(() => this.restoreState(view.webview));
        return;
      }
      if (msg.type === "sidebarRestored") {
        this.ready = true;
        void this.flushExplorerFiles();
        return;
      }
      if (msg.type === "addCodeFiles") {
        void this.addCodeFiles(msg).catch((error) => vscode.window.showErrorMessage(String(error)));
        return;
      }

      if (msg.type === "syncCodeFiles") {
        this.store.replace(msg.paths.map((path: string) => vscode.Uri.file(path)));
        return;
      }

      await profiles.run(() => handleMessage(
        msg,
        view.webview,
        this.store,
        this.context,
        this.sessionStore,
      ));
      if (["oauthLogin", "oauthLogout", "saveClientId", "clearAll"].includes(msg.command)) {
        this.sessionStore.clearCaches();
        await this.sendProfiles();
      } else if (msg.command === "getProjects") {
        await this.sendProfiles();
      }
      } catch (error) { void vscode.window.showErrorMessage(String(error)); await this.sendProfiles(); }
    });
    const themeListener = vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration("convert.theme")) {
        void view.webview.postMessage({type:"theme", value:currentTheme()});
      }
    });
    view.onDidDispose(() => themeListener.dispose());
    view.webview.html = this.getHtml(view.webview);
  }

  private async sendProfiles() {
    await this.view?.webview.postMessage({type:"connections", items: await profiles.list(), hasKey: !!await profiles.get("apiKey")});
  }

  private async connection(action:string, value:string) {
    const expectedId = profiles.id;
    const current = (await profiles.list()).find(p => p.active);
    if (action === "add" || action === "rename") {
      value = await vscode.window.showInputBox({prompt:"Connection name", value:action === "rename" ? current?.name : ""}) ?? "";
      if (!value.trim()) { return; }
    }
    if (action === "delete" && !await vscode.window.showWarningMessage("Delete connection " + current?.name + " and its saved credentials?", {modal:true}, "Delete")) { return; }
    if (expectedId !== profiles.id) { throw Error("Connection changed. Try again."); }
    if (action === "switch" && value === profiles.id) { return; }
    if (action !== "rename" && CreateExperimentPanel.isOpen()) {
      throw Error("Close the experiment wizard before changing connections.");
    }
    await profiles.change(action,value);
    if (action === "rename") { await this.sendProfiles(); return; }
    this.store.clear();
    this.sessionStore.reset();
    this.ready = false;
    this.pendingPaths = [];
    if (this.view) { this.view.webview.html = this.getHtml(this.view.webview); }
  }

  private async pushSelection(selection: ActiveSelectionState) {
    await this.view?.webview.postMessage({
      command: "selectionSync",
      data: selection,
    });
  }

  private async addCodeFiles(msg: { target: string; paths?: string[] }) {
    const candidates = msg.paths ?? (await vscode.window.showOpenDialog({
      canSelectMany: true,
      canSelectFolders: false,
      filters: { "JavaScript and CSS": ["js", "css"] },
      openLabel: "Add to Convert",
    }))?.map((uri) => uri.toString());
    if (!candidates) {
      return;
    }

    const { paths, skipped } = await resolveCodeFiles(candidates);
    const uris = paths.map((path) => vscode.Uri.file(path));
    await this.view?.webview.postMessage({
      type: "files",
      target: msg.target,
      skipped,
      files: uris.map((u) => ({
        fsPath: u.fsPath,
        name: u.fsPath.split(/[\\/]/).pop(),
      })),
    });
  }

  private async restoreState(webview: vscode.Webview) {
    await this.sendProfiles();
    const saved = this.sessionStore.getSelection();
    const oauthToken = await getToken(this.context);
    const clientId = await getClientId(this.context);
    const storedAccounts = oauthToken
      ? await getStoredAccounts(this.context)
      : [];

    await webview.postMessage({
      command: "restore",
      data: {
        ...saved,
        authMode: oauthToken ? "oauth" : "apikey",
        clientId: clientId ?? "",
        accounts: storedAccounts.map((account) => ({
          id: String(account.account_id),
          name: account.name,
        })),
        mcp: this.sessionStore.getMcpState(),
      },
    });
  }

  openCreateExperiment(options: {
    accountId: string;
    projectId: string;
    projectName?: string;
    apiKey?: string;
  }) {
    if (!this.view) {
      vscode.window.showErrorMessage(
        "Open the Convert sidebar before creating an experiment.",
      );
      return;
    }

    CreateExperimentPanel.open(this.context, options, async (experiment) => {
      await this.view?.webview.postMessage({
        command: "experimentCreated",
        experiment,
        accountId: options.accountId,
        projectId: options.projectId,
      });
    });
  }

  private getHtml(webview: vscode.Webview) {
    const htmlPath = vscode.Uri.joinPath(
      this.extensionUri,
      "media",
      "index.html",
    );

    let html = readFileSync(htmlPath.fsPath, "utf-8");

    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "script.js"),
    );

    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "styles.css"),
    );

    html = html.replace("{{scriptUri}}", scriptUri.toString());
    html = html.replace("{{styleUri}}", styleUri.toString());
    html = html.replace("{{themeUri}}", webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri,"media","theme.css")).toString());

    return html.replace("{{profileId}}", profiles.id).replace("{{theme}}", currentTheme());
  }
}

export async function activate(context: vscode.ExtensionContext) {
  await profiles.initialize(context);
  registerOAuthCallback(context);
  const store = new FileStore();
  const sessionStore = new SessionStore(context);
  const mcpServer = new EmbeddedMcpServer(sessionStore, context);
  const sidebar = new SidebarProvider(
    context.extensionUri,
    store,
    context,
    sessionStore,
  );

  void mcpServer.start().catch(async (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    await sessionStore.updateMcpState({
      running: false,
      lastError: message,
    });
  });

  context.subscriptions.push(
    vscode.commands.registerCommand("convert.addCodeFiles",
      (resource?: vscode.Uri, selected?: vscode.Uri[]) => sidebar.addFromExplorer(resource, selected)),
    vscode.window.registerWebviewViewProvider("convertSidebar", sidebar, {
      webviewOptions: {
        retainContextWhenHidden: true,
      },
    }),
  );

  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((document) => {
      void handleEditorDocumentSave(document);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("convert.login", async () => {
      try {
        await profiles.run(() => authenticate(context));
        vscode.window.showInformationMessage("Connected to Convert!");
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`Login failed: ${message}`);
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("convert.logout", async () => {
      await clearToken(context);
      vscode.window.showInformationMessage("Disconnected from Convert.");
      await sessionStore.updateSelection({
        authMode: "apikey",
      });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "convert.openCreateExperiment",
      (options: {
        accountId: string;
        projectId: string;
        projectName?: string;
        apiKey?: string;
      }) => {
        sidebar.openCreateExperiment(options);
      },
    ),
  );

  context.subscriptions.push(
    registerConvertCommands(context, {
      context,
      fileStore: store,
      sessionStore,
      getMcpConfigText: () => mcpServer.getConfigText(),
      checkMcpHealth: () => mcpServer.checkHealth(),
      restartMcpServer: () => mcpServer.restart(),
      showMcpLogs: () => mcpServer.showLogs(),
    }),
  );

  context.subscriptions.push({
    dispose: () => {
      mcpServer.dispose();
    },
  });
}

export function deactivate() {}
