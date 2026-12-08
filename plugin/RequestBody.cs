using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;

namespace MusicBeeBridge
{
    // JavaScriptSerializer's typed parser coerces scalar values to strings. Check the wire shape
    // first so an unexpected numeric or boolean value can never reach a media edit.
    internal static class RequestBody
    {
        public static MetadataRequest Metadata(object input)
        {
            var root = Record(input, "edits");
            var list = List(root["edits"], 100);
            return new MetadataRequest { edits = list.Select(item =>
            {
                var row = Record(item, "trackId", "field", "expected", "value");
                return new Edit {
                    trackId = Text(row["trackId"]), field = Text(row["field"]),
                    expected = Text(row["expected"]), value = Text(row["value"])
                };
            }).ToArray() };
        }

        public static PlaylistRequest Playlist(object input)
        {
            var root = Record(input, "playlistId", "expectedTrackIds", "trackIds");
            return new PlaylistRequest {
                playlistId = Text(root["playlistId"]),
                expectedTrackIds = List(root["expectedTrackIds"], 5000).Select(Text).ToArray(),
                trackIds = List(root["trackIds"], 5000).Select(Text).ToArray()
            };
        }

        public static PlaylistMatchRequest Match(object input)
        {
            var root = Record(input, "items");
            return new PlaylistMatchRequest { items = List(root["items"], 200).Select(item =>
            {
                var raw = item as IDictionary<string, object>;
                if (raw == null) throw BridgeError.Invalid("Import entries must be JSON objects.");
                var row = raw.ContainsKey("album")
                    ? Record(item, "title", "artist", "album")
                    : Record(item, "title", "artist");
                return new PlaylistMatchItem {
                    title = Text(row["title"]), artist = Text(row["artist"]),
                    album = row.TryGetValue("album", out var album) ? Text(album) : null
                };
            }).ToArray() };
        }

        public static CommitRequest Commit(object input)
        {
            var root = Record(input, "planId");
            return new CommitRequest { planId = Text(root["planId"]) };
        }

        private static IDictionary<string, object> Record(object input, params string[] fields)
        {
            var record = input as IDictionary<string, object>;
            if (record == null || record.Count != fields.Length || fields.Any(field => !record.ContainsKey(field)))
                throw BridgeError.Invalid("The JSON object does not match this operation.");
            return record;
        }

        private static IEnumerable<object> List(object input, int max)
        {
            var list = input as IList;
            if (list == null || list.Count > max) throw BridgeError.Invalid("The JSON array is invalid or too large.");
            return list.Cast<object>();
        }

        private static string Text(object input) => input as string ??
            throw BridgeError.Invalid("All metadata values, fields and IDs must be JSON strings.");
    }
}
