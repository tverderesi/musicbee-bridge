import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

const archiveName = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,99})\.(zip|apk|dmg)$/;

export async function checksums(directory: string, expectedNames: readonly string[]) {
  if (expectedNames.length === 0 || new Set(expectedNames).size !== expectedNames.length ||
      expectedNames.some((name) => !archiveName.test(name))) {
    throw new Error("Expected a nonempty list of unique archive names");
  }
  const wanted = [...expectedNames].sort();
  const actual = (await readdir(directory)).sort();
  if (actual.length !== wanted.length || actual.some((name, i) => name !== wanted[i])) {
    throw new Error("Artifact directory does not match the expected names");
  }
  const entries: string[] = [];
  for (const name of wanted) {
    const path = join(directory, name);
    const info = await lstat(path);
    if (!info.isFile() || info.size === 0) throw new Error("Artifact must be a nonempty regular file");
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    entries.push(`${hash.digest("hex")}  ${name}`);
  }
  return entries.join("\n") + "\n";
}
