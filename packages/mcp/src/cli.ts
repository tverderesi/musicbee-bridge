import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createBridgeClient } from "@musicbee-bridge/client";
import { createServer } from "./server.ts";

async function main() {
  const token = process.env.MUSICBEE_BRIDGE_TOKEN;
  if (!token) throw new Error("Missing bridge token.");
  const bridge = createBridgeClient({ token, baseUrl: process.env.MUSICBEE_BRIDGE_URL });
  const writes = process.env.MUSICBEE_MCP_WRITES === "1";
  serveStdio(() => createServer(bridge, writes));
}

main().catch(() => {
  process.stderr.write("Could not start MusicBee MCP. Check the token and loopback URL settings.\n");
  process.exitCode = 1;
});
