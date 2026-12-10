# Stage a Samsung Music playlist for Windows

`planSamsungPlaylist(text, mapping, catalog)` (exported from
`@musicbee-bridge/shared/playlist-import`) is a dry run. It accepts UTF-8 M3U or
M3U8 text decoded by the caller, an explicit Android folder to Windows folder
mapping, and a caller-supplied catalogue of verified Windows files. Use it once
per named playlist; the caller keeps that playlist's original filename.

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

There is no file, network, MusicBee, or operating-system I/O. The caller must
verify the catalogue and choose where to write a **new** M3U8 file; never replace
the original list. This feature does not add tracks to To Sync, edit audio,
or create a playlist inside MusicBee. The Windows host rehearsal remains a
separate check.

Run `pnpm --filter @musicbee-bridge/shared check` for synthetic fixtures covering
order, repeats, Unicode filenames, missing and ambiguous files and unsafe
paths.
