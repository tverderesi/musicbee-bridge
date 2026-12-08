# Last.fm host boundary

The existing workspace Last.fm package owns the queue and common scrobbling rules. The React Native player passes only observed listening and confirmed tags, never guessed filenames. The optional [Android Last.fm preview](ANDROID.md) adds a native host. A build with no native host registration does not present a connection button, track listens or contact Last.fm.

```mermaid
stateDiagram-v2
  [*] --> Offline
  Offline --> WaitingForConsent: Connect opens Last.fm
  WaitingForConsent --> Connected: User approves and app validates session
  WaitingForConsent --> Offline: Cancel
  Connected --> Offline: Disconnect and purge
```

- Bring-your-own Last.fm API credentials must be provisioned locally in an explicitly network-enabled distribution, or via a separately reviewed broker. Never source API secrets from repository files, runtime JavaScript, chat, Gradle properties in the bundle, or a public CI artifact.
- The version 1 native host manages browser auth, app credentials, account-scoped session storage, HTTPS and submission, and declares an opaque UUID account scope. It never gives JavaScript a token, API key, signature, session key, or arbitrary URL/HTTP method to request. The transport must disable HTTP redirects and follow credential lifecycle, timeout and account isolation requirements in [the Last.fm package](../../../../../packages/lastfm/README.md).
- Listener counts only sampled continuous forward progress, bounded by elapsed time. Pause, seek, replacement, and a missed polling interval contribute nothing. It records at most one eligible play per load, and caps the threshold at four minutes for tracks over 30 seconds. The host must receive a discontinuity signal on every explicit seek or replacement. Native background-only time without samples is deliberately not inferred.
- On turning off scrobbling, the client immediately ends observation, aborts in-flight work, and drops queued metadata. Native disconnect must invalidate the session durably, before reporting success. A request already processed by the provider cannot be revoked.
- Never save local file IDs, artwork or paths in the scrobble queue. Store request state atomically in private per-account storage; use OS-protected native key storage for credentials. Do not implicitly send Now Playing to Last.fm.
- Fixture tests prove authorization gating and sample-to-scrobble behavior. They do not establish live Last.fm login, network behavior, durable storage or background scrobbling on real devices.
