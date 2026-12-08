using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Web.Script.Serialization;
using MusicBeeBridge;

internal static class Program
{
    private static readonly string track = new string('a', 64);
    private static readonly string track2 = new string('b', 64);
    private static readonly string playlist = new string('c', 64);
    private static int failures;

    private static int Main()
    {
        Run("write opt-in and preview are separate", (fake, file) => {
            var service = new BridgeService(fake, file, false);
            var plan = Plan(service, "Rock", "Soul");
            Reject(403, () => Commit(service, plan));
            Equal("Rock", fake.ReadTag(track, "genre"));
        });
        Run("preview and commit compare expected; failed attempts cannot be reused", (fake, file) => {
            var service = new BridgeService(fake, file, true);
            Reject(409, () => Plan(service, "not the current value", "Soul"));
            var plan = Plan(service, "Rock", "Soul");
            fake.tags[track + ":genre"] = "Jazz";
            Reject(409, () => Commit(service, plan));
            Reject(404, () => Commit(service, plan));
            Equal("Jazz", fake.ReadTag(track, "genre"));
        });
        Run("plans expire and cannot be committed at a different endpoint", (fake, file) => {
            var now = DateTimeOffset.Parse("2025-01-01T00:00:00Z");
            var service = new BridgeService(fake, file, true, () => now);
            var plan = Plan(service, "Rock", "Soul");
            Reject(404, () => service.Commit(new CommitRequest { planId = plan }, true));
            now = now.AddMinutes(10);
            Reject(404, () => Commit(service, plan));
            Equal("Rock", fake.ReadTag(track, "genre"));
        });
        Run("durable journal spans service restart and rollback reverses exactly once", (fake, file) => {
            var service = new BridgeService(fake, file, true);
            var id = Field(Commit(service, Plan(service, "Rock", "Soul")), "transactionId");
            Equal("Soul", fake.ReadTag(track, "genre"));
            var restarted = new BridgeService(fake, file, true);
            var undo = Field(restarted.Rollback(id), "transactionId");
            Equal("Rock", fake.ReadTag(track, "genre"));
            Equal(id, file.Find(undo).undoOf);
            Reject(409, () => restarted.Rollback(id));
        });
        Run("rollback does not overwrite a later independent edit", (fake, file) => {
            var service = new BridgeService(fake, file, true);
            var id = Field(Commit(service, Plan(service, "Rock", "Soul")), "transactionId");
            fake.tags[track + ":genre"] = "Jazz";
            Reject(409, () => service.Rollback(id));
            Equal("Jazz", fake.ReadTag(track, "genre"));
        });
        Run("partially applied batch keeps a recovery record across restart", (fake, file) => {
            var service = new BridgeService(fake, file, true);
            var plan = Field(service.PreviewMetadata(new MetadataRequest { edits = new[] {
                Edit(track, "Rock", "Soul"), Edit(track2, "Funk", "Jazz")
            }}), "planId");
            fake.failOn = track2;
            Reject(503, () => Commit(service, plan));
            Equal("Soul", fake.ReadTag(track, "genre"));
            Equal("Funk", fake.ReadTag(track2, "genre"));
            if (!file.HasPending) throw new Exception("Lost pre-image after a partial write.");
            var restarted = new BridgeService(fake, file, true);
            Reject(503, () => Commit(restarted, Plan(restarted, "Soul", "New")));
            Equal("Soul", fake.ReadTag(track, "genre"));
        });
        Run("playlist order and duplicate entries survive forward and inverse operations", (fake, file) => {
            var service = new BridgeService(fake, file, true);
            var expected = new[] { track, track2, track };
            var target = new[] { track2, track };
            var plan = Field(service.PreviewPlaylist(new PlaylistRequest {
                playlistId = playlist, expectedTrackIds = expected, trackIds = target
            }), "planId");
            var id = Field(service.Commit(new CommitRequest { planId = plan }, true), "transactionId");
            if (!fake.members.SequenceEqual(target)) throw new Exception("Incorrect playlist replacement.");
            service.Rollback(id);
            if (!fake.members.SequenceEqual(expected)) throw new Exception("Incorrect playlist rollback.");
        });
        Run("playlist compare detects ordering conflicts", (fake, file) => {
            var service = new BridgeService(fake, file, true);
            var plan = Field(service.PreviewPlaylist(new PlaylistRequest {
                playlistId = playlist, expectedTrackIds = fake.members, trackIds = new[] { track2 }
            }), "planId");
            fake.members = new[] { track2, track };
            Reject(409, () => service.Commit(new CommitRequest { planId = plan }, true));
            if (!fake.members.SequenceEqual(new[] { track2, track })) throw new Exception("Overwrote a user change.");
        });
        Run("genre counts include every distinct attached genre once per track", (fake, file) => {
            fake.tags[track + ":genre"] = "Rock; Soul\0Rock";
            fake.tags[track2 + ":genre"] = "Soul; Funk";
            var service = new BridgeService(fake, file, false);
            var result = service.Genres();
            var items = (Array)result.GetType().GetProperty("items").GetValue(result);
            var counts = items.Cast<object>().ToDictionary(row => Field(row, "name"),
                row => (int)row.GetType().GetProperty("trackCount").GetValue(row));
            if (counts.Count != 3 || counts["Funk"] != 1 || counts["Rock"] != 1 || counts["Soul"] != 2)
                throw new Exception("Incorrect multi-genre counts.");
        });
        Run("JSON scalars cannot be coerced into metadata strings", (fake, file) => {
            var json = new JavaScriptSerializer();
            Reject(400, () => RequestBody.Metadata(json.DeserializeObject(
                "{\"edits\":[{\"trackId\":\"id\",\"field\":\"genre\",\"expected\":123,\"value\":\"Jazz\"}]}")));
            Reject(400, () => RequestBody.Playlist(json.DeserializeObject(
                "{\"playlistId\":\"id\",\"expectedTrackIds\":[false],\"trackIds\":[]}")));
            Reject(400, () => RequestBody.Commit(json.DeserializeObject(
                "{\"planId\":\"id\",\"confirmed\":true}")));
            var edits = RequestBody.Metadata(json.DeserializeObject(
                "{\"edits\":[{\"trackId\":\"id\",\"field\":\"genre\",\"expected\":\"\",\"value\":\"Jazz\"}]}")));
            Equal("", edits.edits[0].expected);
            Equal("Jazz", edits.edits[0].value);
        });
        Run("import matches only unique normalized entries, preserving input order", (fake, file) => {
            var service = new BridgeService(fake, file, false);
            var result = service.MatchPlaylist(new PlaylistMatchRequest { items = new[] {
                new PlaylistMatchItem { title = "  Cafe\u0301  ", artist = "band", album = "SECOND" },
                new PlaylistMatchItem { title = "Café", artist = "Band" },
                new PlaylistMatchItem { title = "Nonexistent", artist = "Band" }
            }});
            var rows = ((Array)result.GetType().GetProperty("items").GetValue(result)).Cast<object>().ToArray();
            Equal("matched", Field(rows[0], "status"));
            var ids = (string[])rows[0].GetType().GetProperty("trackIds").GetValue(rows[0]);
            Equal(track2, ids.Single());
            Equal("ambiguous", Field(rows[1], "status"));
            Equal("missing", Field(rows[2], "status"));
        });
        return failures == 0 ? 0 : 1;
    }

    private static void Run(string title, Action<FakeLibrary, LocalJournal> check)
    {
        var folder = Path.Combine(Path.GetTempPath(), "mb-bridge-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        try { check(new FakeLibrary(), new LocalJournal(folder)); Console.WriteLine("PASS " + title); }
        catch (Exception ex) { ++failures; Console.Error.WriteLine("FAIL " + title + ": " + ex); }
        finally { Directory.Delete(folder, true); }
    }

    private static Edit Edit(string id, string expected, string value) =>
        new Edit { trackId = id, field = "genre", expected = expected, value = value };
    private static string Plan(BridgeService service, string expected, string value) =>
        Field(service.PreviewMetadata(new MetadataRequest { edits = new[] { Edit(track, expected, value) } }), "planId");
    private static object Commit(BridgeService service, string plan) =>
        service.Commit(new CommitRequest { planId = plan }, false);
    private static string Field(object response, string field) =>
        (string)response.GetType().GetProperty(field, BindingFlags.Instance | BindingFlags.Public).GetValue(response);

    private static void Equal(string expected, string actual)
    {
        if (!string.Equals(expected, actual, StringComparison.Ordinal)) throw new Exception("Expected " + expected + "; got " + actual);
    }
    private static void Reject(int status, Action act)
    {
        try { act(); } catch (BridgeError error) when (error.Status == status) { return; }
        throw new Exception("Expected status " + status);
    }

    private sealed class FakeLibrary : ILibrary
    {
        public Dictionary<string, string> tags = new Dictionary<string, string> {
            [track + ":genre"] = "Rock", [track2 + ":genre"] = "Funk"
        };
        public string failOn;
        public string[] members = new[] { track, track2, track };
        public int TrackCount() => 2;
        public Track[] Tracks(int offset, int limit) => new[] {
            new Track { id = track, title = "Café", artist = "Band", album = "First", genre = "Rock" },
            new Track { id = track2, title = "Café", artist = "Band", album = "Second", genre = "Funk" }
        }.Skip(offset).Take(limit).ToArray();
        public IEnumerable<string> Genres() => tags.Values;
        public Playlist[] Playlists() => new[] { Playlist(playlist) };
        public Playlist Playlist(string id) => new Playlist { id = id, name = "Test playlist", trackIds = members };
        public string ReadTag(string id, string field) => tags[id + ":" + field];
        public void RequireTrackWritable(string id, string field) { if (id != track && id != track2) throw BridgeError.NotFound(); }
        public void WriteTags(string id, Edit[] edits)
        {
            if (id == failOn) throw BridgeError.Unavailable();
            foreach (var edit in edits) tags[id + ":" + edit.field] = edit.value;
        }
        public void ReplacePlaylist(string id, string[] trackIds) { members = trackIds; }
        public void RequirePlaylistWritable(string id, string[] trackIds)
        {
            if (id != playlist) throw BridgeError.NotFound();
            foreach (var trackId in trackIds) RequireTrackWritable(trackId, "");
        }
    }
}
