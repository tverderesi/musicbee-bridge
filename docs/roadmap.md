# MusicBee Bridge product roadmap

**Goal:** pick the individual FLAC tracks worth carrying on a phone, play them offline, and manage the source library without putting it at risk. MusicBee on Windows remains the source of truth when connected; the player also works without MusicBee.

## Where we are

- The bridge's SDK-independent Windows fixtures passed on [the native integration draft](https://github.com/tverderesi/musicbee-bridge/pull/3). That compiles and exercises bridge logic, not the MusicBee plugin DLL. Building the actual DLL requires the official, checksum-pinned SDK supplied through an authorized local path. The DLL has not been loaded or exercised in MusicBee.
- [The player integration draft](https://github.com/tverderesi/musicbee-bridge/pull/10) combines the TypeScript workspace, player, REST/OpenAPI, MCP and Last.fm work. [Workspace and fixture CI](https://github.com/tverderesi/musicbee-bridge/actions/runs/47971080238) passed. The [native matrix](https://github.com/tverderesi/musicbee-bridge/actions/runs/47971080232) is tracked separately. The Android preview APK build passed at this checkpoint; a build does not establish installation, durable file access, playback or a release. macOS and iOS device behavior is unverified.
- No real library writes, Last.fm scrobbles or public native releases have been verified.

## What to build next

Finish the swipe deck as **20-track rounds** before adding any other selection mechanics. A round should feel small enough to finish, show reviewed and remaining tracks, and let the listener resume or undo a decision. Kept tracks collect in the local **To Sync** playlist. Prove the loop with synthetic catalogs; no playlist writes or transfer are needed for this milestone.

After rounds work, add optional audition previews and then storage swaps. A preview should never count as a Last.fm listen. For a swap, show the tracks removed or added and the new storage total before applying it to the local shortlist. Neither is available in the first round-based version.

## Delivery order

| Milestone | What ships | Acceptance gate |
| --- | --- | --- |
| 1. Native bridge pilot | Windows DLL, authenticated loopback REST reads for tracks, genres, metadata and playlists; contract and logs that never reveal tokens or filesystem paths. | Build against the official SDK; load inside a separate portable MusicBee profile on Windows. A disposable audio library exercises reads, missing/denied requests and explicit write opt-in. |
| 2. Safe MusicBee edits | Preview metadata and genre edits with compare-and-set checks, journal receipts and rollback; preview and commit edits to static playlists, and match imports without guessing. | A stale preview or changed library produces zero writes. Retrying the same commit does not repeat it. Rollback preserves intervening edits. Confirm playlist changes in the disposable MusicBee UI before calling them supported. |
| 3. Standalone macOS player | Local picker, queue, play/pause, seek, volume, retained file grants and original FLAC playback on Apple silicon. No bridge required. | Verify playback, seeking and grant restoration on a real Mac with disposable FLACs; verify gapless playback and media keys separately before advertising either. |
| 4. Track swipe deck and **To Sync** | Review twenty individual songs per round: one card at a time, right to keep, left to skip; equivalent accessible buttons and Undo. Show the total against a configurable ~170 GB target using file bytes. Kept tracks make a local **To Sync** playlist; no full-album requirement, transcoding or copying at this stage. | Synthetic catalogs cover duplicate IDs, missing sizes, exact boundary, undo, restart and stale decisions. Show unknown sizes separately rather than pretending they are zero. Validate touch and keyboard/focus behavior. Persist local decisions without modifying source tags or playlists. |
| 5. Android, then iOS | Phone player, local picker and retained grants; Android preview APK first, then signed iOS device testing. Review **To Sync** without needing Windows or a network connection. | Test real-device FLAC playback, long-queue performance and app restart. Label an unsigned Mac app, test-signed Android APK or iOS simulator archive as such. Do not present a simulator build as an installable iPhone release. |
| 6. Optional integration | Preview a **To Sync** playlist creation or update in MusicBee; show the target name, changes and scope, and require explicit approval for the exact operation. Add authenticated opt-in connection and bounded transfer preview separately. | Local shortlist changes cannot modify MusicBee or move files. Existing playlists are never overwritten by name alone. Verify duplicate handling, target free space, resume and checksum behavior with disposable files before permitting any copy. Never expose a listener beyond loopback by default. |
| 7. Optional MCP and Last.fm | MCP reports storage totals and unreviewed tracks through read-only selection tools first. Last.fm is opt-in and offline-safe, using secure credentials and a reviewable queue. | Fixture protocol tests plus a disposable account prove account separation and no duplicates on known retry. No MCP transfer or playlist writes by default; any later write requires a separate scoped approval. No track metadata leaves the device before Last.fm opt-in. |

## Release and decisions

- Use ordinary CI and review; pin build inputs, verify package checksums, document the supported OS and host version, and label artifacts by the real checks passed.
- Do not read or modify MusicBee's proprietary database directly, bundle an unlicensed SDK, expose an unauthenticated LAN listener, or add an automatic delete, mirror, or transcode step.
- Ask before new permissions, a real library test, any writes or transfer to the user's MusicBee library or phone, a public release with unverified platform claims, or a paid integration. Everything else can advance with synthetic fixtures and available hosted checks.

## Standalone player: local-library parity

Use familiar local-player workflows without copying another app’s artwork or
branding. Keep local listening available without an account or network, and
keep optional services separate.

| Slice | Work | Acceptance |
| --- | --- | --- |
| Tags, lyrics and Settings | Embedded tags and local synced LRC, a visible Favorites and Settings tab, sleep timer, playback speed, and language and permission controls. | A disposable folder proves tagged grouping, lyric follow/seek, correct sleep behavior and real playback rate; no lyric or file data leaves the device. |
| Music browsing | Artwork for visible library rows and collections; A–Z jumps, sorting by name and release when tags exist, album and artist details, and compact full transport. | Scroll and jump on a large synthetic library, with no eager decoding of all covers or artwork fetched from a network. |
| Playlists and queue | Add next / add to queue, reorder, remove and deduplicate by stable track identity when requested; manage local playlists, recently played, most played and recently added. | Play counts and recency reflect actual local events, not guessed history. Queue edits preserve the current track and persist where supported. |
| Playback preferences | Theme and tab configuration, lock-screen and external playback policy, crossfade, skip silence, and gapless transitions where feasible. | Only show controls when supported. Verify native behavior with headphones, interruption, short tracks, repeat/shuffle, and device suspend. External controls cannot start playback when disabled. |

Real album art should come from the library’s embedded artwork or a file the
user grants, never from example screenshots. Keep all broader catalog reads
scoped to the imported library and avoid expanding device permissions unless
the listener explicitly chooses that import mode.
