# MusicBee Player

Standalone React Native local player. The macOS slice uses the system file picker and AVFoundation; it does not connect to the MusicBee plugin or use the network in player code. Keep local music where it is: the player opens selected files read-only, does not modify tags, and doesn’t upload or copy media. The queue is restored from native file grants used read-only on restart where the provider supports persistent access. Track selection, current position, and language choice remain session-only. Moved, revoked, or provider-only files may need to be added again.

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

## Android and iOS builds

Android uses the system Storage Access Framework and Android MediaPlayer. There is no shared-storage permission; each file must be user-selected. From the repository after installing workspace dependencies, run `cd apps/player/android && ./gradlew :app:assemblePreview` with JDK 17 and the toolchain in `android/build.gradle`. Its APK uses a temporary debug key only for testing, bundles its own JavaScript, and omits developer network permissions. Store release signing is not configured. Debug via `pnpm --filter @musicbee-bridge/player android` with Metro.

iOS uses the system document picker and AVFoundation. Run `pod install --project-directory=apps/player/ios`, then build scheme `MusicBeePlayer` in `apps/player/ios/MusicBeePlayer.xcworkspace`. An unsigned simulator build is not installable on a physical iPhone; a signed build requires Apple provisioning.

Run the same file-picker, audible-playback, queue and cancellation checks on each device. Native compilation, device playback, supported-format acceptance, background playback, audio focus, media keys and gapless transitions are not verified. Folder indexing, optional MusicBee streaming, and optional scrobbling remain distinct milestones. Neither adapter writes audio files or exposes their paths to JavaScript.

## Offline-library verification

The native library stores names, opaque identifiers, and file-picker grants in application-private preferences. macOS retains app-scoped read-only bookmarks; iOS opens security-scoped bookmarks; Android takes only persistable read grants. It never copies audio. Android backup is disabled. Killing and restarting the app must restore eligible tracks in order without playing automatically. Test a revoked or moved throwaway file and confirm no file edits are attempted. Scope restoration on real devices is not yet verified; grants that cannot be stored are session-only.
