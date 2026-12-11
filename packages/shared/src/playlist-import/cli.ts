import { parseArgs } from "node:util";
import { stagePlaylistFile } from "./stage-file.js";

const usage = "Usage: pnpm --filter @musicbee-bridge/shared playlist:stage --input <playlist> --catalog <catalog.json> [--output <new.m3u8>]";

try {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      catalog: { type: "string" },
      output: { type: "string" },
      help: { type: "boolean" },
    },
  });

  if (values.help) {
    console.log(usage);
  } else if (!values.input || !values.catalog) {
    console.error(usage);
    process.exitCode = 1;
  } else {
    const result = await stagePlaylistFile(values.input, values.catalog, values.output);
    console.log(JSON.stringify(result));
    if (result.status === "blocked") process.exitCode = 2;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Playlist staging failed.");
  process.exitCode = 1;
}
