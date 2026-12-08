# MusicBee Player

Standalone React Native local player. The macOS slice uses the system file picker and AVFoundation; it does not connect to the MusicBee plugin or use the network in player code. Keep local music where it is: the player opens selected files read-only, does not modify tags, and doesn’t upload or copy media. The queue and language choice are session-only in this milestone.

## macOS build

Requirements: macOS 14+, Xcode, CocoaPods, Node 22+ and the repository’s pinned pnpm. [React Native macOS](https://microsoft.github.io/react-native-macos/docs/getting-started) requires matching React Native release series. The pinned npm peer set is React Native 0.81.6, React Native macOS 0.81.12, and React 19.1.4. For the first native module, the CocoaPods project uses the legacy bridge.

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @musicbee-bridge/player check
pod install --project-directory=apps/player/macos
xcodebuild \
  -workspace apps/player/macos/MusicBeePlayer.xcworkspace \
  -scheme MusicBeePlayer-macOS -configuration Release \
  -derivedDataPath /tmp/musicbee-player-build build
open /tmp/musicbee-player-build/Build/Products/Release/MusicBeePlayer.app
```

Debug takes a Metro server: run `pnpm --filter @musicbee-bridge/player start`, then `pnpm --filter @musicbee-bridge/player macos`.

## Real-Mac acceptance gate

Use synthetic, throwaway audio in different formats; don't start with your library. For example, with FFmpeg installed:

```sh
ffmpeg -f lavfi -i 'sine=frequency=440:duration=20' -c:a flac /tmp/player-fixture.flac
ffmpeg -f lavfi -i 'sine=frequency=660:duration=5' -c:a pcm_s16le /tmp/player-fixture.wav
```

Open both via **Add files** and confirm both are in the queue. Begin playback with the FLAC selected, verify audible tone and a position that advances, then test pause/resume, a 15-second seek, and both volume controls. Verify the second file plays on natural completion, Previous replays the prior track, and cancelling the picker leaves the queue unchanged. Repeat with no MusicBee server and network disconnected. Test an unreadable or unsupported file and confirm the UI reports an error without removing an existing valid queue. A compilation, app opening, or a generated fixture alone does not certify audio playback. Media keys and gapless transitions are separate acceptance gates.

## Playback state and invariants

`empty → ready → playing ↔ paused → ended`; a pick appends to the queue without changing playback, selection reloads a track, and only the native completion event advances to the next track. Failed loads leave existing native playback unchanged. Seek clamps to the loaded duration; volume clamps to 0–100%. The hook serializes mutations and uses a generation check to prevent late poll responses from overwriting a later command. Native audio accepts only opaque picker-generated IDs, not file paths from JavaScript. Paths, logs, and playback position are not exported. Security-scoped access is paired with release when switching files or destroying the module.

Android/iOS adapters, persistence, optional MusicBee integration/streaming, Last.fm, and gapless/media keys are later work. Native macOS compilation and physical audio tests are not yet confirmed.
