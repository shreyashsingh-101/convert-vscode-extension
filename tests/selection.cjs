const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { profiles } = require("../out/auth/profiles");
const { convertApi } = require("../out/services/convertAPI");

class TabInputText {
  constructor(uri) { this.uri = uri; }
}
const vscode = {
  EventEmitter, TabInputText,
  Uri: { joinPath: (base,...parts) => ({fsPath:path.join(base.fsPath,...parts)}) },
  workspace: { workspaceFolders:[{uri:{fsPath:"/fixture"}}], fs:{} },
  window: { tabGroups:{all:[{tabs:[]}]}, showTextDocument:async()=>{} },
  ViewColumn: {Beside:2},
};
const original = Module._load;
let SessionStore, resolveSelection, handleMessage;
try {
  Module._load = function(name,...args) {
    return name === "vscode" ? vscode : original.call(this,name,...args);
  };
  ({SessionStore,resolveSelection} = require("../out/services/session/sessionStore"));
  ({handleMessage} = require("../out/utils/messageHandler"));
} finally { Module._load = original; }

const target = {authMode:"apikey",accountId:"a",projectId:"p",experienceId:"e",variationId:"global",variationName:"Global"};

test("a parent change invalidates inherited IDs, names and cross-account list caches", () => {
  const next = resolveSelection(target,{projectId:"other"});
  assert.equal(next.accountId,"a");
  assert.equal(next.experienceId,undefined);
  assert.equal(next.variationId,undefined);
  assert.equal(next.variationName,"");
  const state = {get:()=>undefined};
  const store = new SessionStore({workspaceState:state,globalState:state});
  store.cacheExperiences("a","p",[{id:"e",name:"Test"}]);
  store.cacheVariations("a","p","e",[{id:"v",name:"Test"}]);
  assert.equal(store.getExperiences("a","p").length,1);
  assert.deepEqual(store.getExperiences("b","p"),[]);
  assert.deepEqual(store.getVariations("a","other","e"),[]);
  assert.deepEqual(store.getVariations("b","p","e"),[]);
});

test("cancelled editor close keeps the draft and reopening uses a new path", async t => {
  t.mock.method(profiles,"token",async()=>"fixture");
  t.mock.method(convertApi,"getExperienceDetails",async()=>({id:"e",global_js:"a",global_css:"b"}));
  const written = [];
  vscode.workspace.fs.createDirectory = async()=>{};
  vscode.workspace.fs.writeFile = async uri=>written.push(uri.fsPath);
  const messages = [];
  const open = () => handleMessage({...target,command:"openEditor",sessionId:"one"},
    {postMessage:async m=>messages.push(m)},undefined,{});
  await open();
  assert.equal(messages.at(-1).command,"editorOpened");
  vscode.window.tabGroups.all[0].tabs = [{input:new TabInputText({fsPath:written[0]})}];
  vscode.window.tabGroups.close = async()=>false;
  await open();
  assert.match(messages.at(-1).message,/cancelled/);
  assert.equal(written.length,2);
  vscode.window.tabGroups.close = async()=>true;
  await open();
  assert.equal(new Set(written).size,4);
});
