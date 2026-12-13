# To Sync: phone shortlist

Open **Phone shortlist** and select local FLACs. Only files already selected in
the system picker, with a known positive exact byte size, enter the deck.
Metadata is read from the existing read-only file grants; no paths cross into
JavaScript. The existing local library allows up to 2,000 grants. For a larger
desktop library, reads will come from a paginated MusicBee source after that
integration is available. The synthetic demo is optional and never persists.

Each round contains up to 20 tracks. Swipe right to keep one track, left to skip,
or tap the equivalent buttons. Undo reverses the most recent choice. **To Sync**
is a local preview playlist and persists app-privately for tracks with valid
local grants. It does not upload, create a MusicBee playlist, copy, convert, or
delete files. The storage target defaults to 170 decimal GB. Change it in **Settings → On
this device → Phone storage target**, then open the shortlist. The target is
saved with this device's app-private preferences; it does not measure actual
free space. Lowering it never removes earlier picks, but once above the
target the deck prevents adding more. Unknown sizes never count as zero.

## State and invariants

- Initial: load the granted catalog and saved choices; a failed load never
  replaces saved choices with an empty record.
- Reviewing: keep or skip only the card tied to that event, then advance once;
  a replay or late swipe for a previous card does not advance the current card.
- Round complete: stop at 20 decisions, with the option to continue or review
  To Sync. Undo moves back at most one card without clearing previous decisions.
- Over budget: keep is rejected with an explanation, and a skip or undo remains
  possible. Restored selections reflect currently available bytes; if provider
  sizes changed, no new keep can increase an already over-target playlist.
- Expired file permission: the track is absent from the reviewable list and does
  not count towards the total. No attempt is made to renew it without the picker.
- The local playlist is not a copy job. MusicBee playlist materialization needs
  a separate authorized, non-overwriting preview. MCP can expose a read-only
  summary after a catalog/selection snapshot can safely cross the bridge.

The byte cap, stale events, round boundary, playlist accounting and undo are
covered in colocated tests. Native pickers, file grants, swipe interactions and
local preference restore still require platform testing on synthetic files.
