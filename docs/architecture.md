# Architecture

MusicBee remains authoritative when connected; the player also supports standalone local libraries. Never edit the proprietary MBL database directly.

## Components
- plugin: C# MusicBee plugin, loopback HTTP, authenticated access, explicit write opt-in, preview and journal.
- packages/client: typed REST client.
- packages/shared: shared contracts and the [offline playlist staging tool](../packages/shared/src/playlist-import/README.md).
- packages/mcp: tool adapter with explicit approval for writes.
- apps/player: React Native with React Native macOS; native playback adapter, local library and optional bridge connection.
- apps/dashboard: React/Vite library administration.

## Delivery order
1. Verify official plugin SDK and build DLL on Windows; read library and genres.
2. Compare-and-set genre edits, persistent journal, rollback and tests on disposable files.
3. Playlist read/write and import matching; publish OpenAPI contract and client.
4. macOS player prototype: local file picker, queue, play/pause, seek, volume, FLAC validation. Verify React Native macOS and native audio dependency compatibility before pinning versions.
5. Authenticated optional LAN streaming with explicit opt-in; no arbitrary filesystem paths; range requests; no public exposure by default.
6. Android/iOS adapters, offline cache, MCP and dashboard.

## Acceptance
No destructive write without explicit opt-in; no silent overwrite of concurrent edits; no credentials in logs; audio playback tested on real macOS hardware; gapless playback and media keys separately verified. Initial work is not production ready.
