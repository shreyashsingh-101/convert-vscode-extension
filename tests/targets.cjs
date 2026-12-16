const {test}=require("node:test");
const assert=require("node:assert/strict");
const Module=require("node:module");
const {mkdtemp,rm}=require("node:fs/promises");
const {join}=require("node:path");
const {tmpdir}=require("node:os");

test("saved targets validate access, keep favourites and prefer confirmed branch over folder",async t=>{
  const choices=[];
  let confirm=true;
  const folder="/fixture";
  const vscode={workspace:{workspaceFolders:[{uri:{fsPath:folder}}]},window:{
    showQuickPick:async options=>{const select=choices.shift();return select?.(options);},
    showWarningMessage:async()=>confirm?"Map":undefined,showInformationMessage:async()=>confirm?"Switch":undefined,
  }};
  const original=Module._load;
  let Targets;
  try {
    Module._load=function(name,...rest){return name==="vscode"?vscode:original.call(this,name,...rest);};
    ({Targets}=require("../out/services/targets"));
  } finally {Module._load=original;}
  const {profiles}=require("../out/auth/profiles");
  const {convertApi}=require("../out/services/convertAPI");
  t.mock.method(profiles,"token",async()=>"fixture");
  const details=t.mock.method(convertApi,"getVariationDetails",async(_t,_a,_p,id)=>({data:{id,variations:[{id:"v"}]}}));
  const dir=await mkdtemp(join(tmpdir(),"convert-targets-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let selected={};
  const targets=new Targets({globalStorageUri:{fsPath:dir}},{getSelection:()=>selected,updateSelection:async s=>{selected=s;}});
  targets.git={repositories:[{rootUri:{fsPath:folder},state:{HEAD:{name:"feature"}}}]};
  const first={profileId:"default",accountId:"a",projectId:"p",experienceId:"one",variationId:"v",authMode:"oauth"};
  const second={...first,experienceId:"two"};
  await targets.remember(first);
  await targets.remember(second);
  async function act(id,action) {
    choices.push(rows=>rows.find(r=>r.row.selection.experienceId===id),()=>action);
    if(action.startsWith("Map")) {choices.push(rows=>rows[0]);}
    await targets.manage();
  }
  await act("one","Pin");
  await act("one","Map folder");
  await act("two","Map branch");
  await targets.suggest(folder,"feature");
  assert.equal(selected.experienceId,"two");
  await targets.suggest(folder);
  assert.equal(selected.experienceId,"one");
  confirm=false;
  await targets.suggest(folder,"feature");
  assert.equal(selected.experienceId,"one");
  details.mock.mockImplementation(async()=>{throw Error("unavailable");});
  await assert.rejects(act("two","Switch"),/unavailable/);
  assert.equal(selected.experienceId,"one");
  await act("two","Remove");
  choices.push(rows=>{assert.equal(rows.length,1);assert.match(rows[0].label,/★/);});
  await targets.manage();
});
