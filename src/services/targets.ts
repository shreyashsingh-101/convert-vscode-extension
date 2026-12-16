import * as vscode from "vscode";
import { basename, dirname, join } from "node:path";
import { profiles } from "../auth/profiles";
import { convertApi } from "./convertAPI";
import { readLocal, updateLocal } from "./local";
import { SessionStore, ActiveSelectionState } from "./session/sessionStore";

type Entry = {selection:ActiveSelectionState; pinned:boolean; bindings:string[]; folders?:string[]};
type Repository = {rootUri:vscode.Uri;state:{HEAD?:{name?:string};onDidChange:vscode.Event<void>}};
type Git = {repositories:Repository[];onDidOpenRepository:vscode.Event<Repository>};

function key(s:ActiveSelectionState) {
  return JSON.stringify([s.accountId,s.projectId,s.experienceId,s.variationId]);
}
function label(s:ActiveSelectionState) {
  return [s.accountId,s.projectName || s.projectId,s.experienceName || s.experienceId,s.variationName || s.variationId].join(" / ");
}
export class Targets {
  private git?:Git;
  private activeFolder?:string;
  constructor(private context:vscode.ExtensionContext, private store:SessionStore) {}
  private file() { return join(this.context.globalStorageUri.fsPath,"targets",profiles.id+".json"); }

