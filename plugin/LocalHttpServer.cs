using System;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace MusicBeeBridge
{
    internal sealed class LocalHttpServer : IDisposable
    {
        private const int BodyLimit = 768 * 1024;
        private readonly HttpListener listener = new HttpListener();
        private readonly BridgeService service;
        private readonly Action prepare;
        private readonly byte[] authHash;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 6 * 1024 * 1024, RecursionLimit = 24 };
        private int disposed;
        private Task worker;
        public bool IsStopped => Volatile.Read(ref disposed) != 0 && (worker == null || worker.IsCompleted);

        public LocalHttpServer(int port, string token, BridgeService service, Action prepare)
        {
            this.service = service; this.prepare = prepare;
            authHash = Digest("Bearer " + token);
            listener.Prefixes.Add("http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/");
            // Windows HTTP.sys handles framing, bad Content-Length and body timeouts.
            listener.TimeoutManager.EntityBody = TimeSpan.FromSeconds(10);
            listener.TimeoutManager.HeaderWait = TimeSpan.FromSeconds(10);
        }

        public void Start()
        {
            listener.Start();
            worker = Task.Run((Action)Run);
        }

        private void Run()
        {
            while (Volatile.Read(ref disposed) == 0)
            {
                HttpListenerContext context;
                try { context = listener.GetContext(); }
                catch (HttpListenerException) { return; }
                catch (ObjectDisposedException) { return; }
                try { Handle(context); }
                catch (IOException) { }
                catch (HttpListenerException) { }
                catch (ObjectDisposedException) { }
                finally { try { context.Response.Close(); } catch { } }
            }
        }

        private void Handle(HttpListenerContext context)
        {
            var req = context.Request;
            var res = context.Response;
            res.Headers["Cache-Control"] = "no-store";
            res.Headers["X-Content-Type-Options"] = "nosniff";
            res.KeepAlive = false;
            if (req.RemoteEndPoint == null || !IPAddress.IsLoopback(req.RemoteEndPoint.Address) ||
                req.Url == null || req.Url.Host != "127.0.0.1" || !Matches(req.Headers["Authorization"]))
            {
                res.Headers["WWW-Authenticate"] = "Bearer";
                SendError(res, new BridgeError(401, "unauthorized", "A valid bearer token is required."));
                return;
            }

            try
            {
                prepare();
                Send(res, 200, Dispatch(req));
            }
            catch (BridgeError error) { SendError(res, error); }
            catch (Exception) { SendError(res, BridgeError.Unavailable()); }
        }

        private object Dispatch(HttpListenerRequest req)
        {
            string path = req.Url.AbsolutePath;
            if (req.HttpMethod == "GET")
            {
                switch (path)
                {
                    case "/v1/health": return service.Health();
                    case "/v1/tracks":
                        return service.Tracks(QueryInt(req, "offset", 0, 0, int.MaxValue), QueryInt(req, "limit", 50, 1, BridgeService.MaxPageSize));
                    case "/v1/genres": return service.Genres();
                    case "/v1/playlists": return service.Playlists();
                }
                const string prefix = "/v1/playlists/";
                if (path.StartsWith(prefix, StringComparison.Ordinal))
                {
                    var id = path.Substring(prefix.Length);
                    if (BridgeIds.TrackOrPlaylist(id)) return service.Playlist(id);
                }
            }
            else if (req.HttpMethod == "POST")
            {
                switch (path)
                {
                    case "/v1/metadata/preview": return service.PreviewMetadata(RequestBody.Metadata(Read(req)));
                    case "/v1/metadata/commit": return service.Commit(RequestBody.Commit(Read(req)), false);
                    case "/v1/playlists/match": return service.MatchPlaylist(RequestBody.Match(Read(req)));
                    case "/v1/playlists/preview": return service.PreviewPlaylist(RequestBody.Playlist(Read(req)));
                    case "/v1/playlists/commit": return service.Commit(RequestBody.Commit(Read(req)), true);
                }
                const string prefix = "/v1/transactions/";
                const string suffix = "/rollback";
                if (path.StartsWith(prefix, StringComparison.Ordinal) && path.EndsWith(suffix, StringComparison.Ordinal) &&
                    path.Length == prefix.Length + 32 + suffix.Length)
                {
                    var id = path.Substring(prefix.Length, 32);
                    if (BridgeIds.Operation(id) && !req.HasEntityBody) return service.Rollback(id);
                }
            }
            throw BridgeError.NotFound();
        }

        private static int QueryInt(HttpListenerRequest req, string name, int fallback, int min, int max)
        {
            var values = req.QueryString.GetValues(name);
            if (values == null) return fallback;
            if (values.Length != 1 || !int.TryParse(values[0], NumberStyles.None, CultureInfo.InvariantCulture, out var value) ||
                value < min || value > max)
                throw BridgeError.Invalid("Invalid " + name + " parameter.");
            return value;
        }

        private object Read(HttpListenerRequest req)
        {
            if (req.ContentLength64 <= 0 || req.ContentLength64 > BodyLimit ||
                !string.Equals(req.ContentType?.Split(';')[0].Trim(), "application/json", StringComparison.OrdinalIgnoreCase))
                throw BridgeError.Invalid("An application/json body with a bounded Content-Length is required.");

            using (var buffer = new MemoryStream((int)req.ContentLength64))
            {
                byte[] bytes = new byte[8192];
                while (buffer.Length < req.ContentLength64)
                {
                    int count = req.InputStream.Read(bytes, 0, (int)Math.Min(bytes.Length, req.ContentLength64 - buffer.Length));
                    if (count == 0) throw BridgeError.Invalid("Incomplete JSON body.");
                    buffer.Write(bytes, 0, count);
                }
                try
                {
                    return json.DeserializeObject(new UTF8Encoding(false, true).GetString(buffer.ToArray()));
                }
                catch (ArgumentException) { throw BridgeError.Invalid("Invalid JSON document."); }
                catch (InvalidOperationException) { throw BridgeError.Invalid("Invalid JSON document."); }
            }
        }

        private bool Matches(string credential)
        {
            if (string.IsNullOrEmpty(credential) || credential.Length > 256) return false;
            var bytes = Digest(credential);
            int difference = 0;
            for (int i = 0; i < bytes.Length; i++) difference |= bytes[i] ^ authHash[i];
            return difference == 0;
        }

        private static byte[] Digest(string s)
        {
            using (var sha = SHA256.Create()) return sha.ComputeHash(Encoding.UTF8.GetBytes(s));
        }

        private void SendError(HttpListenerResponse response, BridgeError error) =>
            Send(response, error.Status, new { error = new { code = error.Code, message = error.Message } });

        private void Send(HttpListenerResponse response, int status, object content)
        {
            var payload = Encoding.UTF8.GetBytes(json.Serialize(content));
            response.StatusCode = status;
            response.ContentType = "application/json; charset=utf-8";
            response.ContentLength64 = payload.Length;
            response.OutputStream.Write(payload, 0, payload.Length);
        }

        public void Dispose()
        {
            if (Interlocked.Exchange(ref disposed, 1) != 0) return;
            listener.Abort();
            try { worker?.Wait(TimeSpan.FromSeconds(1)); }
            catch (AggregateException) { /* The listener is already closed. */ }
        }
    }
}
