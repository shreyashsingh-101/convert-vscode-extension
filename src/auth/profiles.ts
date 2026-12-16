import type * as vscode from "vscode";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { readLocal, updateLocal } from "../services/local";
import type { ActiveSelectionState } from "../services/session/sessionStore";

type Profile = {id:string; name:string; verified?: number};
const base: Profile = {id:"default", name:"Default"};
const secretFields = ["accessToken","clientId","accounts","apiKey","expires"];
export class Profiles {
  id = "default";
  private file = "";
  private active = 0;
  switching = false;
  private context!: vscode.ExtensionContext;

  async run<T>(work: () => Promise<T> | T) {
    if (this.switching) { throw Error("Connection is switching. Please retry."); }
    this.active++;
    try { return await work(); }
    finally { this.active--; }
  }

  async initialize(context: vscode.ExtensionContext) {
    this.context = context;
    this.file = join(context.globalStorageUri.fsPath,"profiles.json");
    const items = await updateLocal(this.file, [{...base}], async () => {
      const saved = context.globalState.get<ActiveSelectionState & {apiKey?:string}>("convertConfig");
      if (saved) {
        const {apiKey, ...selection} = saved;
        if (apiKey) { await this.set("apiKey", apiKey, "default"); }
        await context.globalState.update("convert.initialSelection", selection);
        await context.globalState.update("convertConfig", undefined);
      }
      for (const field of ["accessToken","clientId","accounts"]) {
        const value = await context.secrets.get("convert." + field);
        if (value) {
          await this.set(field, value, "default");
          await context.secrets.delete("convert." + field);
        }
      }
    });
    const id = context.workspaceState.get<string>("convert.activeProfile");
    this.id = items.find(item => item.id === id)?.id ?? items[0].id;
  }

  key(field: string, id = this.id) { return "convert.profile." + id + "." + field; }
  get(field: string, id = this.id) { return this.context.secrets.get(this.key(field,id)); }
  async set(field: string, value: string, id = this.id) {
    const key = this.key(field,id);
    if (!value) { await this.context.secrets.delete(key); return; }
    await this.context.secrets.store(key, value);
    if (await this.context.secrets.get(key) !== value) { throw Error("Could not verify stored credential."); }
  }
  async sensitiveValues() {
    const all = await readLocal<Profile[]>(this.file, []);
    const values = await Promise.all(all.flatMap(p => ["apiKey","accessToken"].map(field => this.get(field,p.id))));
    return values.filter((value): value is string => !!value);
  }
  async token() {
    const id = this.id;
    const expiry = Number(await this.get("expires",id));
    if (expiry && expiry <= Date.now()) { return undefined; }
    return this.get("accessToken",id);
  }
  async list() {
    const items = await readLocal<Profile[]>(this.file, []);
    return Promise.all(items.map(async item => {
      const {id} = item;
      const oauth = await this.get("accessToken",id);
      const expiry = Number(await this.get("expires",id));
      const api = await this.get("apiKey",id);
      const status = oauth ? (expiry && expiry <= Date.now() ? "Re-login required" : "Connected")
        : api ? (item.verified ? "Verified" : "Unverified") : "Signed out";
      return {...item, active: id === this.id, status, method: oauth ? "OAuth" : api ? "API key" : await this.get("clientId",id) ? "OAuth" : ""};
    }));
  }
  async markVerified(ok:boolean) {
    const id = this.id;
    await updateLocal<Profile[]>(this.file, [], items => {
      const item = items.find(p => p.id === id);
      if (item) { item.verified = ok ? Date.now() : undefined; }
    });
  }
  async change(action: string, value: string) {
    if (this.active || this.switching) { throw Error("Finish or cancel pending Convert operations first."); }
    this.switching = true;
    try {
      let next = this.id;
      await updateLocal<Profile[]>(this.file, [], async items => {
        const current = items.find(item => item.id === this.id);
        if (action === "add" || action === "rename") {
          const name = value.trim();
          if (!name || items.some(item => item.name.toLowerCase() === name.toLowerCase())) { throw Error("Choose a unique profile name."); }
          if (action === "add") { next = randomUUID(); items.push({id: next, name}); }
          else if (current) { current.name = name; }
        } else if (action === "switch") {
          if (!items.some(item => item.id === value)) { throw Error("Unknown profile"); }
          next = value;
        } else if (current && (action === "delete" || action === "logout")) {
          if (action === "delete" && items.length === 1) { throw Error("Keep at least one connection."); }
          for (const field of secretFields) {
            if (action === "delete" || field !== "clientId") { await this.set(field, ""); }
          }
          current.verified = undefined;
          if (action === "delete") {
            items.splice(items.indexOf(current),1);
            next = items[0].id;
          }
        }
      });
      await this.context.workspaceState.update("convert.activeProfile", next);
      this.id = next;
    } finally { this.switching = false; }
  }
}
export const profiles = new Profiles();