  async watch() {
    const ext = vscode.extensions.getExtension("vscode.git");
    this.context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(editor => {
      const folder = editor && vscode.workspace.getWorkspaceFolder(editor.document.uri);
      if (!folder || folder.uri.fsPath === this.activeFolder) { return; }
      this.activeFolder = folder.uri.fsPath;
      const branch = this.git?.repositories.find(r=>r.rootUri.fsPath===this.activeFolder)?.state.HEAD?.name;
      void profiles.run(() => this.suggest(folder.uri.fsPath,branch)).catch(e => vscode.window.showErrorMessage(String(e)));
    }));
    if (!ext) { return; }
    const api:Git = (await ext.activate()).getAPI(1);
    this.git = api;
    const subscribe = (repo:Repository) => {
      let branch = repo.state.HEAD?.name;
      this.context.subscriptions.push(repo.state.onDidChange(() => {
        const next = repo.state.HEAD?.name;
        if (next === branch) { return; }
        branch = next;
        if (next) {
          void profiles.run(() => this.suggest(repo.rootUri.fsPath,next)).catch(e => vscode.window.showErrorMessage(String(e)));
        }
      }));
    };
    api.repositories.forEach(subscribe);
    this.context.subscriptions.push(api.onDidOpenRepository(subscribe));
  }
  private async suggest(folder:string, branch?:string) {
    const entries = await readLocal<Entry[]>(this.file(),[]);
    const bound = entries.find(r => r.bindings.includes(JSON.stringify([folder,branch]))) ??
      entries.find(r => r.bindings.includes(JSON.stringify([folder])));
    if (!bound) {
      const normalize = (value:string) => value.toLowerCase().replace(/[^a-z0-9]/g,"");
      const hints = [normalize(branch ?? ""),normalize(basename(folder))].filter(h => h.length >= 3);
      const candidates = entries.filter(({selection,folders}) => folders?.includes(folder) ||
        hints.some(h => normalize(selection.experienceName ?? "").includes(h) ||
          (selection.experienceName || "").split(/[^a-zA-Z0-9-]+/).map(normalize).some(word=>word.length>=4 && h.includes(word))));
      if (!candidates.length) { return; }
      const choice = await vscode.window.showQuickPick(candidates.map(row=>({label:label(row.selection),row})),{title:"Suggested Convert targets for "+(branch || folder)});
      if (!choice || !await vscode.window.showWarningMessage("Save this mapping and switch to "+choice.label+"?",{modal:true},"Map and switch")) { return; }
      if (branch && this.git?.repositories.find(r=>r.rootUri.fsPath===folder)?.state.HEAD?.name!==branch) { return; }
      await this.restore(choice.row.selection);
      const binding = JSON.stringify(branch?[folder,branch]:[folder]);
      await updateLocal<Entry[]>(this.file(),[],rows=>{
        if (rows.some(r=>r.bindings.includes(binding))) { throw Error("Mapping changed. Review saved targets."); }
        rows.find(r=>key(r.selection)===key(choice.row.selection))?.bindings.push(binding);
      });
      return;
    }
    if (key(this.store.getSelection())===key(bound.selection)) { return; }
    if (await vscode.window.showInformationMessage("Switch Convert to "+label(bound.selection)+" for "+(branch || folder)+"?", "Switch")) {
      if (!branch || this.git?.repositories.find(r=>r.rootUri.fsPath===folder)?.state.HEAD?.name===branch) { await this.restore(bound.selection); }
    }
  }
  async remember(s:ActiveSelectionState, paths:string[] = []) {
    if (!s.accountId || !s.projectId || !s.experienceId || !s.variationId) { return; }
    await updateLocal<Entry[]>(this.file(),[],rows=>{
      const idx = rows.findIndex(r=>key(r.selection)===key(s));
      const old = idx===-1 ? undefined : rows.splice(idx,1)[0];
      rows.unshift({selection:s,pinned:old?.pinned ?? false,bindings:old?.bindings ?? [],folders:[...new Set([...paths.map(p=>dirname(p)),...(old?.folders ?? [])])].slice(0,12)});
      for (let i=rows.length-1;i>=50;i--) {
        if (!rows[i].pinned && !rows[i].bindings.length) { rows.splice(i,1); }
      }
    });
  }
  private async restore(s:ActiveSelectionState) {
    const token = await profiles.token() || await profiles.get("apiKey");
    if (!token || !s.accountId || !s.projectId || !s.experienceId || !s.variationId) { throw Error("Connection or target unavailable."); }
    const details = await convertApi.getVariationDetails(token,s.accountId,s.projectId,s.experienceId,s.variationId);
    const exp = details?.data ?? details;
    if (String(exp?.id)!==s.experienceId || (s.variationId!=="global" && !exp?.variations?.some((v:{id:unknown})=>String(v.id)===s.variationId))) {
      throw Error("Saved target unavailable. Remove it from saved targets.");
    }
    await this.store.updateSelection(s);
  }
  async manage() {
    const file = this.file();
    const entries = await readLocal<Entry[]>(file,[]);
    const picked = await vscode.window.showQuickPick(entries.sort((a,b)=>Number(b.pinned)-Number(a.pinned)).map(row=>({
      label:(row.pinned?"★ ":"")+label(row.selection),row})),{title:"Recent and favourite targets"});
    if (!picked) { return; }
    const {row} = picked;
    const pin = row.pinned?"Unpin":"Pin";
    const action = await vscode.window.showQuickPick(["Switch",pin,"Map branch","Map folder","Remove"],{title:label(row.selection)});
    if (!action) { return; }
    if (action==="Switch") { await this.restore(row.selection); return; }
    let binding:string|undefined;
    if (action.startsWith("Map")) {
      const choices = action==="Map branch" ? (this.git?.repositories ?? []).filter(r=>r.state.HEAD?.name).map(r=>[r.rootUri.fsPath,r.state.HEAD!.name!]) :
        (vscode.workspace.workspaceFolders ?? []).map(f=>[f.uri.fsPath]);
      const location = await vscode.window.showQuickPick(choices.map(parts=>({label:parts.join(" / "),parts})),{title:action});
      if (!location || !await vscode.window.showWarningMessage("Map "+location.label+" to "+label(row.selection)+" and replace any previous mapping?",{modal:true},"Map")) { return; }
      binding=JSON.stringify(location.parts);
    }
    await updateLocal<Entry[]>(file,[],rows=>{
      const idx=rows.findIndex(r=>key(r.selection)===key(row.selection));
      if (idx<0) { throw Error("Target has been removed."); }
      if (action==="Remove") { rows.splice(idx,1); }
      else if (action===pin) { rows[idx].pinned=!row.pinned; }
      else if (binding) {
        for (const entry of rows) { entry.bindings=entry.bindings.filter(value=>value!==binding); }
        rows[idx].bindings.push(binding);
      }
    });
  }
}
