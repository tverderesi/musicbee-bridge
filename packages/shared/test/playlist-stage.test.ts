import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/playlist-import/cli.ts", import.meta.url));

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "playlist-stage-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = join(dir, "test.m3u");
  const catalog = join(dir, "catalog.json");
  const output = join(dir, "staged.m3u8");
  const tracks = [
    { id: "one", path: "D:\\Music\\Blue.flac" },
    { id: "two", path: "D:\\Music\\Coração.FLAC" },
    { id: "amb-a", path: "D:\\Music\\Amb.flac" },
    { id: "amb-b", path: "D:\\Music\\AMB.flac" },
  ];
  await writeFile(catalog, JSON.stringify({ sourceRoot: "/storage/1234/Music", windowsRoot: "D:\\Music", tracks }));
  const run = (...args: string[]) => spawnSync(process.execPath, [
    "--import", "tsx", cli, "--input", input, "--catalog", catalog, ...args,
  ], { encoding: "utf8" });
  return { dir, input, catalog, output, run };
}

const fullPlaylist = "\uFEFF#EXTM3U\r\n/storage/1234/Music/Coração.FLAC\r\n/storage/1234/Music/Blue.flac\r\n/storage/1234/Music/Coração.FLAC\r\n";

test("dry-run does not write; explicit staging preserves UTF-8, exact paths, order, repeats", async (t) => {
  const { dir, input, output, run } = await fixture(t);
  await writeFile(input, fullPlaylist);
  let result = run();
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "ready");
  assert.deepEqual(report.rows.map((row: { track: { id: string } }) => row.track.id), ["two", "one", "two"]);
  assert.deepEqual((await readdir(dir)).sort(), ["catalog.json", "test.m3u"]);
  result = run("--output", output);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, "staged");
  assert.deepEqual(await readFile(output), Buffer.from("#EXTM3U\r\nD:\\Music\\Coração.FLAC\r\nD:\\Music\\Blue.flac\r\nD:\\Music\\Coração.FLAC\r\n"));
  assert.equal(await readFile(input, "utf8"), fullPlaylist);
});

test("every unresolved row is reported and no partial or empty playlist is emitted", async (t) => {
  const { dir, input, output, run } = await fixture(t);
  await writeFile(input, fullPlaylist + [
    "/storage/1234/Music/Blue.mp3", "/storage/1234/Music/Amb.flac",
    "/storage/1234/Music/../Blue.flac", "relative.flac", "/storage/OTHER/Music/Blue.flac",
  ].join("\n"));
  const result = run("--output", output);
  assert.equal(result.status, 2, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "blocked");
  assert.deepEqual(report.rows.map((row: { line: number; status: string }) => [row.line, row.status]), [
    [2, "matched"], [3, "matched"], [4, "matched"], [5, "missing"], [6, "ambiguous"],
    [7, "invalid"], [8, "unmapped"], [9, "unmapped"],
  ]);
  await writeFile(input, "#EXTM3U\n");
  assert.equal(run("--output", output).status, 2);
  assert.deepEqual((await readdir(dir)).sort(), ["catalog.json", "test.m3u"]);
});

test("existing destination is not replaced and staging leaves no temp files", async (t) => {
  const { dir, input, output, run } = await fixture(t);
  await writeFile(input, fullPlaylist);
  await writeFile(output, "keep this");
  const result = run("--output", output);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(await readFile(output, "utf8"), "keep this");
  assert.deepEqual((await readdir(dir)).sort(), ["catalog.json", "staged.m3u8", "test.m3u"]);
});

test("malformed UTF-8, wrong output suffix and invalid catalog fail before publishing", async (t) => {
  const { dir, input, catalog, output, run } = await fixture(t);
  await writeFile(input, Buffer.from([0xff]));
  assert.equal(run("--output", output).status, 1);
  await writeFile(input, fullPlaylist);
  assert.equal(run("--output", join(dir, "wrong.m3u")).status, 1);
  await writeFile(catalog, '{"tracks":[{"path":true}]}');
  assert.equal(run("--output", output).status, 1);
  assert.deepEqual((await readdir(dir)).sort(), ["catalog.json", "test.m3u"]);
});

test("repeated rows cannot expand into an oversized output", async (t) => {
  const { dir, input, catalog, output, run } = await fixture(t);
  const windowsRoot = "D:\\" + "longfolder\\".repeat(700) + "Music";
  await writeFile(catalog, JSON.stringify({
    sourceRoot: "/storage/1234/Music", windowsRoot,
    tracks: [{ id: "one", path: windowsRoot + "\\Blue.flac" }],
  }));
  await writeFile(input, "/storage/1234/Music/Blue.flac\n".repeat(1100));
  const result = run("--output", output);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /output limit/);
  assert.deepEqual((await readdir(dir)).sort(), ["catalog.json", "test.m3u"]);
});
