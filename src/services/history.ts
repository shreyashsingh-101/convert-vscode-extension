import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { locked, readLocal, updateLocal } from "./local";
import { convertApi } from "./convertAPI";

export type Target = {profileId:string; accountId:string; projectId:string; experienceId:string; variationId:string};
type Code = {js:string;css:string};
type Snapshot = Code & {id:string;time:string;target:Target};
export const targetKey = (t:Target) => createHash("sha256").update(JSON.stringify([
  t.profileId,t.accountId,t.projectId,t.experienceId,t.variationId,
])).digest("hex");

function field(value:unknown) {
  if (value === null || value === undefined) { return ""; }
  if (typeof value !== "string") { throw Error("Unexpected remote code format. Update cancelled."); }
  return value;
}
export function remoteCode(response:any, variationId:string, experienceId?:string):Code {
  const data = response?.data ?? response;
  const experience = data?.experience ?? data;
  if (experienceId && experience?.id !== undefined && (variationId === "global" || Array.isArray(experience.variations)) && String(experience.id) !== experienceId) {
    throw Error("Remote experience does not match the selected target.");
  }
  if (variationId === "global") {
    const record = data?.experience ?? data;
    if (record && ("global_js" in record && "global_css" in record)) {
      return {js:field(record.global_js), css:field(record.global_css)};
    }
  } else {
    const variations = data?.variations ?? data?.data?.variations;
    const item = Array.isArray(variations) ? variations.find(v=>String(v.id)===variationId) : data;
    const changes = item?.changes ?? item?.data?.changes;
    if (Array.isArray(changes) && (Array.isArray(variations) || String(item?.id)===variationId)) {
      const code = changes.filter(c=>c.type==="customCode");
      if (code.length !== changes.length) { throw Error("Variation contains changes that a code restore cannot preserve."); }
      if (!code.length) { return {js:"",css:""}; }
      if (code.length===1 && code[0].data && typeof code[0].data === "object" && "js" in code[0].data && "css" in code[0].data) {
        return {js:field(code[0].data.js), css:field(code[0].data.css)};
      }
    }
  }
  throw Error("Cannot verify remote JS/CSS for this target. No changes made.");
}

export class History {
  private file:string;
  constructor(root:string, readonly target:Target) {
    if (!target.profileId || !target.accountId || !target.projectId || !target.experienceId || !target.variationId) {
      throw Error("Select an experiment and variation first.");
    }
    this.file=join(root,"history",targetKey(target)+".json");
  }
  list() { return readLocal<Snapshot[]>(this.file,[]); }

  async push(token:string, patch:Partial<Code>, rollbackId?:string, customWrite?:()=>Promise<unknown>) {
    return locked(this.file+".push",async () => {
      const {accountId:a,projectId:p,experienceId:e,variationId:v} = this.target;
      const global = v === "global";
      const details = global ? await convertApi.getExperienceDetails(token,a,p,e)
        : await convertApi.getVariationDetails(token,a,p,e,v);
      const current = remoteCode(details,v,e);
      const next = {js:patch.js ?? current.js,css:patch.css ?? current.css};
      await updateLocal<Snapshot[]>(this.file,[],rows=>{
        if (rollbackId) {
          const snap = rows.find(r=>r.id===rollbackId && targetKey(r.target)===targetKey(this.target));
          if (!snap || typeof snap.js !== "string" || typeof snap.css !== "string") { throw Error("Invalid or expired snapshot."); }
          next.js=snap.js; next.css=snap.css;
        }
        rows.unshift({...current,id:randomUUID(),time:new Date().toISOString(),target:this.target});
        rows.splice(30);
      });
      if (customWrite) { return customWrite(); }
      return global ? convertApi.updateExperience(token,a,p,e,{global_js:next.js,global_css:next.css})
        : convertApi.updateVariation(token,a,p,e,v,next);
    });
  }
}
