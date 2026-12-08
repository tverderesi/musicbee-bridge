using System;
using System.Collections.Generic;
using System.Linq;

namespace MusicBeeBridge
{
    internal sealed class BridgeService
    {
        public const int MaxPageSize = 200;
        private static readonly HashSet<string> allowedFields = new HashSet<string>(StringComparer.Ordinal) {
            "title", "artist", "album", "genre"
        };
        private readonly ILibrary library;
        private readonly LocalJournal journal;
        private readonly bool configureWrites;
        private readonly Func<DateTimeOffset> utcNow;
        private readonly Dictionary<string, Plan> plans = new Dictionary<string, Plan>(StringComparer.Ordinal);

        internal BridgeService(ILibrary library, LocalJournal journal, bool configureWrites, Func<DateTimeOffset> utcNow = null)
        {
            this.library = library; this.journal = journal; this.configureWrites = configureWrites;
            this.utcNow = utcNow ?? (() => DateTimeOffset.UtcNow);
        }

        public object Health() => new { apiVersion = 1, writeEnabled = configureWrites && !journal.HasPending };
        public object Tracks(int offset, int limit) => new { items = library.Tracks(offset, limit), total = library.TrackCount() };
        public object Genres() => new { items = library.Genres().Where(v => !string.IsNullOrWhiteSpace(v))
            .SelectMany(v => SplitGenres(v).Distinct(StringComparer.Ordinal))
            .GroupBy(g => g, StringComparer.Ordinal).OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new { name = g.Key, trackCount = g.Count() }).ToArray() };
        internal static IEnumerable<string> SplitGenres(string value) =>
            value.Split(new[] { '\0', ';' }).Select(g => g.Trim()).Where(g => g.Length != 0);
        public object Playlists() => new { items = library.Playlists().Select(p => new { p.id, p.name }).ToArray() };
        public object MatchPlaylist(PlaylistMatchRequest request) => PlaylistMatcher.Match(library, request);
        public Playlist Playlist(string id) => library.Playlist(id);

        public object PreviewMetadata(MetadataRequest request)
        {
            if (request?.edits == null || request.edits.Length < 1 || request.edits.Length > 100)
                throw BridgeError.Invalid("Provide between 1 and 100 edits.");
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var edit in request.edits)
            {
                if (edit == null || !BridgeIds.TrackOrPlaylist(edit.trackId) ||
                    !allowedFields.Contains(edit.field ?? "") || !ValidText(edit.expected) || !ValidText(edit.value) ||
                    ((edit.field == "genre" || edit.field == "artist") && edit.value.Contains(";")) ||
                    !seen.Add(edit.trackId + ":" + edit.field))
                    throw BridgeError.Invalid("Metadata edit is invalid or duplicated.");
            }
            var changes = new ChangeSet { edits = request.edits };
            return new { planId = Preview(changes), edits = request.edits };
        }

        public object PreviewPlaylist(PlaylistRequest request)
        {
            if (request == null || !BridgeIds.TrackOrPlaylist(request.playlistId) ||
                !ValidTrackIds(request.expectedTrackIds) || !ValidTrackIds(request.trackIds))
                throw BridgeError.Invalid("Playlist replacement must use at most 5,000 track IDs per list.");
            var changes = new ChangeSet { playlist = request };
            return new { planId = Preview(changes), request.playlistId, request.expectedTrackIds, request.trackIds };
        }

        private string Preview(ChangeSet changes)
        {
            Compare(changes);
            var now = utcNow();
            foreach (var key in plans.Where(kv => kv.Value.Expires <= now).Select(kv => kv.Key).ToArray()) plans.Remove(key);
            if (plans.Count >= 128) throw new BridgeError(429, "too_many_plans", "Wait for an existing preview to expire.");
            var id = Guid.NewGuid().ToString("N");
            plans.Add(id, new Plan { Changes = changes, Expires = now.AddMinutes(10) });
            return id;
        }

        public object Commit(CommitRequest request, bool forPlaylist)
        {
            RequireWrites();
            if (!BridgeIds.Operation(request?.planId)) throw BridgeError.Invalid("A plan ID is required.");
            if (!plans.TryGetValue(request.planId, out var plan) || (plan.Changes.playlist != null) != forPlaylist)
                throw BridgeError.NotFound();
            plans.Remove(request.planId);
            if (plan.Expires <= utcNow()) throw BridgeError.NotFound();
            return Apply(plan.Changes, null);
        }

        public object Rollback(string transactionId)
        {
            RequireWrites();
            var entry = journal.Find(transactionId);
            if (journal.WasRolledBack(transactionId)) throw BridgeError.Conflict();
            return Apply(entry.changes.Reverse(), transactionId);
        }

        private void RequireWrites()
        {
            if (!configureWrites) throw new BridgeError(403, "writes_disabled", "Writes are disabled by the MusicBee host.");
            if (journal.HasPending) throw BridgeError.Unavailable();
        }

        private void Compare(ChangeSet changes)
        {
            if (changes.edits != null)
            {
                foreach (var edit in changes.edits)
                {
                    library.RequireTrackWritable(edit.trackId, edit.field);
                    if (!string.Equals(library.ReadTag(edit.trackId, edit.field), edit.expected, StringComparison.Ordinal))
                        throw BridgeError.Conflict();
                }
            }
            else
            {
                var playlist = changes.playlist;
                var current = library.Playlist(playlist.playlistId);
                if (!current.trackIds.SequenceEqual(playlist.expectedTrackIds, StringComparer.Ordinal)) throw BridgeError.Conflict();
                // Fail closed if restoring the prior order would require an unrecognized track.
                library.RequirePlaylistWritable(playlist.playlistId, playlist.expectedTrackIds);
                library.RequirePlaylistWritable(playlist.playlistId, playlist.trackIds);
            }
        }

        private object Apply(ChangeSet changes, string undoOf)
        {
            Compare(changes);
            var entry = new JournalRecord {
                id = Guid.NewGuid().ToString("N"), undoOf = undoOf, startedAt = utcNow().ToString("o"), changes = changes
            };
            journal.Prepare(entry);
            // MusicBee commits individual files, not cross-file transactions. If any commit/read-back fails,
            // keep the pending record and refuse all subsequent writes until the operator reconciles the files.
            try
            {
                if (changes.edits != null)
                {
                    foreach (var group in changes.edits.GroupBy(edit => edit.trackId, StringComparer.Ordinal))
                    {
                        var edits = group.ToArray();
                        Compare(new ChangeSet { edits = edits });
                        var changed = edits.Where(edit => edit.expected != edit.value).ToArray();
                        if (changed.Length != 0) library.WriteTags(group.Key, changed);
                    }
                }
                else
                {
                    var list = changes.playlist;
                    Compare(changes);
                    if (!list.expectedTrackIds.SequenceEqual(list.trackIds, StringComparer.Ordinal))
                        library.ReplacePlaylist(list.playlistId, list.trackIds);
                }
                Compare(changes.Reverse());
                journal.Finish(entry);
            }
            catch (Exception)
            {
                throw BridgeError.Unavailable();
            }
            return new { transactionId = entry.id };
        }

        private static bool ValidTrackIds(string[] ids) =>
            ids != null && ids.Length <= 5000 && ids.All(BridgeIds.TrackOrPlaylist);
        private static bool ValidText(string value) =>
            value != null && value.Length <= 2048 && value.IndexOfAny(new[] { '\0', '\r', '\n' }) == -1;

        private sealed class Plan
        {
            public ChangeSet Changes;
            public DateTimeOffset Expires;
        }
    }
}
