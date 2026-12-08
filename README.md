# MusicBee Bridge

Local REST bridge for MusicBee's native plugin API. No direct `.mbl` edits.

## Status
Experimental source; not yet validated inside MusicBee. Do not use against your only copy of a music library.

## Build
Download the official [MusicBeeInterface.cs](https://getmusicbee.com/download/plugins/MusicBeeInterface.cs) into `plugin/`, then run `dotnet build plugin -c Release` on Windows. Copy `MB_Bridge.dll` into MusicBee's Plugins folder. Restart MusicBee.

## Security
Loopback only; bearer token required for all requests. Writes additionally require an explicit environment opt-in and expected old genre. Metadata commits can change audio files. Back up first.

## Roadmap
Genre preview and compare-and-set edits, persistent journal and rollback, playlists, OpenAPI, MCP, and dashboard. Only features implemented in source should be considered available.
