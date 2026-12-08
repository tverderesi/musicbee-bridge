# MusicBee Bridge MCP

Run from the repository with Node 22+, dependencies installed, and the MusicBee plugin listening on the same Windows host. Give your MCP host the absolute path to the repo and configure its secret environment to pass `MUSICBEE_BRIDGE_TOKEN`. Launch `pnpm --dir /absolute/path/to/musicbee-bridge/packages/mcp start` or use the equivalent Windows path. The bridge origin defaults to `http://127.0.0.1:18888`. `MUSICBEE_BRIDGE_URL` can set a different port on `127.0.0.1`. Never paste credentials into model-visible prompts or source control.

The stdio adapter lists tracks, genres and playlists by default. It never exposes an HTTP MCP listener. It does not forward arbitrary URL, file, or database paths. Reads require the same bearer token as the plugin.

## Write state machine

1. Write tools are not registered unless `MUSICBEE_MCP_WRITES=1`. The native plugin separately requires `MUSICBEE_BRIDGE_ENABLE_WRITES=1` to commit.
2. Ask for a preview, then inspect the old and proposed values. A preview changes no tracks or playlists. The adapter retains one pending entry for each plan produced in the current process. Expired, unrecognized or consumed plan IDs fail closed.
3. A commit consumes that entry and uses the [MCP form elicitation](https://ts.sdk.modelcontextprotocol.io/v2/servers/elicitation) user interaction, showing the exact preview. Approval must explicitly be true. A tool parameter, cancellation, decline, missing capability, unsupported host or runtime error cannot substitute for approval.
4. The plugin rechecks each expected value and journals the operation. A stale plan or concurrent edit must not silently overwrite newer data. Commits are not retried automatically. If the transport disappears during a commit, inspect the track, playlist or native journal before trying again.
5. MCP rollback is only offered for a recent commit known to this process and requires a separate approval. The native journal records the inverse and compares post-write values first. Use the REST interface to review other rollback candidates deliberately.

MCP imposes tighter batch bounds on previews so an approval stays inspectable. Use the OpenAPI contract in `docs/openapi.json` for the broader REST limits. No bulk delete or playlist creation is implemented.
