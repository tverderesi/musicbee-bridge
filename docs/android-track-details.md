# Android track details and local synced lyrics

The app reads tags from the active track using Android's embedded metadata
reader. It can return title, artist, album, album artist, genre, composer, track
number, and disc number. Availability depends on the file's tags and device
decoder. Missing values remain absent; filename and indexed title are not used
as tags. Last.fm continues using its existing separate reader contract, which
requires an embedded title and artist.

The app can read a sibling LRC file (for example, `Track 01.lrc` next to
`Track 01.flac`) only when the music track is sourced from an explicitly selected
folder grant. It matches the exact basename and treats the `.lrc` extension
case-insensitively. Ambiguous duplicates, malformed text, and files larger than
256 KiB are ignored. UTF-8 and BOM-marked UTF-8/UTF-16 are supported. No lyrics
service, wider permissions, or writes are involved. Tracks added only as
individual files or through the Android device index do not grant access to
adjacent files; use a folder selection for sidecar lyrics.

## Disposable device check

1. Import a folder containing two nested albums with same-named tracks and
   different LRC files. Include actual tags on one file and no tags on the other.
2. Play each file and verify the displayed lyrics and tags belong to the current
   track and keep pace when seeking. Switch tracks quickly during loading.
3. Deny or revoke the folder grant and verify no sidecar lyrics load. Try an
   individual file without a folder grant and an oversized or malformed LRC.
4. Repeat after restarting the app with a persisted folder grant.
