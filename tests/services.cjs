const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, rm, writeFile, mkdir } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const http = require("node:http");
const { History, targetKey } = require("../out/services/history");
const { convertApi } = require("../out/services/convertAPI");
const { Memory } = require("../out/services/memory");
const { Coordinator } = require("../out/services/mcp/coordinator");
const { Profiles } = require("../out/auth/profiles");
const target = {profileId:"alpha", accountId:"a", projectId:"p", experienceId:"e", variationId:"global"};
async function root(t) {
  const dir = await mkdtemp(join(tmpdir(), "convert-services-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  return dir;
}

test("rollback restores both fields including empty strings, takes another backup and rejects incomplete backups", async t=>{
  const dir = await root(t);
  const history = new History(dir,target);
  let remote = {global_js:"",global_css:"before"};
  let writes = 0;
  t.mock.method(convertApi,"getExperienceDetails",async()=>({data:remote}));
  t.mock.method(convertApi,"updateExperience",async(...args)=>{ writes++; remote=args.at(-1); });
  await history.push("fixture",{js:"after"});
  assert.deepEqual(remote,{global_js:"after",global_css:"before"});
  const [snap] = await history.list();
  const other = new History(dir,{...target,profileId:"beta"});
  await assert.rejects(other.push("fixture",{},snap.id));
  await history.push("fixture",{},snap.id);
  assert.deepEqual(remote,{global_js:"",global_css:"before"});
  assert.equal((await history.list())[0].js,"after");
  remote = {global_js:"unconfirmed"};
  await assert.rejects(history.push("fixture",{js:"test"}));
  remote = {global_js:"verified",global_css:""};
  await writeFile(join(dir,"history",targetKey(target)+".json"),"invalid");
  await assert.rejects(history.push("fixture",{css:"test"}));
  assert.equal(writes,2);
});

test("memory isolates experiment notes, searches tags, rejects known secrets and imports atomically",async t=>{
  const dir=await root(t);
  const memory=new Memory(dir,target,["secret-fixture"]);
  await memory.call("save_memory",{scope:"experiment",title:"Goal recipe",content:"Test procedure",source:"mock",verifiedAt:"2025-01-01",tags:["events"]});
  assert.equal((await memory.list("events")).length,1);
  const other=new Memory(dir,{...target,profileId:"beta"});
  assert.deepEqual(await other.list(),[]);
  await assert.rejects(memory.import([{title:"partial",content:"ok"},{title:"bad",content:"secret-fixture"}]));
  assert.equal((await memory.list()).length,1);
});

test("legacy key migration verifies storage and simultaneous windows retain their active profile",async t=>{
  const dir=await root(t);
  const state=()=>{const map=new Map(); return {get:k=>map.get(k),update:async(k,v)=>map.set(k,v)};};
  const secrets=new Map();
  const context={globalStorageUri:{fsPath:dir},workspaceState:state(),globalState:state(),
    secrets:{get:async k=>secrets.get(k),store:async(k,v)=>secrets.set(k,v),delete:async k=>secrets.delete(k)}};
  await context.globalState.update("convertConfig",{apiKey:"fixture",accountId:"a"});
  const one=new Profiles(),two=new Profiles();
  await Promise.all([one.initialize(context),two.initialize({...context,workspaceState:state()})]);
  await one.change("add","Second");
  assert.equal(await one.get("apiKey"),undefined);
  assert.equal(await two.get("apiKey"),"fixture");
  assert.equal(context.globalState.get("convertConfig"),undefined);
});

test("two windows share one port, route explicitly and recover after owner closes",async t=>{
  const dir=await root(t);
  const probe=http.createServer();
  await new Promise(resolve=>probe.listen(0,"127.0.0.1",resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  function window(name) {
    const c=new Coordinator(dir,port,(req,res)=>res.end(JSON.stringify({owner:c.id,proof:c.proof(req.headers["x-convert-check"] || "")})),
      ()=>({name}),async()=>name,()=>{});
    return c;
  }
  const a=window("one"),b=window("two");
  try {
    await Promise.all([a.start(),b.start()]);
    const {sessions}=await a.route("list_sessions",{});
    assert.equal(sessions.length,2);
    await assert.rejects(a.route("write",{}),/windowId/);
    assert.equal(await a.route("write",{windowId:b.id}),"two");
    const owner=sessions.find(s=>s.owner).windowId===a.id?a:b;
    const follower=owner===a?b:a;
    await owner.stop();
    await new Promise(resolve=>setTimeout(resolve,2200));
    assert.equal((await follower.route("list_sessions",{})).sessions[0].owner,true);
    assert.equal(await follower.route("write",{}),follower===a?"one":"two");
  } finally { await a.stop(); await b.stop(); }
});

test("foreign listener is reported and stale registry entries are discarded",async t=>{
  const dir=await root(t);
  const foreign=http.createServer((_req,res)=>res.end("{}"));
  await new Promise(resolve=>foreign.listen(0,"127.0.0.1",resolve));
  const port=foreign.address().port;
  const registry=join(dir,"windows-"+port);
  await mkdir(registry);
  await writeFile(join(registry,"gone.json"),JSON.stringify({id:"gone",pid:2147483647}));
  let status;
  const c=new Coordinator(dir,port,()=>{},()=>({}),async()=>{},s=>{status=s;});
  try {
    await c.start();
    assert.match(status,/Cannot verify Convert/);
    assert.equal((await c.route("list_sessions",{})).sessions.length,1);
  } finally {
    await c.stop();
    await new Promise(resolve=>foreign.close(resolve));
  }
});

test("variation snapshots preserve the other field, retain the backup on remote failure, and restore an empty pair",async t=>{
  const history=new History(await root(t),{...target,variationId:"v"});
  let code={js:"",css:""};
  t.mock.method(convertApi,"getVariationDetails",async()=>({data:{id:"e",variations:[{id:"v",changes:[{type:"customCode",data:code}]}]}}));
  const update=t.mock.method(convertApi,"updateVariation",async(...args)=>{code=args.at(-1);});
  await history.push("fixture",{js:"code"});
  await history.push("fixture",{css:"style"});
  assert.deepEqual(code,{js:"code",css:"style"});
  const original=(await history.list()).at(-1);
  await history.push("fixture",{},original.id);
  assert.deepEqual(code,{js:"",css:""});
  update.mock.mockImplementation(async()=>{throw Error("mock remote failure");});
  await assert.rejects(history.push("fixture",{js:"retry"}),/mock remote failure/);
  assert.equal((await history.list()).length,4);
});
