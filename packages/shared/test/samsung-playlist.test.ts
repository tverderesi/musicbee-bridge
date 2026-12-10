import assert from "node:assert/strict";
import { test } from "node:test";
import { planSamsungPlaylist } from "../src/playlist-import/plan.ts";

const sourceRoot = "/storage/ABCD-1234/Music";
const windowsRoot = "D:\\Music";
const mapping = { sourceRoot, windowsRoot };
const text = (...lines: string[]) => ["\uFEFF#EXTM3U", ...lines, ""].join("\r\n");
const row = (file: string) => `${sourceRoot}/${file}`;

test("stages a separate M3U in original order with repeats and Unicode intact", () => {
  const a = { id: "a", path: "D:\\Music\\Álbum\\Canção.flac" };
  const b = { id: "b", path: "D:\\Music\\Other.flac" };
  const planned = planSamsungPlaylist(text("#EXTINF:10,not used", row("other.flac"),
    row("Álbum/Canção.flac"), row("other.flac")), mapping, [a, b]);
  assert.deepEqual(planned.rows.map((r) => r.status === "matched" && r.track.id), ["b", "a", "b"]);
  assert.deepEqual(planned.rows.map((r) => r.line), [3, 4, 5]);
  assert.equal(planned.stagedM3u, ["#EXTM3U", b.path, a.path, b.path, ""].join("\r\n"));
});

test("reports unmapped, missing and ambiguous items and never writes a partial export", () => {
  const planned = planSamsungPlaylist(text(
    row("missing.flac"), row("case.flac"), row("format.flac"), row("CANÇÃO.flac"),
    "/storage/ABCD-1234/Music Library/sibling.flac",
    "https://example.com/a.flac",
  ), mapping, [
    { id: "a", path: "D:\\Music\\CASE.flac" },
    { id: "b", path: "D:\\Music\\case.flac" },
    { id: "c", path: "D:\\Music\\format.mp3" },
    { id: "d", path: "D:\\Music\\canção.flac" },
  ]);
  assert.deepEqual(planned.rows.map((r) => r.status), ["missing", "ambiguous", "missing", "missing", "unmapped", "unmapped"]);
  assert.equal(planned.stagedM3u, null);
});

test("rejects traversal, injected drive or device paths, and ambiguous source mappings", () => {
  const planned = planSamsungPlaylist(text(row("../other.flac"), row("C:/other.flac"),
    row("folder\\another.flac"), row("file.flac:stream"), row("COM1.flac"), row("CON .flac")),
  mapping, []);
  assert.deepEqual(planned.rows.map((r) => r.status), new Array(6).fill("invalid"));
  assert.equal(planned.stagedM3u, null);
  for (const root of ["D:", "D:relative", "\\\\server\\share", "D:\\Music\\.."]) {
    assert.throws(() => planSamsungPlaylist("", { ...mapping, windowsRoot: root }, []), TypeError);
  }
  assert.throws(() => planSamsungPlaylist("", { ...mapping, sourceRoot: "/music/../" }, []), TypeError);
  assert.throws(() => planSamsungPlaylist("x".repeat(2 * 1024 * 1024 + 1), mapping, []), RangeError);
  assert.equal(planSamsungPlaylist(text("# nothing"), mapping, []).stagedM3u, null);
});

test("matches Windows drive roots and slash spellings against explicit catalog only", () => {
  const planned = planSamsungPlaylist(text(row("song.flac")), { sourceRoot: sourceRoot + "/", windowsRoot: "d:/" }, [
    { id: "decoy", path: "D:/sub/song.flac" },
    { id: "known", path: "d:/Song.flac" },
  ]);
  assert.equal(planned.stagedM3u, "#EXTM3U\r\nD:\\Song.flac\r\n");
});
