const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("native drops transfer multiple URIs and respect cancellation", async () => {
  const calls = [];
  let mode = "automatic";
  const exports = {};
  const vscode = {
    commands: {
      executeCommand: async (...args) => calls.push(args),
      registerCommand() {},
    },
    window: { createTreeView() {} },
    workspace: { getConfiguration: () => ({get: () => mode}) },
  };
  vm.runInNewContext(fs.readFileSync("out/services/session/nativeDrop.js", "utf8"),
    { exports, require: () => vscode });
  const added = [];
  const drop = new exports.NativeDrop({subscriptions: []},
    async paths => added.push([...paths]));
  const transfer = { get: format => {
    assert.equal(format, "text/uri-list");
    return { asString: async () => "# comment\r\nfile:///a%20b.js\r\nfile:///c.css\n" };
  }};
  await drop.handleDrop(undefined, transfer, {});
  await drop.handleDrop(undefined, transfer, {isCancellationRequested:true});
  assert.deepEqual(added, [["file:///a%20b.js", "file:///c.css"]]);
});
