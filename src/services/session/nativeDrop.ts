import * as vscode from "vscode";

// A VS Code tree receives Explorer URIs directly, outside the webview iframe.
export class NativeDrop implements vscode.TreeDragAndDropController<string> {
  readonly dragMimeTypes: string[] = [];
  readonly dropMimeTypes = ["text/uri-list"];
  constructor(
    context: vscode.ExtensionContext,
    private readonly add: (paths: string[]) => Promise<void>,
  ) {
    context.subscriptions.push(
      vscode.window.createTreeView<string>("convertDropZone", {
        treeDataProvider: {
          getChildren: () => ["Drop JS/CSS files here"],
          getTreeItem: label => {
            const item = new vscode.TreeItem(label);
            item.iconPath = new vscode.ThemeIcon("arrow-down", new vscode.ThemeColor("textLink.foreground"));
            return item;
          },
        },
        dragAndDropController: this,
      }),
    );
  }

  async handleDrop(_item: string | undefined, data: vscode.DataTransfer, token: vscode.CancellationToken) {
    const text = await data.get("text/uri-list")?.asString();
    if (token.isCancellationRequested) {
      return;
    }
    const paths = (text ?? "").split(/\r?\n/).filter(line => /^file:\/\//i.test(line));
    if (!paths.length) {
      void vscode.window.showWarningMessage("Drop local JS or CSS files from VS Code Explorer.");
      return;
    }
    await this.add(paths);
  }
}
