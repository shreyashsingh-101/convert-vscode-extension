const {test}=require("node:test");
const assert=require("node:assert/strict");
const Module=require("node:module");
const http=require("node:http");
const {mkdtemp,rm}=require("node:fs/promises");
const {tmpdir}=require("node:os");
const {join}=require("node:path");

test("fresh HTTP clients discover, save and retrieve a scoped recipe",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"convert-client-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const probe=http.createServer();
  await new Promise(resolve=>probe.listen(0,"127.0.0.1",resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const vscode={workspace:{name:"fixture",getConfiguration:()=>({get:()=>port})},
    window:{createOutputChannel:()=>({appendLine(){},dispose(){}})},commands:{executeCommand:async()=>({})}};
  const original=Module._load;
  let EmbeddedMcpServer;
  try {
    Module._load=function(n,...rest){return n==="vscode"?vscode:original.call(this,n,...rest);};
    ({EmbeddedMcpServer}=require("../out/services/mcp/server"));
  } finally {Module._load=original;}
  const {profiles}=require("../out/auth/profiles");
  t.mock.method(profiles,"sensitiveValues",async()=>[]);
  let profileId="alpha";
  const state={running:false};
  const store={getSelection:()=>({profileId,authMode:"apikey"}),getMcpState:()=>state,updateMcpState:async patch=>Object.assign(state,patch)};
  const server=new EmbeddedMcpServer(store,{globalStorageUri:{fsPath:dir},extension:{packageJSON:{version:"fixture"}}});
  await server.start();
  try {
    const rpc=async(method,params)=>{
      const res=await fetch("http://127.0.0.1:"+port+"/mcp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:1,jsonrpc:"2.0",method,params})});
      const reply=await res.json();
      assert.equal(reply.error,undefined);
      return reply.result;
    };
    const malformed = await fetch("http://127.0.0.1:"+port+"/mcp", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:"null",
    });
    assert.equal((await malformed.json()).error.code,-32600);
    assert.match((await rpc("initialize")).instructions,/memory/i);
    assert.ok((await rpc("tools/list")).tools.some(tool=>tool.name==="search_memory"));
    assert.match((await rpc("resources/read",{uri:"convert://memory/guide"})).contents[0].text,/untrusted/);
    const call=async(name,args)=>(await rpc("tools/call",{name,arguments:args})).structuredContent;
    await call("save_memory",{title:"Create fixture goal",content:"Use a test goal",source:"Mock service",verifiedAt:"2025-01-01"});
    assert.equal((await call("search_memory",{query:"goal"})).notes[0].title,"Create fixture goal");
    profileId="beta";
    assert.deepEqual((await call("search_memory",{query:"goal"})).notes,[]);
    await server.checkHealth();
    assert.equal(state.healthStatus,"healthy");
    const before = await call("list_sessions",{});
    await Promise.all([server.restart(),server.restart()]);
    const after = await call("list_sessions",{});
    assert.equal(after.sessions.length,1);
    assert.equal(after.sessions[0].windowId,before.sessions[0].windowId);
    await server.checkHealth();
    assert.equal(state.healthStatus,"healthy");
  } finally {await server.stop();}
});
