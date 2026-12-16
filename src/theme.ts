import * as vscode from "vscode";

const themes = ["classic", "modern", "ocean", "grove", "iris", "ember"];

export function currentTheme(): string {
  const value = vscode.workspace.getConfiguration("convert").get<string>("theme", "classic");
  return themes.includes(value) ? value : "classic";
}

export async function setTheme(value: string) {
  if (themes.includes(value)) {
    await vscode.workspace.getConfiguration("convert").update("theme", value, vscode.ConfigurationTarget.Global);
  }
}
