// Run against the real webview markup and script, with a simulated extension host.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM } = require("jsdom");

function sidebar(t) {
  const { window } = new JSDOM(fs.readFileSync("media/index.html", "utf8"), {
    runScripts: "outside-only",
  });
  t.after(() => window.close());
  const messages = [];
  window.acquireVsCodeApi = () => ({
    postMessage: (data) => messages.push(structuredClone(data)),
    getState() {},
    setState() {},
  });
  window.eval(fs.readFileSync("media/script.js", "utf8"));
  const document = window.document;
  function reply(target, paths) {
    window.dispatchEvent(new window.MessageEvent("message", {
      data: { type: "files", target, files: paths.map(fsPath => ({fsPath, name: fsPath})) },
    }));
  }
  return { window, document, messages, reply };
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
