using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using MusicBeeBridge;

namespace MusicBeePlugin
{
    public partial class Plugin
    {
        private MusicBeeApiInterface api;
        private readonly object lifecycle = new object();
        private LocalHttpServer server;
        private MusicBeeLibrary adapter;

        public PluginInfo Initialise(IntPtr apiInterfacePtr)
        {
            api = new MusicBeeApiInterface();
            api.Initialise(apiInterfacePtr);
            return new PluginInfo {
                PluginInfoVersion = PluginInfoVersion,
                Type = PluginType.General,
                Name = "MusicBee Bridge",
                Description = "Authenticated local bridge for MusicBee.",
                Author = "MusicBee Bridge contributors",
                VersionMajor = 0,
                VersionMinor = 1,
                Revision = 0,
                MinInterfaceVersion = MinInterfaceVersion,
                MinApiRevision = MinApiRevision,
                ReceiveNotifications = ReceiveNotificationFlags.StartupOnly,
                ConfigurationPanelHeight = 0
            };
        }

        public void ReceiveNotification(string sourceFileUrl, NotificationType type)
        {
            if (type != NotificationType.PluginStartup) return;
            lock (lifecycle)
            {
                if (server != null && !server.IsStopped) return;
                var token = Environment.GetEnvironmentVariable("MUSICBEE_BRIDGE_TOKEN");
                if (!ValidToken(token))
                {
                    Trace.WriteLine("MusicBee Bridge disabled: configure a strong MUSICBEE_BRIDGE_TOKEN.");
                    return;
                }
                var configuredPort = Environment.GetEnvironmentVariable("MUSICBEE_BRIDGE_PORT") ?? "18888";
                if (!int.TryParse(configuredPort, NumberStyles.None, CultureInfo.InvariantCulture, out var port) ||
                    port < 1024 || port > 65535)
                {
                    Trace.WriteLine("MusicBee Bridge disabled: invalid port setting.");
                    return;
                }

                LocalHttpServer candidate = null;
                try
                {
                    var storage = api.Setting_GetPersistentStoragePath();
                    if (string.IsNullOrWhiteSpace(storage) || !Path.IsPathRooted(storage))
                        throw new InvalidOperationException();
                    var library = new MusicBeeLibrary(api);
                    var journal = new LocalJournal(Path.Combine(storage, "MusicBeeBridge", "journal"));
                    var writes = Environment.GetEnvironmentVariable("MUSICBEE_BRIDGE_ENABLE_WRITES") == "1";
                    candidate = new LocalHttpServer(port, token, new BridgeService(library, journal, writes), library.StartRequest);
                    candidate.Start();
                    adapter = library;
                    server = candidate;
                }
                catch (Exception ex)
                {
                    candidate?.Dispose();
                    Trace.WriteLine("MusicBee Bridge did not start. Check the loopback URL reservation and configuration. " +
                        ex.GetType().Name);
                }
            }
        }

        private static bool ValidToken(string token) => token != null && token.Length >= 32 && token.Length <= 200 &&
            token.All(ch => (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') ||
                (ch >= '0' && ch <= '9') || ch == '-' || ch == '_');

        public bool Configure(IntPtr panelHandle) => false;
        public void SaveSettings() { }
        public void Uninstall() => Stop();
        public void Close(PluginCloseReason reason) => Stop();

        private void Stop()
        {
            lock (lifecycle)
            {
                adapter?.Stop();
                server?.Dispose();
            }
        }
    }
}
