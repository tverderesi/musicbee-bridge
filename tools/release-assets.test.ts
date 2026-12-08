import { equal, rejects } from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checksums } from "./release-assets.ts";

async function fixture(run: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "musicbee-assets-"));
  try { await run(directory); } finally { await rm(directory, { force: true, recursive: true }); }
}

test("sorts explicit archive names and emits stable SHA-256 lines", () => fixture(async (directory) => {
  await writeFile(join(directory, "player.zip"), "abc");
  await writeFile(join(directory, "bridge.zip"), "abc");
  const hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  equal(await checksums(directory, ["player.zip", "bridge.zip"]), `${hash}  bridge.zip\n${hash}  player.zip\n`);
}));

test("rejects missing, extra, duplicate and empty artifacts", () => fixture(async (directory) => {
  await writeFile(join(directory, "bridge.zip"), "");
  await rejects(checksums(directory, ["missing.zip"]), /does not match/);
  await rejects(checksums(directory, ["bridge.zip", "bridge.zip"]), /unique archive names/);
  await rejects(checksums(directory, ["bridge.zip"]), /nonempty regular file/);
  await writeFile(join(directory, "bridge.zip"), "abc");
  await writeFile(join(directory, "unexpected.zip"), "abc");
  await rejects(checksums(directory, ["bridge.zip"]), /does not match/);
}));

test("rejects links and names outside the artifact format", () => fixture(async (directory) => {
  await symlink(join(directory, "no-real-file"), join(directory, "bridge.zip"));
  await rejects(checksums(directory, ["bridge.zip"]), /regular file/);
  await rejects(checksums(directory, ["../bridge.zip"]), /archive names/);
}));
