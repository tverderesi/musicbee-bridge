# Last.fm preview for Android

The default APK is offline. The separately named Last.fm preview stays disconnected by default; it has a different application ID and cannot inherit saved files or credentials from the offline APK. Build it from the normal Android toolchain with:

```sh
cd apps/player/android
./gradlew :app:testScrobblingPreviewUnitTest :app:assembleScrobblingPreview --no-daemon
```

Open Last.fm settings and enter the API key and shared secret from your own [Last.fm API app](https://www.last.fm/api/account/create) into the native protected dialog, never into chat, source code, or CI. Approve the connection in the system browser, then tap **Finish Last.fm connection**. This does not request a Last.fm password. Credentials are encrypted using an Android Keystore key and never cross the React Native bridge. The browser authenticator opens an official Last.fm URL; all signed API calls use a fixed HTTPS API, no redirects, and bounded request/response time and size. Connect and listen on a disposable profile first.

Only eligible tagged listens are scrobbled; no filename or track URL is sent. Pending metadata is private, account-scoped app data. Disconnect clears consent, credentials and pending events on this device; it cannot undo a scrobble already sent. To also revoke this API app at Last.fm, visit [Last.fm's applications settings](https://www.last.fm/settings/applications). The no-network build does not enable this host. There is no direct macOS/iOS host in this milestone.

Native API fixtures cover the fixed endpoints, UTF-8 encoding, signature, method/field rejection and lack of paths in the scrobble payload. The player fixtures cover consent, listen-time accounting and queuing. A packaged build does not itself verify the Android picker/signed-in device/browser flow. Before a public release test these on a device with a disposable Last.fm account:

1. Offline app has no Internet permission and no live Last.fm control. Online app starts disconnected. Browser cancellation, approval without finishing, finish, wrong API credentials, restart, disconnect, and switching accounts cannot scrobble under a different account.
2. Known tagged FLAC/MP3 scrobbles once after enough foreground listening; a seek or paused/background polling gap contributes nothing; guessed titles, untagged files and shortlist auditions never submit. Android background listening without native rendered-duration accounting is deliberately not claimed.
3. Disconnect during a network request, verify durable opt-out across restart, and verify two distinct accounts never see each other's queue. Known offline retry should not repeatedly send an ambiguous outcome.

Android media-session metadata may also be consumed by the separately installed Pano Scrobbler. That is not direct integration: it requires notification-listener permission to the third-party app, explicit account setup and selecting this player in that app. Don't enable both paths simultaneously or duplicate scrobbles may result.
