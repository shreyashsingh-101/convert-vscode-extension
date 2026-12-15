import * as vscode from "vscode";

export class FileStore {
  private files: vscode.Uri[] = [];
  replace(uris: vscode.Uri[]) {
    this.files = [...uris];
  }

  clear() {
    this.files = [];
  }

  getAll(): vscode.Uri[] {
    return [...this.files];
  }
}
