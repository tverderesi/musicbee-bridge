# Recursive folder import

**Add folder** opens the operating system's folder picker. The app imports recognized audio files in the selected folder and its nested folders, and never searches sibling folders or automatically scans them in the background. Choosing a folder adds local references rather than copying or moving any music. File providers and codecs vary by platform; some listed files may not be playable. Canceling makes no changes.

- **Android:** The Storage Access Framework grants access to an individual folder tree. The system may disallow storage roots, Downloads itself, or app-private locations. Pick a music subfolder. The library stores a read-only tree grant and reuses it after restart when the provider allows persistence. Repeat imports deduplicate provider document IDs; no general audio or storage permission is needed for this picker.
- **macOS and iOS:** The system-provided URL supplies access to the selected folder. App bookmarks preserve read access when supported. Links, app bundles, and hidden entries are excluded. The iOS Files provider must support directory selection.
- **Current limits:** The local library is capped at 2,000 tracks. A scan that would exceed that cap or its 100,000-entry scan budget is rejected without importing anything. Pick a smaller folder. A provider can grant session-only access; if imported tracks disappear after restart, pick the folder again.

## Verification

For a platform smoke test, use a disposable folder with a playable clip, a second clip two folders deep, and a text file. Import it and confirm only the two clips are listed and playable. Reopen the same folder and confirm there are no duplicate rows. Cancel a second picker and verify the library is unchanged. Restart and confirm the entries remain playable when the provider supports persistent access. On Apple platforms place a symlink to a fixture outside the selected folder and ensure that track never appears.
