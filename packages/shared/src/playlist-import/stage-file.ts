import { constants } from "node:fs";
import { link, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { z } from "zod";
import { planSamsungPlaylist } from "./plan.js";

const inputLimit = 2 * 1024 * 1024;
const catalogLimit = 64 * 1024 * 1024;
const catalogSchema = z.strictObject({
  sourceRoot: z.string().min(1),
  windowsRoot: z.string().min(1),
  tracks: z.array(z.strictObject({
    id: z.string().min(1).max(512),
    path: z.string().min(1).max(32767),
  })).max(250_000),
});

async function readUtf8(path: string, limit: number) {
  const file = await open(path, constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NONBLOCK));
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error("Expected a regular file within the size limit.");
    const buffer = Buffer.allocUnsafe(limit + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, null);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > limit) throw new Error("Input exceeds the size limit.");
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, offset));
  } finally {
    await file.close();
  }
}

/** Publish an already-complete file without replacing a prior export. */
async function publishNewFile(output: string, text: string) {
  const directory = await mkdtemp(join(dirname(output), ".playlist-stage-"));
  try {
    const candidate = join(directory, "playlist.m3u8");
    await writeFile(candidate, text, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await link(candidate, output);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function stagePlaylistFile(input: string, catalogFile: string, output?: string) {
  if (output !== undefined && extname(output).toLowerCase() !== ".m3u8") {
    throw new Error("The output file must end in .m3u8.");
  }
  const { sourceRoot, windowsRoot, tracks } = catalogSchema.parse(
    JSON.parse(await readUtf8(catalogFile, catalogLimit)),
  );
  const { rows, stagedM3u } = planSamsungPlaylist(await readUtf8(input, inputLimit), { sourceRoot, windowsRoot }, tracks);
  if (stagedM3u === null) return { status: "blocked", rows } as const;
  if (output === undefined) return { status: "ready", rows } as const;
  await publishNewFile(output, stagedM3u);
  return { status: "staged", rows } as const;
}
