# Android device library verification

The Android player can add indexed music with the user’s **Music and audio**
permission. The import reads the MediaStore audio index, including attached shared
storage. It does not enumerate arbitrary folders, request write/management access,
or modify media. The manual file and folder pickers do not need this permission.

Use a disposable Android profile or emulator, not a personal library, on Android
13+ and, if available, Android 12 or older:

1. Put two synthetic audio files in `Music/Fixture/Disc 1/` and
   `Music/Fixture/Disc 2/`. Give one a distinct title/artist/album tag. Add a test
   notification sound under `Notifications/`. Wait for Android to index the
   fixtures before testing.
2. With a fresh app install, confirm no permission prompt until choosing the
   device-library import. Decline the permission. No indexed tracks should appear;
   adding and playing a file through the picker should still work.
3. Try the import again (or grant permission through Android's app settings if the
   OS stopped offering the prompt). The indexed music should appear with its
   available tags and folder names, but not the notification sound. Confirm play,
   pause, and seek on one indexed track. Refresh twice; the same source should
   not appear twice. A file picked by a separate document provider may appear
   under another source because that provider gives a different identity.
4. Relaunch. Grant is still active and imported music is visible. Remove a
   fixture and refresh; it should disappear from the device index while
   picker-selected files remain. Revoke music access in Android settings and
   relaunch; only manually selected files with separate valid grants should remain.
5. On Android 13+, check that the requested permission is music and audio (not
   photos/videos or all files). On older supported versions, Android exposes only
   the legacy shared storage read permission; the player still queries only music.

A Kotlin compile and a successful APK build are not a substitute for this
permission and playback test. Media session, notifications, and background
system controls are separate from this import.
