const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, writeFile, mkdir, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { resolveCodeFiles } = require("../out/services/session/codeFiles");

test("only local, existing JS and CSS files are queued, in order", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "convert-drop-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const js = join(dir, "test #1.JS");
  const css = join(dir, "style.css");
  const folder = join(dir, "folder.js");
  await writeFile(js, "");
  await writeFile(css, "");
  await mkdir(folder);
  const result = await resolveCodeFiles([
    pathToFileURL(js).href, css, js, folder, "relative.js", join(dir, "gone.js"),
    "https://example.com/a.js", "file://server/path/file.js", __filename, null,
  ]);
  assert.deepEqual(result, { paths: [js, css], skipped: 7 });
});
