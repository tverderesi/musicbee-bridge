using System;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace MusicBeeBridge
{
    public sealed class ChangeSet
    {
        public Edit[] edits { get; set; }
        public PlaylistRequest playlist { get; set; }

        internal ChangeSet Reverse()
        {
            if (edits != null)
            {
                var inverse = Array.ConvertAll(edits, e => new Edit {
                    trackId = e.trackId, field = e.field, expected = e.value, value = e.expected
                });
                return new ChangeSet { edits = inverse };
            }
            return new ChangeSet { playlist = new PlaylistRequest {
                playlistId = playlist.playlistId, expectedTrackIds = playlist.trackIds, trackIds = playlist.expectedTrackIds
            }};
        }
    }

    public sealed class JournalRecord
    {
        public string id { get; set; }
        public string undoOf { get; set; }
        public string startedAt { get; set; }
        public ChangeSet changes { get; set; }
    }

    internal sealed class LocalJournal
    {
        private readonly string directory;
        private string PendingPath => Path.Combine(directory, "pending.json");
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024, RecursionLimit = 20 };
        public LocalJournal(string directory) { this.directory = directory; }
        public bool HasPending => File.Exists(PendingPath);

        public bool WasRolledBack(string id) => File.Exists(Path.Combine(directory, id + ".undone.json"));

        public JournalRecord Find(string id)
        {
            if (!BridgeIds.Operation(id)) throw BridgeError.NotFound();
            var path = Path.Combine(directory, id + ".json");
            if (!File.Exists(path)) throw BridgeError.NotFound();
            return serializer.Deserialize<JournalRecord>(File.ReadAllText(path, Encoding.UTF8));
        }

        public void Prepare(JournalRecord entry)
        {
            // This durable pre-image is written before the first call which can change the user's files.
            Directory.CreateDirectory(directory);
            WriteNew(PendingPath, entry);
        }

        public void Finish(JournalRecord entry)
        {
            WriteNew(Path.Combine(directory, entry.id + ".json"), entry);
            if (!string.IsNullOrEmpty(entry.undoOf))
                WriteNew(Path.Combine(directory, entry.undoOf + ".undone.json"), new { transactionId = entry.id });
            File.Delete(PendingPath);
        }

        private void WriteNew(string path, object value)
        {
            var temporary = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                var bytes = Encoding.UTF8.GetBytes(serializer.Serialize(value));
                using (var file = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
                {
                    file.Write(bytes, 0, bytes.Length);
                    file.Flush(true);
                }
                File.Move(temporary, path);
            }
            finally
            {
                if (File.Exists(temporary)) File.Delete(temporary);
            }
        }
    }
}
