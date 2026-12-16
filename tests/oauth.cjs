const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {EventEmitter,once} = require("node:events");

test("concurrent OAuth logins delivered to the opposite windows use the initiating profiles",async()=>{
  const events=new EventEmitter();
  const secrets=new Map();
  function host(profile) {
    const opened=new EventEmitter();
    const context={subscriptions:[],secrets:{
      get:async k=>secrets.get(k),store:async(k,v)=>{secrets.set(k,v);events.emit("secret",{key:k});},
      delete:async k=>{secrets.delete(k);events.emit("secret",{key:k});},
      onDidChange:f=>{events.on("secret",f);return {dispose:()=>events.off("secret",f)};},
    }};
    const profiles={key:k=>profile+"."+k,set:async(k,v)=>context.secrets.store(profile+"."+k,v)};
    secrets.set(profiles.key("clientId"),profile);
    let callback;
    const vscode={window:{registerUriHandler:h=>{callback=h;return {dispose(){}};}},
      Uri:{parse:u=>new URL(u)},env:{uriScheme:"vscode",openExternal:async uri=>{opened.emit("open",uri);return true;}}};
    const exports={};
    vm.runInNewContext(fs.readFileSync("out/auth/convertAuth.js","utf8"),{
      exports,require:n=>n==="vscode"?vscode:n==="./profiles"?{profiles}:require(n),
      URLSearchParams,setTimeout,clearTimeout,fetch:async(_,req)=>{
        const {client_id,code}=JSON.parse(req.body);
        assert.equal(code,client_id+"-fixture");
        return {ok:true,json:async()=>({access_token:code,scope:{accounts:[]}})};
      },
    });
    exports.registerOAuthCallback(context);
    const uri=once(opened,"open").then(([u])=>u);
    return {result:exports.authenticate(context),uri,callback};
  }
  const a=host("alpha"), b=host("beta");
  async function deliver(source,destination,name) {
    const uri=await source.uri;
    const state=uri.searchParams.get("state").split("|")[1];
    await destination.callback.handleUri({query:new URLSearchParams({state,code:name+"-fixture"}).toString()});
  }
  await Promise.all([deliver(a,b,"alpha"),deliver(b,a,"beta")]);
  await Promise.all([a.result,b.result]);
  assert.equal(secrets.get("alpha.accessToken"),"alpha-fixture");
  assert.equal(secrets.get("beta.accessToken"),"beta-fixture");
  assert.equal([...secrets.keys()].some(k=>k.startsWith("convert.login.")),false);
});
