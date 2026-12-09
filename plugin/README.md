# Native MusicBee Bridge plugin

The Windows plug-in calls the official MusicBee API; it never opens or modifies the proprietary library database. Local tag commits can change **your audio files**, and playlist commits can change the selected list. First use a disposable MusicBee library and **copies** of audio files.

## Build and test

Use Windows, .NET SDK 8+, and the .NET Framework 4.8 Developer Pack. From the repository root:

```powershell
# This test is independent of the MusicBee SDK.
dotnet build plugin/tests/MusicBeeBridge.Tests.csproj -c Release
& plugin/tests/bin/Release/net48/MusicBeeBridge.Tests.exe

# Download MusicBeeInterface.cs from the official developer page in your browser first.
pwsh -File plugin/Get-MusicBeeSdk.ps1 -SdkPath 'C:\Downloads\MusicBeeInterface.cs'
dotnet build plugin/MusicBee.Bridge.csproj -c Release
```

The official SDK is verified against the pinned SHA-256 before compilation. The separate Windows SDK workflow uses the same pin, fetches directly from MusicBee, and checks the actual DLL entry points. If the official download is unavailable, the workflow fails rather than compiling against a fallback. It does not upload the SDK or DLL. The SDK is not checked into this repository; the official [SDK download](https://www.getmusicbee.com/download/plugins/MusicBeeInterface.cs) and [developer API thread](https://getmusicbee.com/forum/index.php?topic=1972.0) are authoritative. The smoke suite uses an in-memory library stub and a disposable on-disk journal; it tests behavior, not MusicBee loader/SDK semantics. Even a passing official-SDK build does not replace the native host checklist below.

Copy only `plugin/bin/Release/net48/MB_Bridge.dll` to the MusicBee Plugins directory and restart MusicBee. Do not distribute the SDK source with downloads.

## Loopback operation

- The server binds to `http://127.0.0.1:18888/` only. Set `MUSICBEE_BRIDGE_PORT` to override the port.
- Configure a randomly generated bearer secret, at least 32 base64url characters, in the MusicBee process environment as `MUSICBEE_BRIDGE_TOKEN`. Do not put it in source control, query strings, command-line history, or logs. Launch MusicBee from the configured environment; an already-running process does not inherit it. All endpoints require the header `Authorization: Bearer <token>`.
- If Windows reports an access error, from an elevated terminal reserve **that exact loopback URL** for your Windows account using `netsh http add urlacl url=http://127.0.0.1:18888/ user="<COMPUTER-OR-DOMAIN>\<USERNAME>"`. Keep MusicBee itself unelevated. Do not use wildcard prefixes or Everyone ACLs; do not open the firewall. Use `netsh http show urlacl` to check whether an existing reservation belongs to you before changing it.
- `MUSICBEE_BRIDGE_ENABLE_WRITES=1` allows commits and rollback. It is off by default. A preview neither applies edits nor grants write permission.
- Metadata can edit title, artist, album, and genre. Genre counts use the full genre list; the track payload exposes MusicBee’s primary genre. Multi-value artist and genre edits are refused until their preservation is verified against real MusicBee copies. Compare checks are exact; there is no blind replace. Previewing an edit requires its existing value, and its plan expires in ten minutes, is single-use, and is not shared between metadata and playlist endpoints. The API uses opaque IDs, not caller-chosen paths. IDs can change when a file or playlist is moved.
- Playlist edits replace or reorder known library members in an existing supported static list (M3U/M3U extended/MBP). Smart, radio, unknown-entry, and other playlist formats are read-only. No deletion or creation endpoint is exposed in this slice.

## Invariants and recovery

A mutation is `previewed → checked → journaled → applied → read-back confirmed → committed`. Expiry, wrong endpoint, missing write opt-in, and compare conflicts cannot start a write. A confirmed rollback is a new, separately journaled mutation; it checks that all current values still match the recorded post-image. It never assumes that a later independently edited value belongs to the original operation.

MusicBee does not provide a multi-file transaction primitive. SDK calls are serialized inside this plug-in and every track or playlist is compared again immediately before update, but this is not a lock against other editors. During a batch, keep MusicBee and external tag editors idle. If a host call fails, a process stops mid-operation, or the read-back differs, the bridge deliberately leaves the durable pre-image in `MusicBeeBridge/journal/pending.json` under the plug-in storage location and refuses further writes. No automatic file-level recovery is attempted. Back up the impacted files and journal; inspect the recorded expected and intended values, reconcile against disposable copies first, and only archive the pending record after the actual library is in the intended state and MusicBee is stopped. Restart in read-only mode to verify. Journal files may contain private metadata; keep them local.

## Native host acceptance checklist

1. Start from a fresh disposable Windows MusicBee library with tagged audio copies and one static playlist. Install the DLL and verify authenticated health, paginated tracks, genre counts, and playlist order. Confirm a malformed or absent token returns 401.
2. In default read-only mode, preview a genre edit, confirm commit returns 403, and verify both MusicBee and the actual audio file are unchanged.
3. Opt in explicitly, edit genres/metadata in the fixture library, and restart MusicBee to verify persistence. Verify before/after metadata in the audio copy with a read-only tag inspection tool. Use the transaction ID to roll it back and compare again.
4. Preview a write, then change that tag manually before commit. Verify a conflict leaves the manual tag unchanged.
5. Verify same behavior for playlist ordering, duplicate members, and rollback. Never try a forced failure test on valuable audio.
6. Disable the plug-in and confirm the listener closes. The Windows build and automated fixture tests are separate from this manual acceptance.
