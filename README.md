# MusicBee Bridge

Local REST bridge for MusicBee's native plugin API. No direct `.mbl` edits.

## Status
Experimental source; not yet validated inside MusicBee. Do not use against your only copy of a music library.

## Build
Follow the [Windows build and verification guide](plugin/README.md) to verify the official SDK and compile `MB_Bridge.dll` before testing on a disposable MusicBee library.

## Security
Loopback only; bearer token required for all requests. Writes additionally require an explicit environment opt-in and expected old genre. Metadata commits can change audio files. Back up first.

## Roadmap
Genre preview and compare-and-set edits, persistent journal and rollback, playlists, OpenAPI, MCP, and dashboard. Only features implemented in source should be considered available.
