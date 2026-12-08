using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using MusicBeeBridge;

namespace MusicBeePlugin
{
    internal sealed class MusicBeeLibrary : ILibrary
    {
        private readonly Plugin.MusicBeeApiInterface api;
        private readonly List<string> urls = new List<string>();
        private readonly Dictionary<string, string> trackUrls = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly Dictionary<string, string> playlistUrls = new Dictionary<string, string>(StringComparer.Ordinal);
        private bool tracksIndexed;
        private bool playlistsIndexed;
        private int stopped;

        private static readonly Plugin.MetaDataType[] fields = {
            Plugin.MetaDataType.TrackTitle, Plugin.MetaDataType.Artist, Plugin.MetaDataType.Album, Plugin.MetaDataType.Genre
        };

        public MusicBeeLibrary(Plugin.MusicBeeApiInterface api) { this.api = api; }

        // A single request worker owns all calls, including the SDK's stateful playlist iterator.
        public void StartRequest()
        {
            RequireOnline();
            tracksIndexed = false;
            playlistsIndexed = false;
        }

        public void Stop() => Interlocked.Exchange(ref stopped, 1);

        private void RequireOnline()
        {
            if (Volatile.Read(ref stopped) != 0) throw BridgeError.Unavailable();
        }

        private void TracksIndex()
        {
            RequireOnline();
            if (tracksIndexed) return;
            if (!api.Library_QueryFilesEx("domain=Library", out var source) || source == null) throw BridgeError.Unavailable();
            trackUrls.Clear();
            urls.Clear();
            foreach (string url in source.Where(x => !string.IsNullOrEmpty(x)).Distinct(StringComparer.Ordinal).OrderBy(x => x, StringComparer.Ordinal))
            {
                trackUrls.Add(BridgeIds.Of("track", url), url);
                urls.Add(url);
            }
            tracksIndexed = true;
        }

        private void PlaylistsIndex()
        {
            RequireOnline();
            if (playlistsIndexed) return;
            if (!api.Playlist_QueryPlaylists()) throw BridgeError.Unavailable();
            playlistUrls.Clear();
            string url;
            while (true)
            {
                RequireOnline();
                url = api.Playlist_QueryGetNextPlaylist();
                if (string.IsNullOrEmpty(url)) break;
                playlistUrls[BridgeIds.Of("playlist", url)] = url;
            }
            playlistsIndexed = true;
        }

        private string MediaPath(string id)
        {
            TracksIndex();
            if (!trackUrls.TryGetValue(id, out var path)) throw BridgeError.NotFound();
            return path;
        }
        private string PlaylistPath(string id)
        {
            PlaylistsIndex();
            if (!playlistUrls.TryGetValue(id, out var path)) throw BridgeError.NotFound();
            return path;
        }

        public int TrackCount() { TracksIndex(); return urls.Count; }
        public Track[] Tracks(int offset, int limit)
        {
            TracksIndex();
            return urls.Skip(offset).Take(limit).Select(url =>
            {
                RequireOnline();
                if (!api.Library_GetFileTags(url, fields, out var tags) || tags == null || tags.Length != fields.Length)
                    throw BridgeError.Unavailable();
                return new Track {
                    id = BridgeIds.Of("track", url), title = tags[0] ?? "", artist = tags[1] ?? "",
                    album = tags[2] ?? "", genre = tags[3] ?? ""
                };
            }).ToArray();
        }
        public IEnumerable<string> Genres()
        {
            TracksIndex();
            foreach (string url in urls)
            {
                RequireOnline();
                if (!api.Library_GetFileTags(url, new[] { Plugin.MetaDataType.Genres }, out var tags) ||
                    tags == null || tags.Length != 1) throw BridgeError.Unavailable();
                yield return tags[0] ?? "";
            }
        }
        public Playlist[] Playlists()
        {
            PlaylistsIndex();
            return playlistUrls.Select(entry =>
                {
                    RequireOnline();
                    return new Playlist { id = entry.Key, name = api.Playlist_GetName(entry.Value) ?? "" };
                })
                .OrderBy(entry => entry.name, StringComparer.OrdinalIgnoreCase).ThenBy(entry => entry.id, StringComparer.Ordinal).ToArray();
        }
        public Playlist Playlist(string playlistId)
        {
            var path = PlaylistPath(playlistId);
            if (!api.Playlist_QueryFilesEx(path, out var files) || files == null) throw BridgeError.Unavailable();
            return new Playlist {
                id = playlistId, name = api.Playlist_GetName(path) ?? "",
                trackIds = files.Select(url => BridgeIds.Of("track", url)).ToArray()
            };
        }

        private static Plugin.MetaDataType Field(string name)
        {
            switch (name)
            {
                case "title": return fields[0];
                case "artist": return fields[1];
                case "album": return fields[2];
                case "genre": return fields[3];
                default: throw BridgeError.Invalid("Unsupported metadata field.");
            }
        }

        public string ReadTag(string trackId, string field)
        {
            var path = MediaPath(trackId);
            if (!api.Library_GetFileTags(path, new[] { Field(field) }, out var tags) || tags == null || tags.Length != 1)
                throw BridgeError.Unavailable();
            return tags[0] ?? "";
        }

        public void RequireTrackWritable(string trackId, string field)
        {
            var path = MediaPath(trackId);
            if (!Path.IsPathRooted(path) || path.StartsWith(@"\\", StringComparison.Ordinal) || !File.Exists(path))
                throw BridgeError.Invalid("Media writes are limited to existing local files.");
            if (field == "genre" || field == "artist")
            {
                var fieldType = field == "genre" ? Plugin.MetaDataType.Genres : Plugin.MetaDataType.MultiArtist;
                if (!api.Library_GetFileTags(path, new[] { fieldType }, out var tags) || tags == null || tags.Length != 1)
                    throw BridgeError.Unavailable();
                if (BridgeService.SplitGenres(tags[0] ?? "").Take(2).Count() > 1)
                    throw BridgeError.Invalid("Multi-value artist and genre tags are read-only pending native validation.");
            }
        }

        public void WriteTags(string trackId, Edit[] edits)
        {
            var path = MediaPath(trackId);
            foreach (var edit in edits)
            {
                RequireOnline();
                if (!api.Library_SetFileTag(path, Field(edit.field), edit.value)) throw BridgeError.Unavailable();
            }
            RequireOnline();
            if (!api.Library_CommitTagsToFile(path)) throw BridgeError.Unavailable();
        }

        public void RequirePlaylistWritable(string playlistId, string[] trackIds)
        {
            var path = PlaylistPath(playlistId);
            // Smart, remote and radio lists may not support set-membership semantics.
            switch (api.Playlist_GetType(path))
            {
                case Plugin.PlaylistFormat.M3u:
                case Plugin.PlaylistFormat.M3uAscii:
                case Plugin.PlaylistFormat.M3uExtended:
                case Plugin.PlaylistFormat.Mbp:
                    break;
                default: throw BridgeError.Invalid("Only supported static playlists can be edited.");
            }
            foreach (var id in trackIds) MediaPath(id);
        }

        public void ReplacePlaylist(string playlistId, string[] trackIds)
        {
            var path = PlaylistPath(playlistId);
            var urls = trackIds.Select(MediaPath).ToArray();
            RequireOnline();
            if (!api.Playlist_SetFiles(path, urls)) throw BridgeError.Unavailable();
        }
    }
}
