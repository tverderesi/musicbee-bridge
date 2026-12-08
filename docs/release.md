# Release verification

CI checks and build artifacts are not proof that a host can use the software.
Keep a separate record of the build commit, test results, host OS and app
versions for every downloadable package.

| Package | Build gate | Runtime gate |
| --- | --- | --- |
| MusicBee Windows bridge | Official SDK with pinned digest; DLL and fixture tests on Windows | Load in MusicBee on a disposable library; authenticated reads, preview, compare-and-set, journal and rollback; restart recovery |
| macOS player | Release app bundle for the stated architecture; asset tests | Pick a local fixture, play and seek FLAC, volume, and network-off playback; test gapless and media keys separately |
| Android player | APK from pinned build tools; tests and assembly | Import and play local fixtures; media lifecycle |
| iOS player | Xcode build and automated tests | Import and play fixtures on device; signing and distribution must be explicit |

Only required files belong in the asset directory. Produce one SHA-256 manifest
for the exact archives being distributed. Keep secrets, local source libraries,
unlicensed SDK source and temporary fixture files out of the archives. On early
prereleases, distinguish unsigned/not-notarized bundles and unverified runtime
checks instead of calling them production releases.

No PR or normal push can publish releases. The **Player** workflow can publish an
offline Android test prerelease when dispatched explicitly against `main` with
a new `android_release_tag` such as `v0.1.0-preview.1`. It builds and verifies the
APK first, then checks that the downloaded artifact from that same run contains
exactly the offline APK and its matching SHA-256 manifest. GitHub Releases
keeps those files outside the expiring CI artifact. An existing tag is not reused.

This is a debug-signed Android preview, not a production-signed update channel.
Android may refuse to install it over a build signed with another key; do not
uninstall a working build merely to test a preview, as local data may be lost.
This release path does not publish the optional Last.fm build, unsigned macOS,
the iOS simulator, or the Windows bridge DLL.

## Windows SDK build

The hosted workflow checks production bridge logic through an independent
fixture harness. A Windows build of the actual DLL requires an official SDK
file that matches the pinned digest, supplied locally to
`plugin/Get-MusicBeeSdk.ps1 -SdkPath <path>`. The SDK is not redistributed or
downloaded by CI. Build the DLL separately, then verify it in a disposable
MusicBee library before packaging the DLL only. The fixture job alone is not
license clearance, a DLL build, or a host smoke test.
