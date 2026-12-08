# Local music library

The library is the home screen. Use the scrollable Tracks, Albums, Artists,
Folders, Playlists, Genres and Composers tabs, or search titles and available
tags. An active track appears in the bottom player; tap it to expand Now
Playing. Choose the queue button to see the exact playback order.

- Add files or select a folder and its subfolders on macOS, Android or iOS.
  The system grants access to that selection. See [Folder import](../../docs/folder-import.md)
  for provider and size limits.
- Android can also import songs indexed by MediaStore, after an explicit
  permission prompt. Albums and artists use known tags, not guessed tags.
- Favorites and local playlists store track IDs, not copies of the music.
  Playlist order is playback order. Search filters the collection you play.
- Missing tags fall back to an uncategorized group and generated artwork.
  The offline preview does not connect to MusicBee or Last.fm.

## States and invariants

| Transition | State owner | Result |
| --- | --- | --- |
| Choose a tab, search, or open a group | Player view | Change only browsing state |
| Tap a track or Play all | Playback hook | Load native audio and capture the visible collection as its queue |
| Open mini-player, queue, settings, or phone shortlist | Player view | The existing playback provider remains mounted |
| Toggle shuffle | Playback hook | Preserve active track and membership; show the actual new order |
| Auto-advance | Playback hook | At repeat-one, replay the same track; at repeat-all, wrap; otherwise stop at the end |
| Choose a folder / device library | Native adapter | Import only the selected scope; never copy or modify music |
| Edit a playlist | Preferences hook | Save ID lists locally in write order; do not overwrite if restore fails |

Verify on a device with a disposable folder containing nested audio and a
non-audio file: cancel the picker, import, re-import, switch tabs, search,
play, seek, open the queue, reach the final track, and reopen the app to
check that imported files, favorites and playlists are still available.

## Offline synchronized lyrics

Import the folder containing the song and an adjacent UTF-8 sidecar (including UTF-8 BOM if present), for example `A Song.flac` and `A Song.lrc`. Open **Lyrics** in Now Playing. **Follow playback** shows the current line and surrounding lines. **Browse lyrics** keeps scrolling under your control; tap a timestamp to seek. Supported LRC includes repeated timestamps, centiseconds/milliseconds, blank timed lines, and signed offsets (positive values make lyrics appear earlier). Enhanced LRC word timings are treated as line-level lyrics, not karaoke. Plain text without timestamps is not displayed as synced lyrics.

The native reader is optional. It can read adjacent files only with an existing explicit folder grant; importing individual tracks or using the Android device media index alone does not grant access to neighboring files. The player does not search the Internet or transmit lyric content. Text is capped at 256 KiB at the native boundary and the JS parser limits expanded cues to 5,000. Missing, unsupported or unreadable lyrics are not playback errors. Results are tied to the active track; seek commands reject a stale track ID and clamp to the duration.

Embedded tag enrichment for the loaded track is optional and updates the in-memory library and active queue without changing track identity, queue order, or playlist membership. Valid index tags and the filename fallback survive invalid or missing enrichment. Album groups use disc/track tags when known; no background scan is implied by this step.
