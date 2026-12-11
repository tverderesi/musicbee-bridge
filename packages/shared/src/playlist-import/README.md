# Stage a Samsung Music playlist offline

This command translates exported absolute Android paths into Windows paths using an explicit catalog. It never searches folders, copies tracks, calls MusicBee, or alters the library or the source playlist.

Run from the repo root after the frozen pnpm install. Use a catalog JSON like this synthetic example:

```json
{
  "sourceRoot": "/storage/1234-5678/Music",
  "windowsRoot": "D:\\Music",
  "tracks": [
    { "id": "one", "path": "D:\\Music\\Album\\Coração.flac" }
  ]
}
```

A row such as `/storage/1234-5678/Music/Album/Coração.flac` matches. Supply a catalog you have verified separately: a match is not confirmation that the target file exists.

```sh
pnpm --filter @musicbee-bridge/shared playlist:stage --input sample.m3u --catalog catalog.json
pnpm --filter @musicbee-bridge/shared playlist:stage --input sample.m3u --catalog catalog.json --output staged.m3u8
```

| State | Meaning |
| --- | --- |
| ready (exit 0) | All rows match; dry run wrote nothing. |
| blocked (exit 2) | Empty or unresolved playlist; review the JSON report by line number. No file was created. |
| staged (exit 0) | New UTF-8 M3U8 created preserving row order and repeats. |
| command error (exit 1) | The inputs or destination could not be used. An existing output is never overwritten. |

Inputs must be UTF-8. The command limits the playlist to 2 MiB and the catalog to 64 MiB and 250,000 tracks. Output staging needs a local folder on a filesystem that supports hard links (such as NTFS); it fails rather than falling back to an unsafe overwrite. Use a new destination name. The report includes paths and is intended to stay local. MusicBee import and playback are separate manual verification steps.

## Planner contract

`planSamsungPlaylist(text, mapping, catalog)` is also available from
`@musicbee-bridge/shared/playlist-import` for a dry run without file I/O.
The CLI uses this same planner and reports relative paths as unmapped.

| Input | Result |
| --- | --- |
| Matching whole source-folder prefix and one catalogue path | Matched |
| Outside that prefix | Unmapped |
| Unsafe Windows-relative path | Invalid |
| No corresponding file in the catalogue | Missing |
| More than one catalogue candidate | Ambiguous |

The planner preserves order, repeats, Unicode and literal extensions. Windows
drive case, separators and ASCII case are normalized for lookup; it does not
guess Unicode variants, search by title, or substitute another encoding or
extension. Any unresolved row blocks the staged M3U8 output. Playlist comments
and duration/display metadata are ignored in favor of file metadata.

Run `pnpm --filter @musicbee-bridge/shared check` to exercise the planner and CLI on disposable fixtures.
