using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;

namespace MusicBeeBridge
{
    public sealed class Track
    {
        public string id { get; set; }
        public string title { get; set; }
        public string artist { get; set; }
        public string album { get; set; }
        public string genre { get; set; }
    }

    public sealed class Playlist
    {
        public string id { get; set; }
        public string name { get; set; }
        public string[] trackIds { get; set; }
    }

    public sealed class Edit
    {
        public string trackId { get; set; }
        public string field { get; set; }
        public string expected { get; set; }
        public string value { get; set; }
    }

    public sealed class MetadataRequest { public Edit[] edits { get; set; } }
    public sealed class PlaylistRequest
    {
        public string playlistId { get; set; }
        public string[] expectedTrackIds { get; set; }
        public string[] trackIds { get; set; }
    }
    public sealed class PlaylistMatchItem
    {
        public string title { get; set; }
        public string artist { get; set; }
        public string album { get; set; }
    }
    public sealed class PlaylistMatchRequest { public PlaylistMatchItem[] items { get; set; } }

    public sealed class CommitRequest { public string planId { get; set; } }

    // Version tokens and raw paths are internal to the host adapter and are never serialized.
    internal interface ILibrary
    {
        int TrackCount();
        Track[] Tracks(int offset, int limit);
        IEnumerable<string> Genres();
        Playlist[] Playlists();
        Playlist Playlist(string playlistId);
        string ReadTag(string trackId, string field);
        void RequireTrackWritable(string trackId, string field);
        void WriteTags(string trackId, Edit[] edits);
        void ReplacePlaylist(string playlistId, string[] trackIds);
        void RequirePlaylistWritable(string playlistId, string[] trackIds);
    }

    internal static class BridgeIds
    {
        public static string Of(string kind, string value)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(kind + "\0" + value)))
                    .Replace("-", "").ToLowerInvariant();
        }
        public static bool TrackOrPlaylist(string value) => Hex(value, 64);
        public static bool Operation(string value) => Hex(value, 32);
        private static bool Hex(string value, int length)
        {
            if (value == null || value.Length != length) return false;
            foreach (char ch in value)
                if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'))) return false;
            return true;
        }
    }

    internal sealed class BridgeError : Exception
    {
        public int Status { get; }
        public string Code { get; }
        public BridgeError(int status, string code, string message) : base(message)
        {
            Status = status; Code = code;
        }
        public static BridgeError Invalid(string message) => new BridgeError(400, "invalid_request", message);
        public static BridgeError NotFound() => new BridgeError(404, "not_found", "Resource not found.");
        public static BridgeError Conflict() => new BridgeError(409, "conflict", "The expected state no longer matches.");
        public static BridgeError Unavailable() => new BridgeError(503, "unavailable", "The MusicBee operation could not be confirmed.");
    }
}
