# Playback settings

Pocket Hi-Fi's Settings tab keeps playback choices, queue controls, local import, appearance, and permissions in separate sections. Last.fm and To Sync remain optional; local playback uses neither.

## Sleep timer

```mermaid
stateDiagram-v2
    Off --> Armed: pick a duration
    Armed --> Armed: pick another duration
    Armed --> Off: cancel
    Armed --> Due: wall-clock deadline passes
    Due --> Off: playback is paused or already stopped
```

- The timer is session-local and expires by wall clock, not by elapsed track time. Pausing, seeking, changing speed, and moving between tracks do not reset it.
- While the app's JS thread is active, the deadline is checked every 250 ms. A pending transport operation can finish before the deadline is serviced. The JS queue cannot advance past the deadline. The timer pauses playback rather than toggling it or clearing the queue.
- This is not a native alarm. If the OS suspends JavaScript, the timer checks the deadline when it resumes and pauses any ongoing playback. Force quitting clears it.

## Playback speed

1× is the default; 0.5×, 0.75×, 1.25×, 1.5×, and 2× can also be selected. Speed is session-local and follows the player across track changes. Changing speed while paused does not start playback. Time and timed lyrics still use the track's source position, not elapsed wall time. The control only appears when the native bridge supports it.

Crossfade, silence detection, gapless playback, and lock-screen behavior switches are not advertised as available in Settings until their engine support is in place.
