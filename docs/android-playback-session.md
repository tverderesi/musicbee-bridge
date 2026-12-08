# Android playback controls and lifetime

One native player owns the current track and the measured playback position.
Android's MediaSession publishes only that snapshot. Play, pause and seek
commands from Android, a connected headset, or the app use the same player.
The private service does not hold or invent a second queue, and does not
advertise previous/next controls. The app retains ownership of its queue.
Android does not restart old playback after process death.

| Transition | What Android publishes or does |
| --- | --- |
| No loaded track | Session inactive, no media controls |
| Track prepared | Paused/ready metadata and duration; no playback or service start |
| Explicit play, no playback service | Start the private service with a media notification; request audio focus once promoted; start only the same prepared player |
| MediaPlayer accepts start | Playing snapshot, ongoing notification, headset-disconnect monitoring |
| Position changed | Publish actual position after the player's seek callback, not a requested estimate |
| Pause, focus interruption, or headset disconnect | Pause without auto-resume, release audio focus, release the receiver and demote the service after a short grace interval |
| Playback ends | Publish ended, leave queue advancement to the app; the grace interval allows that next load without guessing |
| Player closes | Release MediaSession, notification, foreground service and native player |

The grace period is three seconds; a paused notification expires after five
minutes. Android may discard the background service earlier. The player requests
no notification runtime permission: media-session notifications are an Android
exception. A foreground playback service and partial wake lock do not grant
network or file access.

## Disposable device smoke test

Verify on Android 13+ and, if available, Android 12 or earlier. Install a
debug-key preview on a test profile and use two short synthetic audio files:

1. Add and play a fixture. Leave the app, turn off the screen and confirm
   playback continues. Open Android's media controls and check the displayed
   track, play/pause state and seek position. Pause using Android, return to the
   app and confirm its UI agrees. Resume using Android while the media card is
   still available. Check that no second audio stream starts.
2. With the player audible, start an audio-focus interruption on the test
   device or disconnect a headset. Verify playback pauses and does not
   spontaneously restart when the interruption ends.
3. Seek within a fixture using a device which exposes timeline controls.
   Confirm displayed position comes from the player, and controls never show
   success after a failed load. Do not expect system next/previous buttons.
4. End the last track and confirm the service demotes. Confirm the stale
   notification expires and relaunch does not restart old playback. Foreground
   queue advancement should still follow the app's visible queue, never the
   full device library by default.

A Kotlin compile does not verify Android runtime/background lifecycle or
OEM system controls. Use a real device to confirm those.
