# Last.fm scrobbling

Optional, platform-neutral TypeScript connector. Local playback works without Last.fm, a network connection, a session, or a queue. This package does not enable the feature in the player on its own.

## Integration

1. Start with scrobbling **off**. Explain that turning it on sends track artist, title, playback start time, duration and selected optional embedded tags to Last.fm. Never send local paths or derive artist/title from filenames.
2. Configure a Last.fm API key and inject a signer. Use `createLastFmSigner(getSharedSecret, md5Utf8)` with a native UTF-8 MD5 adapter and secure secret provisioning, or inject a reviewed signing transport. MD5 here is a Last.fm wire-format requirement, not a password hash. Don't commit or embed credentials in a distribution bundle, persist them with queued metadata, or log tokens, session keys, signed URLs, or bodies.
3. On the user's **Connect Last.fm** action, call `api.startAuthorization()`; open the returned `url` in the system browser. Keep the pending token in memory and call `api.finishAuthorization(token)` after the user returns. An `authorization-required` result means the browser approval is not yet complete. Store the resulting session in Keychain/Keystore; this flow does not ask for a Last.fm password.
4. Use one scrobbler instance and one atomic queue writer per account. Give `enable(scope)` a stable opaque local scope associated with the approved account (not the session key); the session loader for `api.sendScrobble(getSession)` must return only that account's session. Enable only after both authentication and explicit consent. To sign out or switch accounts, call and await `disable()` before deleting the old session or enabling another account. If deleting local state fails, leave consent off and retry the purge.
5. Emit `started` with a fresh opaque play ID and epoch milliseconds, `progress` with cumulative real milliseconds of audio played (pauses, seeks, buffering and wall-clock gaps must not add to it), and `ended` on transition. Send final progress before ending. Use the same play ID for duplicate callbacks or for a resumed native session.
6. Persist with `createStringQueueStore(storage)` over atomic host storage, or implement `QueueStore` directly. On reconnect, foreground or eligible playback, flush only when online; handle outcomes separately from playback. Disconnect clears pending data and aborts current work where the host supports it, but it cannot revoke a request already received by Last.fm.

```ts
const api = createLastFmApi({ apiKey, sign });
const queue = createStringQueueStore(atomicStorage);
const connector = createLastFmScrobbler({ queue, send: api.sendScrobble(loadSecureAccountSession) });

// Only after explicit opt-in and browser consent:
connector.enable(opaqueAccountScope);
await connector.consume({ type: "started", playId, track, startedAtMs });
await connector.consume({ type: "progress", playId, listenedMs });
// Flush from the online scheduler, not as a dependency of playback.
await connector.flush();
```

Localize connection, consent, reconnect, and pending/error labels in the app's en, pt-BR, and es catalogs. Do not enable optional Now Playing implicitly; this package only submits eligible scrobbles.

## States and invariants

- Playback counts tracks longer than 30 seconds only, once actual listening reaches half their duration or four minutes, whichever comes first. A seek never independently qualifies a track. Each play ID can produce at most one queued record and repeats need a new ID.
- Queue: `pending → sending → accepted / ignored / uncertain`. A provider-declared transient rejection returns to pending with a persisted retry time. Re-authentication or configuration failures leave data pending rather than sending with different credentials. Queue remains bounded and expires records older than 14 days under this client policy.
- The sending marker is durable **before** HTTP. A crash or unclear remote outcome produces an uncertain tombstone, not a blind retry: Last.fm has no documented idempotency key for this call. A deliberately conservative network failure can therefore lose a play rather than ever automatically submit it twice. Completed outcomes retain only a bounded opaque-ID tombstone, not track data.
- Switching or disconnecting never causes queued metadata to be submitted under another account. No credentials are stored in the queue; use one atomic host writer. The supplied string adapter rejects corrupt snapshots rather than replacing them silently. If using a native fetch implementation, verify it honors HTTPS, abort, and the no-redirect policy before enabling credential-bearing calls.
- This is tested with synthetic player events, fake credentials, and HTTP response fixtures. Native player, durable host storage, real credential exchange, and live Last.fm are not yet verified.

## Development

Node 24. From the workspace root: `pnpm install --frozen-lockfile` and `pnpm --filter @musicbee-bridge/lastfm check`. The package uses the root workspace lockfile. The check runs strict TypeScript and the Node test suite; tests never call Last.fm.

Protocol references: [scrobbling guide](https://www.last.fm/api/scrobbling), [track.scrobble](https://www.last.fm/api/show/track.scrobble), [authentication specification](https://www.last.fm/api/authspec), [desktop authorization](https://www.last.fm/api/desktopauth).
