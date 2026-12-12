# Disposable Samsung Music playlist rehearsal for Windows

This is a two-part check. The offline CLI assertions can run anywhere. Part two
requires an **authorized, disposable** Windows MusicBee profile and two
synthetic FLACs; actual import and playback are not verified by this page.
Do not open the usual MusicBee profile, use an existing playlist, or touch its
library or tracks. Neither the MusicBee Bridge DLL nor Last.fm is needed here.

## 1. Validate staging without opening MusicBee

Save the following text files as UTF-8 in a disposable folder. The Windows
paths below are deliberately fictional. For part two, use the drive and
folder of your disposable media, changing the root and catalog paths together.

`fixture-catalog.json`:

```json
{
  "sourceRoot": "/storage/1234-5678/Music",
  "windowsRoot": "D:\\MB-Playlist-Fixture",
  "tracks": [
    { "id": "one", "path": "D:\\MB-Playlist-Fixture\\Album\\Coração.flac" },
    { "id": "two", "path": "D:\\MB-Playlist-Fixture\\Album\\Evening.flac" },
    { "id": "twina", "path": "D:\\MB-Playlist-Fixture\\Album\\Twin.flac" },
    { "id": "twinb", "path": "D:\\MB-Playlist-Fixture\\Album\\TWIN.flac" }
  ]
}
```

`fixture-valid.m3u`:

```m3u
#EXTM3U
/storage/1234-5678/Music/Album/Coração.flac
/storage/1234-5678/Music/Album/Evening.flac
/storage/1234-5678/Music/Album/Coração.flac
```

`fixture-blocked.m3u`:

```m3u
#EXTM3U
/storage/1234-5678/Music/Album/Coração.flac
Album/Evening.flac
/storage/1234-5678/Music/Album/Missing.flac
/storage/1234-5678/Music/Album/Bad?.flac
/storage/1234-5678/Music/Album/Twin.flac
```

Use absolute input filenames when the files are outside the workspace. The
following commands assume the files are under `<repo>/scratch`, described
with paths relative to the shared package (where pnpm runs the script). Create
this disposable directory only if it does not exist; do not commit it.

```sh
pnpm --filter @musicbee-bridge/shared playlist:stage --input ../../scratch/fixture-valid.m3u --catalog ../../scratch/fixture-catalog.json
pnpm --filter @musicbee-bridge/shared playlist:stage --input ../../scratch/fixture-valid.m3u --catalog ../../scratch/fixture-catalog.json --output ../../scratch/fixture-valid.m3u8
pnpm --filter @musicbee-bridge/shared playlist:stage --input ../../scratch/fixture-blocked.m3u --catalog ../../scratch/fixture-catalog.json --output ../../scratch/fixture-blocked.m3u8
```

- The first command reports `ready` without creating a file. The second
  reports `staged`; its UTF-8 M3U8 has CRLF lines, a single header, and
  **Coração, Evening, Coração** in that order. Running it again refuses to
  overwrite the first output.
- The third command reports `blocked`, exits nonzero, writes no output, and
  shows lines 2–6 as `matched`, `unmapped`, `missing`, `invalid`,
  and `ambiguous`. Do not turn its partial matches into a playlist.

## 2. Verify inside MusicBee on Windows

1. Confirm that MusicBee is running with the disposable profile and library
   before opening the staged **valid** M3U8. Put only the two synthetic
   FLACs at the corresponding fixture paths. Give them distinct titles or
   durations to recognize them during playback. No `Twin` files are needed.
2. Import into a new disposable playlist. Verify the order and the repeated
   first track in MusicBee’s playlist view. Play both unique tracks and verify
   that the Unicode filename resolves. If MusicBee drops a repeat or substitutes
   a path, record what it actually did; do not mark import parity as passed.
3. Record the Windows and MusicBee versions, the staged file checksum, playlist
   row count, and playback result. Keep the report free of real library paths
   or credentials. Report staging, import, and playback as three independent
   checks.
