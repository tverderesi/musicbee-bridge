using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace MusicBeeBridge
{
    internal static class PlaylistMatcher
    {
        private const int MaxCandidates = 10;
        private const int MaxRows = 200;
        private const int PageSize = BridgeService.MaxPageSize;

        public static object Match(ILibrary library, PlaylistMatchRequest request)
        {
            if (request?.items == null || request.items.Length < 1 || request.items.Length > MaxRows)
                throw BridgeError.Invalid("Provide between 1 and 200 import entries.");

            var needles = request.items.Select(item => ToNeedle(item)).ToArray();
            var requests = needles.ToLookup(needle => needle.Key, StringComparer.OrdinalIgnoreCase);
            var total = library.TrackCount();
            for (int offset = 0; offset < total;)
            {
                var tracks = library.Tracks(offset, Math.Min(PageSize, total - offset));
                if (tracks == null || tracks.Length == 0) throw BridgeError.Unavailable();
                foreach (var track in tracks)
                {
                    var title = Key(track.title);
                    var artist = Key(track.artist);
                    if (title == null || artist == null) continue;
                    var album = Key(track.album);
                    foreach (var needle in requests[title + "\0" + artist])
                    {
                        if ((needle.Album == null || string.Equals(needle.Album, album, StringComparison.OrdinalIgnoreCase)) &&
                            needle.Candidates.Count < MaxCandidates && !needle.Candidates.Contains(track.id, StringComparer.Ordinal))
                            needle.Candidates.Add(track.id);
                    }
                }
                offset += tracks.Length;
            }

            return new { items = needles.Select(needle => new {
                status = needle.Candidates.Count == 0 ? "missing" : needle.Candidates.Count == 1 ? "matched" : "ambiguous",
                trackIds = needle.Candidates.ToArray()
            }).ToArray() };
        }

        private static Needle ToNeedle(PlaylistMatchItem item)
        {
            var title = Key(item?.title);
            var artist = Key(item?.artist);
            var album = Key(item?.album);
            if (string.IsNullOrEmpty(title) || string.IsNullOrEmpty(artist) || (item.album != null && album == null))
                throw BridgeError.Invalid("Each entry needs a title and artist, with an optional album.");
            return new Needle { Key = title + "\0" + artist, Album = album };
        }

        private static string Key(string value)
        {
            if (value == null || value.Length > 2048 || value.IndexOfAny(new[] { '\0', '\r', '\n' }) != -1) return null;
            try { return value.Trim().Normalize(NormalizationForm.FormC); }
            catch (ArgumentException) { return null; }
        }

        private sealed class Needle
        {
            public string Key;
            public string Album;
            public readonly List<string> Candidates = new List<string>();
        }
    }
}
