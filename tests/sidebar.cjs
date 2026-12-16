// Run against the real webview markup and script, with a simulated extension host.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM } = require("jsdom");

function sidebar(t, previous) {
  const { window } = new JSDOM(fs.readFileSync("media/index.html", "utf8"), {
    runScripts: "outside-only",
  });
  t.after(() => window.close());
  if (previous) { window.document.body.dataset.profile = "default"; }
  const messages = [];
  const persisted = [];
  window.acquireVsCodeApi = () => ({
    postMessage: (data) => messages.push(structuredClone(data)),
    getState: () => previous,
    setState: value => persisted.push(structuredClone(value)),
  });
  window.eval(fs.readFileSync("media/script.js", "utf8"));
  const document = window.document;
  function reply(target, paths) {
    window.dispatchEvent(new window.MessageEvent("message", {
      data: { type: "files", target, files: paths.map(fsPath => ({fsPath, name: fsPath})) },
    }));
  }
  return { window, document, messages, reply, persisted };
}

test("Explorer selection follows the same validation path after sidebar restore", t => {
  const { window, messages, reply, document } = sidebar(t);
  const send = data => window.dispatchEvent(new window.MessageEvent("message", {data}));
  assert.equal(messages.at(-1).type, "sidebarReady");
  send({command: "restore", data: {}});
  assert.equal(messages.at(-1).type, "sidebarRestored");
  const paths = ["/one.js", "/two.css"];
  send({type: "explorerFiles", paths});
  const request = messages.at(-1);
  assert.equal(request.type, "addCodeFiles");
  assert.deepEqual(request.paths, paths);
  reply(request.target, paths);
  assert.equal(document.querySelectorAll(".file-item").length, 2);
});

test("picker, duplicates, removal, switching tabs and delayed picker responses", (t) => {
  const { document, window, messages, reply } = sidebar(t);
  document.getElementById("codeDrop").click();
  const request = messages.at(-1);
  assert.equal(request.type, "addCodeFiles");
  assert.equal(request.paths, undefined);
  reply(request.target, ["/a.js", "/b.css", "/a.js"]);
  const files = () => messages.filter(m => m.type === "syncCodeFiles").at(-1).paths;
  assert.deepEqual(files(), ["/a.js", "/b.css"]);
  document.querySelector(".file-item button").click();
  assert.deepEqual(files(), ["/b.css"]);
  window.addSession();
  reply(request.target, ["/late.js"]);
  assert.deepEqual(files(), []);
  window.switchSession(JSON.parse(request.target)[1]);
  assert.deepEqual(files(), ["/b.css"]);
  window.switchServerTab();
  assert.deepEqual(files(), []);

});

test("changing appearance preserves queued files and the active sidebar DOM", t => {
  const {window,document,messages,reply} = sidebar(t);
  document.getElementById("codeDrop").click();
  reply(messages.at(-1).target, ["/theme.js"]);
  const row = document.querySelector(".file-item");
  const appearance = document.getElementById("appearance");
  appearance.value = "modern";
  appearance.dispatchEvent(new window.Event("change"));
  assert.equal(messages.at(-1).type,"theme");
  window.dispatchEvent(new window.MessageEvent("message",{data:{type:"theme",value:"modern"}}));
  assert.equal(document.body.dataset.theme,"modern");
  assert.equal(document.querySelector(".file-item"),row);
});

test("legacy webview credentials are removed only after the host acknowledges migration", t => {
  const {window,messages,persisted} = sidebar(t,{sessions:[],apiKey:"fixture-only",clientId:"test-app"});
  assert.equal(messages.at(-1).type,"legacyCredentials");
  assert.deepEqual(persisted,[]);
  window.dispatchEvent(new window.MessageEvent("message",{data:{type:"legacyMigrated"}}));
  assert.equal(messages.at(-1).type,"sidebarReady");
  assert.doesNotMatch(JSON.stringify(persisted),/fixture-only|test-app/);
});

test("account changes discard queued code, previous selections and late project results", t => {
  const {window, document, messages, reply} = sidebar(t);
  const send = data => window.dispatchEvent(new window.MessageEvent("message", {data}));
  send({command:"restore", data:{authMode:"oauth", accountId:"a", projectId:"p", experienceId:"e", variationId:"v"}});
  document.getElementById("codeDrop").click();
  reply(messages.at(-1).target, ["/first.js"]);
  window.loadProjects();
  const old = messages.findLast(m => m.command === "getProjects");
  assert.ok(old);
  const account = document.getElementById("accountId");
  account.value = "b";
  account.dispatchEvent(new window.Event("input"));
  assert.deepEqual(messages.findLast(m => m.type === "syncCodeFiles").paths, []);
  assert.equal(messages.findLast(m => m.command === "saveConfig").data.projectId, null);
  send({...old, command:"projects", data:[{id:"stale", name:"Stale"}]});
  assert.equal(document.querySelector("#projects .dropdown-item"), null);
});

test("keyboard selection uses the newest search result and ignores closed tabs", t => {
  const {window, document, messages} = sidebar(t);
  const send = data => window.dispatchEvent(new window.MessageEvent("message", {data}));
  send({command:"restore", data:{authMode:"oauth",accountId:"a"}});
  window.loadProjects();
  const old = messages.at(-1);
  window.loadProjects();
  const current = messages.at(-1);
  const respond = (msg,name) => send({...msg,command:"projects",data:[{id:name,name}]});
  respond(current,"latest");
  respond(old,"old");
  const input = document.querySelector("#projects input");
  input.dispatchEvent(new window.KeyboardEvent("keydown",{key:"ArrowDown"}));
  assert.equal(document.activeElement.textContent,"latest");
  document.activeElement.dispatchEvent(new window.KeyboardEvent("keydown",{key:"Enter"}));
  assert.equal(messages.findLast(m=>m.command==="getExperiences").projectId,"latest");
  document.querySelector(".add-tab").click();
  document.querySelector(".session-close").click();
  respond(current,"closed");
  assert.doesNotMatch(document.querySelector("#projects").textContent,/closed/);
});

test("all configured themes apply in place and Classic is the default", t => {
  const {window,document} = sidebar(t);
  const themes = require("../package.json").contributes.configuration.properties["convert.theme"];
  assert.equal(themes.default,"classic");
  const select = document.getElementById("appearance");
  assert.deepEqual(Array.from(select.options,o=>o.value),themes.enum);
  const account = document.getElementById("accountId");
  account.value = "unsaved";
  for (const value of themes.enum) {
    window.dispatchEvent(new window.MessageEvent("message",{data:{type:"theme",value}}));
    assert.equal(document.body.dataset.theme,value);
    assert.equal(document.getElementById("accountId").value,"unsaved");
  }
});

test("switching tabs invalidates a pending push confirmation", t => {
  const {window,document,messages,reply} = sidebar(t);
  const data = {command:"restore",data:{authMode:"oauth",accountId:"a",projectId:"p",experienceId:"e",variationId:"v"}};
  window.dispatchEvent(new window.MessageEvent("message",{data}));
  document.getElementById("codeDrop").click();
  reply(messages.at(-1).target,["/first.js"]);
  window.submit();
  assert.equal(document.getElementById("confirmModal").classList.contains("hidden"),false);
  document.querySelector(".add-tab").click();
  window.confirmSubmit();
  assert.equal(messages.some(m=>m.command==="submitVariation" || m.command==="submitGlobal"),false);
});
