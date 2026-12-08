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
