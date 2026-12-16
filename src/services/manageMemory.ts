import * as vscode from "vscode";
import { Memory } from "./memory";

export async function manageMemory(memory: Memory) {
  const action = await vscode.window.showQuickPick(["Review or edit", "Delete", "Import", "Export"], {title:"Local AI memory"});
  if (!action) { return; }
  if (action === "Import") {
    const files = await vscode.window.showOpenDialog({canSelectMany:false, filters:{JSON:["json"]}});
    if (files?.[0]) {
      const items = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(files[0])).toString("utf8"));
      if (await vscode.window.showWarningMessage("Import notes into the current connection and selection?", {modal:true}, "Import")) {
        await memory.import(items);
      }
    }
    return;
  }
  const notes = await memory.list();
  if (action === "Export") {
    const uri = await vscode.window.showSaveDialog({filters:{JSON:["json"]}});
    if (uri) {
      const entries = notes.map(({scope,title,content,source,tags,verifiedAt}) => ({scope,title,content,source,tags,verifiedAt}));
      await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(entries,null,2)));
    }
    return;
  }
  const choice = await vscode.window.showQuickPick(notes.map(note => ({label:note.title, description:note.scope, detail:note.content, note})), {title:"Choose a note"});
  if (!choice) { return; }
  if (action === "Delete") {
    if (await vscode.window.showWarningMessage("Delete " + choice.label + "?", {modal:true}, "Delete")) {
      await memory.call("delete_memory",{id:choice.note.id});
    }
  } else {
    const content = await vscode.window.showInputBox({title:choice.label,value:choice.note.content,prompt:"Edit the note"});
    if (content && content !== choice.note.content) { await memory.call("update_memory",{id:choice.note.id,content}); }
  }
}
