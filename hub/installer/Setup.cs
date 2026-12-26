// Brody's Server Setter Upper (BSSU) installer. One exe with the whole hub (and a portable Node.js) embedded as payload.zip.
// No admin needed. Asks: install folder, how friends connect (port forwarded + ports / playit.gg / LAN), shortcuts.
// Command line:  Setup.exe /uninstall
//                Setup.exe /silent /dir=<folder> /network=portforward|playit|lan /ports=25565,7777 [/minecraftport=N /rustport=N ... one per game] /nostart /noshortcuts
//                Setup.exe /update [/dir=<folder>] [/force] [/nostart]     (silent in-place update; keeps every setting, server and world)
// If BSSU is already installed, the window offers "Update" instead of the full setup.
// Build with build-installer.ps1 (next to this file).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("BSSU Setup")]
[assembly: AssemblyProduct("BSSU")]
[assembly: AssemblyVersion("1.0.0.0")]

// The games and their standard ports. Two: the game also uses the next port up.
class Game {
  public string Id, Name, Protocol; public int Port; public bool Two;
  public override string ToString() { return Name; }
  static Game G(string id, string name, string proto, int port, bool two = false) { return new Game { Id = id, Name = name, Protocol = proto, Port = port, Two = two }; }
  public static readonly Game[] All = { G("minecraft", "Minecraft", "TCP", 25565), G("palworld", "Palworld", "UDP", 8211), G("terraria", "Terraria", "TCP", 7777), G("cs2", "Counter-Strike 2", "UDP", 27015), G("gmod", "Garry's Mod", "UDP", 27015),
    G("tf2", "Team Fortress 2", "UDP", 27015), G("rust", "Rust", "UDP", 28015, true), G("zomboid", "Project Zomboid", "UDP", 16261, true), G("hytale", "Hytale", "UDP", 5520),
    G("subnautica", "Subnautica", "UDP", 11000) };
}
static class Program {
  [STAThread]
  static int Main(string[] args) {
    var a = Args.Parse(args);
    if (a.Has("uninstall")) return Installer.Uninstall(a.Has("silent")) ? 0 : 1;
    if (a.Has("update")) {
      string dir = a.Get("dir", Installer.ExistingDir() ?? ""); bool appOpen = Installer.AppOpen(dir);
      try {
        if (!Installer.IsInstall(dir)) throw new Exception("BSSU isn't installed there.");
        if (!a.Has("force")) {
          if (Installer.InstalledIsNewer(dir)) throw new Exception("The installed BSSU is newer than this installer.");
          if (Installer.ServersIn(dir, "installing").Count > 0) throw new Exception("A server is still downloading. Try again when it's done.");
        }
        Installer.Update(dir, !a.Has("nostart"), (p, s) => Console.WriteLine(p + "% " + s));
        if (appOpen && !a.Has("nostart")) Installer.OpenApp(dir);
        return 0;
      } catch (Exception e) { Console.Error.WriteLine(e.Message); if (!a.Has("nostart")) Installer.UpdateFailed(dir, e.Message, appOpen); return 1; }
    }
    if (a.Has("silent")) {
      var o = new Options {
        Dir = a.Get("dir", Installer.DefaultDir()), Network = a.Get("network", "portforward"),
        Ports = a.Get("ports", "25565"), DefaultPorts = Game.All.Select(g => g.Id).Where(g => a.Has(g + "port")).ToDictionary(g => g, g => int.Parse(a.Get(g + "port", "0"))), StartHub = !a.Has("nostart"), Shortcuts = !a.Has("noshortcuts"), Startup = !a.Has("nostartup"), Launch = false
      };
      try { Installer.Install(o, (p, s) => Console.WriteLine(p + "% " + s)); return 0; }
      catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
    Application.EnableVisualStyles();
    Application.Run(new Wizard());
    return 0;
  }
}

class Args {
  Dictionary<string, string> d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
  public static Args Parse(string[] args) {
    var a = new Args();
    foreach (var raw in args) { var s = raw.TrimStart('/', '-'); int i = s.IndexOf('='); if (i < 0) a.d[s] = ""; else a.d[s.Substring(0, i)] = s.Substring(i + 1).Trim('"'); }
    return a;
  }
  public bool Has(string k) { return d.ContainsKey(k); }
  public string Get(string k, string def) { string v; return d.TryGetValue(k, out v) && v != "" ? v : def; }
}

class Options {
  public string Dir, Network, Ports;
  public Dictionary<string, int> DefaultPorts = new Dictionary<string, int>();
  public bool StartHub = true, Shortcuts = true, Startup = true, Launch = true, Firewall;
}

static class Installer {
  public const string AppName = "Brody's Server Setter Upper";
  const string UninstKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\BSSU";

  public static string DefaultDir() {
    // An existing install wins; otherwise the user's profile (always writable, no admin).
    using (var k = Registry.CurrentUser.OpenSubKey(UninstKey)) { var p = k == null ? null : k.GetValue("InstallLocation") as string; if (!string.IsNullOrEmpty(p)) return p; }
    return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "GameServers");
  }

  public static bool IsInstall(string dir) { return !string.IsNullOrEmpty(dir) && File.Exists(Path.Combine(dir, "hub", "server.js")); }
  public static string ExistingDir() {
    using (var k = Registry.CurrentUser.OpenSubKey(UninstKey)) { var p = k == null ? null : k.GetValue("InstallLocation") as string; return IsInstall(p) ? p : null; }
  }

  // ---- versions: hub\build.txt holds the build time (yyyyMMddHHmmss, UTC). Installs from before this file existed count as older.
  static string PayloadBuild() {
    using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
    using (var zip = new ZipArchive(s, ZipArchiveMode.Read)) {
      var e = zip.Entries.FirstOrDefault(x => x.FullName.Replace('\\', '/') == "hub/build.txt");
      if (e == null) return ""; using (var r = new StreamReader(e.Open())) return r.ReadToEnd().Trim();
    }
  }
  public static bool InstalledIsNewer(string dir) {
    string f = Path.Combine(dir, "hub", "build.txt");
    return File.Exists(f) && string.CompareOrdinal(File.ReadAllText(f).Trim(), PayloadBuild()) > 0;
  }

  // ---- talking to the hub of one install folder (its port is in hub.json)
  static string HubUrl(string dir) {
    int port = 8765;
    try { port = Convert.ToInt32(new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(Path.Combine(dir, "hub", "data", "hub.json")))["port"]); } catch { }
    return "http://127.0.0.1:" + port;
  }
  static Dictionary<string, object> HubGet(string dir, string path) {
    try {
      var g = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(HubUrl(dir) + path); g.Proxy = null; g.Timeout = 3000;
      using (var res = g.GetResponse()) using (var r = new StreamReader(res.GetResponseStream())) return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Deserialize<Dictionary<string, object>>(r.ReadToEnd());
    } catch { return null; }
  }
  // True only when the hub answering on that port belongs to this folder (another copy may be using it).
  static bool HubIsOurs(string dir) {
    var info = HubGet(dir, "/api/hub"); if (info == null || !info.ContainsKey("root")) return false;
    try { return string.Equals(Path.GetFullPath(info["root"] as string ?? "").TrimEnd('\\'), Path.GetFullPath(dir).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase); } catch { return false; }
  }
  public static List<string> ServersIn(string dir, params string[] states) {
    var ids = new List<string>(); if (!HubIsOurs(dir)) return ids;
    var st = HubGet(dir, "/api/status"); if (st == null) return ids;
    foreach (var kv in st) { var d = kv.Value as Dictionary<string, object>; if (d != null && d.ContainsKey("state") && states.Contains(d["state"] as string)) ids.Add(kv.Key); }
    return ids;
  }

  // Copies the packed files over the install. Unchanged files are skipped. New versions are unpacked next to the old ones first,
  // then swapped in, so a full disk or a cancelled unpack can't leave a half-updated BSSU.
  static int CopyPayload(string dir, Action<int, string> progress) {
    var ready = new List<string>();
    string root = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
    const string ext = ".bssu-new";
    try {
      using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
      using (var zip = new ZipArchive(s, ZipArchiveMode.Read)) {
        int n = 0, total = zip.Entries.Count;
        foreach (var e in zip.Entries) {
          n++;
          string name = e.FullName.Replace('/', '\\');
          string dest = Path.GetFullPath(Path.Combine(root, name));
          if (!dest.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
          if (name.EndsWith("\\")) { Directory.CreateDirectory(dest); continue; }
          Directory.CreateDirectory(Path.GetDirectoryName(dest));
          if (Same(e, dest)) continue;
          ready.Add(dest);
          e.ExtractToFile(dest + ext, true);
          if (n % 10 == 0) progress(10 + 60 * n / total, "Copying " + e.FullName);
        }
      }
      progress(72, "Putting the new files in place...");
      foreach (var dest in ready)
        for (int i = 0; ; i++) {
          try { if (File.Exists(dest)) File.Delete(dest); File.Move(dest + ext, dest); break; }
          catch (Exception) { if (i >= 20) throw; Thread.Sleep(500); }   // just-closed programs can hold a file for a moment
        }
      return ready.Count;
    } finally { foreach (var dest in ready) try { if (File.Exists(dest) && File.Exists(dest + ext)) File.Delete(dest + ext); } catch { } }
  }
  static bool Same(ZipArchiveEntry e, string file) {
    try {
      if (!File.Exists(file) || new FileInfo(file).Length != e.Length) return false;
      using (var a = new BufferedStream(e.Open(), 1 << 16)) using (var b = new BufferedStream(File.OpenRead(file), 1 << 16)) {
        int x; while ((x = a.ReadByte()) == b.ReadByte()) if (x < 0) return true;
        return false;
      }
    } catch { return false; }
  }

  // In-place update: only program files change. hub\data (settings, themes, server list), servers, backups and tools stay as they are.
  public static int Update(string dir, bool startHub, Action<int, string> progress) {
    dir = Path.GetFullPath(dir); string hub = Path.Combine(dir, "hub");
    progress(2, "Saving and stopping running servers...");
    var running = ServersIn(dir, "running", "starting");
    StopHub(dir);
    int changed = CopyPayload(dir, progress);
    progress(85, "Finishing up...");
    Register(dir);
    // Older versions made a Startup shortcut without --boot; refresh it, but only if the user has it and it's this copy's.
    string vbs = Path.Combine(hub, "start-hub.vbs"), exe = Path.Combine(hub, "app", "BSSU.exe");
    if (ShortcutIsOurs(StartupLnk, dir)) Shortcut(StartupLnk, "wscript.exe", "\"" + vbs + "\" --boot", hub, exe, "Starts " + AppName + " in the background");
    if (startHub) {
      // The hub starts the servers listed here again (see RESUME_FILE in server.js).
      if (running.Count > 0) {
        long now = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        File.WriteAllText(Path.Combine(hub, "data", "resume.json"), new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "at", now }, { "ids", running } }));
      }
      progress(95, "Starting BSSU...");
      Process.Start(new ProcessStartInfo("wscript.exe", "\"" + vbs + "\"") { WorkingDirectory = hub, UseShellExecute = false });
    }
    progress(100, "Done.");
    return changed;
  }

  // ---- used by updates started from inside BSSU (lib\update.js)
  static string AppExe(string dir) { return Path.Combine(Path.GetFullPath(dir), "hub", "app", "BSSU.exe"); }
  public static bool AppOpen(string dir) {
    if (!IsInstall(dir)) return false;
    foreach (var p in Process.GetProcessesByName("BSSU")) try { if (string.Equals(p.MainModule.FileName, AppExe(dir), StringComparison.OrdinalIgnoreCase)) return true; } catch { }
    return false;
  }
  public static void OpenApp(string dir) { try { if (!AppOpen(dir)) Process.Start(new ProcessStartInfo(AppExe(dir)) { WorkingDirectory = Path.GetDirectoryName(AppExe(dir)), UseShellExecute = false }); } catch { } }
  // Leaves the reason where BSSU shows it, and makes sure BSSU is running again.
  public static void UpdateFailed(string dir, string why, bool appOpen) {
    if (!IsInstall(dir)) return; string hub = Path.Combine(Path.GetFullPath(dir), "hub");
    try { File.WriteAllText(Path.Combine(hub, "data", "update-error.txt"), "The update didn't finish: " + why); } catch { }
    try { if (HubGet(dir, "/api/hub") == null) Process.Start(new ProcessStartInfo("wscript.exe", "\"" + Path.Combine(hub, "start-hub.vbs") + "\"") { WorkingDirectory = hub, UseShellExecute = false }); } catch { }
    if (appOpen) OpenApp(dir);
  }

  static string StartupLnk { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), AppName + " (background).lnk"); } }
  // Does this shortcut point into this install folder? (Another copy of BSSU uses the same shortcut names.)
  static bool ShortcutIsOurs(string lnk, string dir) {
    if (!File.Exists(lnk)) return false;
    try {
      var t = Type.GetTypeFromProgID("WScript.Shell"); object sh = Activator.CreateInstance(t);
      object sc = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnk }); var st = sc.GetType();
      string all = st.InvokeMember("TargetPath", BindingFlags.GetProperty, null, sc, null) + " " + st.InvokeMember("Arguments", BindingFlags.GetProperty, null, sc, null);
      return all.IndexOf(Path.GetFullPath(dir).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase) >= 0;
    } catch { return false; }
  }

  static void Register(string dir) {
    string self = Path.Combine(dir, "Setup.exe"), me = Assembly.GetExecutingAssembly().Location;
    try { if (!string.Equals(me, self, StringComparison.OrdinalIgnoreCase)) File.Copy(me, self, true); } catch { }
    using (var k = Registry.CurrentUser.CreateSubKey(UninstKey)) {
      k.SetValue("DisplayName", AppName); string vf = Path.Combine(dir, "hub", "version.txt"); k.SetValue("DisplayVersion", File.Exists(vf) ? File.ReadAllText(vf).Trim() : "1.0"); k.SetValue("Publisher", AppName);
      k.SetValue("InstallLocation", dir); k.SetValue("DisplayIcon", Path.Combine(dir, "hub", "app", "BSSU.exe"));
      k.SetValue("UninstallString", "\"" + self + "\" /uninstall"); k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
    }
  }

  public static void Install(Options o, Action<int, string> progress) {
    string dir = Path.GetFullPath(o.Dir);
    string hub = Path.Combine(dir, "hub");
    progress(2, "Stopping a running hub (if any)...");
    StopHub(dir);

    progress(5, "Copying files...");
    Directory.CreateDirectory(dir);
    CopyPayload(dir, progress);
    foreach (var f in new[] { "servers", "backups", "tools", @"hub\data" }) Directory.CreateDirectory(Path.Combine(dir, f));

    progress(78, "Saving network settings...");
    WriteHubSettings(Path.Combine(hub, "data", "hub.json"), o);

    progress(82, "Registering...");
    string appExe = Path.Combine(hub, "app", "BSSU.exe");
    Register(dir);

    string vbs = Path.Combine(hub, "start-hub.vbs");
    string startupLnk = StartupLnk;
    if (o.Startup) { progress(86, "Starting with Windows..."); Shortcut(startupLnk, "wscript.exe", "\"" + vbs + "\" --boot", hub, appExe, "Starts " + AppName + " in the background"); }
    else if (ShortcutIsOurs(startupLnk, dir)) File.Delete(startupLnk);

    if (o.Shortcuts) {
      progress(90, "Creating shortcuts...");
      Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk"), appExe, "", Path.GetDirectoryName(appExe), appExe, "Control your game servers");
      Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"), appExe, "", Path.GetDirectoryName(appExe), appExe, "Control your game servers");
    }

    if (o.Firewall && o.Network == "portforward") { progress(93, "Asking Windows for firewall permission..."); AddFirewallRules(o.Ports); }

    if (o.StartHub) { progress(96, "Starting the hub..."); Process.Start(new ProcessStartInfo("wscript.exe", "\"" + vbs + "\"") { WorkingDirectory = hub, UseShellExecute = false }); }
    progress(100, "Done.");
  }

  static void WriteHubSettings(string file, Options o) {
    var js = new JavaScriptSerializer();
    Dictionary<string, object> h;
    try { h = File.Exists(file) ? js.Deserialize<Dictionary<string, object>>(File.ReadAllText(file)) : null; } catch { h = null; }
    if (h == null) h = new Dictionary<string, object> { { "port", 8765 } };
    h["network"] = o.Network;
    h["forwardedPorts"] = ParsePorts(o.Ports);
    if (o.DefaultPorts.Count > 0) { var dp = h.ContainsKey("defaultPorts") ? h["defaultPorts"] as Dictionary<string, object> : null; if (dp == null) dp = new Dictionary<string, object>(); foreach (var kv in o.DefaultPorts) dp[kv.Key] = kv.Value; h["defaultPorts"] = dp; }
    // playit.gg still needs a one-time approval in the hub, so show the welcome page for it.
    h["setupDone"] = o.Network != "playit";
    File.WriteAllText(file, js.Serialize(h));
  }

  public static int[] ParsePorts(string s) {
    var list = new List<int>();
    foreach (var p in (s ?? "").Split(new[] { ',', ' ', ';' }, StringSplitOptions.RemoveEmptyEntries)) { int n; if (int.TryParse(p, out n) && n > 0 && n < 65536 && !list.Contains(n)) list.Add(n); }
    return list.ToArray();
  }

  static void AddFirewallRules(string ports) {
    var ps = ParsePorts(ports); if (ps.Length == 0) return;
    string list = string.Join(",", ps);
    string cmd = "New-NetFirewallRule -DisplayName 'BSSU (TCP)' -Direction Inbound -Protocol TCP -LocalPort " + list + " -Action Allow; " +
                 "New-NetFirewallRule -DisplayName 'BSSU (UDP)' -Direction Inbound -Protocol UDP -LocalPort " + list + " -Action Allow";
    try { var p = Process.Start(new ProcessStartInfo("powershell.exe", "-NoProfile -WindowStyle Hidden -Command \"" + cmd + "\"") { Verb = "runas", UseShellExecute = true, WindowStyle = ProcessWindowStyle.Hidden }); p.WaitForExit(60000); }
    catch { /* user said no to the admin prompt; the hub shows the command to run later */ }
  }

  static void Shortcut(string lnk, string target, string args, string workDir, string icon, string desc) {
    Directory.CreateDirectory(Path.GetDirectoryName(lnk));
    var t = Type.GetTypeFromProgID("WScript.Shell");
    object sh = Activator.CreateInstance(t);
    object sc = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
    var st = sc.GetType();
    st.InvokeMember("TargetPath", BindingFlags.SetProperty, null, sc, new object[] { target });
    st.InvokeMember("Arguments", BindingFlags.SetProperty, null, sc, new object[] { args });
    st.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, sc, new object[] { workDir });
    st.InvokeMember("IconLocation", BindingFlags.SetProperty, null, sc, new object[] { icon + ",0" });
    st.InvokeMember("Description", BindingFlags.SetProperty, null, sc, new object[] { desc });
    st.InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
  }

  // Stops the hub (and with it, its game servers) that belongs to this install folder.
  public static void StopHub(string dir) {
    try {
      // Only shut down the hub on that port if it is the one from this folder.
      if (!HubIsOurs(dir)) throw new Exception("other hub");
      var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(HubUrl(dir) + "/api/shutdown");
      req.Method = "POST"; req.ContentType = "application/json"; req.Proxy = null; req.Timeout = 3000;
      using (var w = new StreamWriter(req.GetRequestStream())) w.Write("{}");
      req.GetResponse().Close();
      // It saves and stops its servers first, which can take a minute.
      var end = DateTime.UtcNow.AddSeconds(90); while (DateTime.UtcNow < end && HubGet(dir, "/api/hub") != null) Thread.Sleep(300);
    } catch { }
    dir = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
    foreach (var p in Process.GetProcessesByName("node")) {
      try {
        string exe = p.MainModule.FileName;
        if (exe.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) { if (!p.WaitForExit(90000)) p.Kill(); }
      } catch { }
    }
    foreach (var p in Process.GetProcessesByName("BSSU")) {
      try { if (p.MainModule.FileName.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) { p.Kill(); p.WaitForExit(5000); } } catch { }
    }
  }

  public static bool Uninstall(bool silent) {
    string dir;
    using (var k = Registry.CurrentUser.OpenSubKey(UninstKey)) dir = k == null ? null : k.GetValue("InstallLocation") as string;
    if (string.IsNullOrEmpty(dir)) dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
    if (!silent && MessageBox.Show("Uninstall " + AppName + " from\n" + dir + " ?\n\nRunning servers will be stopped.", AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return false;
    bool keepWorlds = silent || MessageBox.Show("Keep your servers, worlds and backups?\n\nYes = keep the 'servers' and 'backups' folders\nNo = delete EVERYTHING", AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes;
    StopHub(dir);
    foreach (var lnk in new[] {
      Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), AppName + " (background).lnk"),
      Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk"),
      Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk") }) try { if (ShortcutIsOurs(lnk, dir)) File.Delete(lnk); } catch { }
    try { Registry.CurrentUser.DeleteSubKeyTree(UninstKey, false); } catch { }
    // Setup.exe lives in the folder, so delete after we exit.
    string targets = keepWorlds
      ? string.Join(" ", new[] { "hub", "tools", "Setup.exe", "README.md", "HANDOFF.md" }.Select(x => "\"" + Path.Combine(dir, x) + "\""))
      : "\"" + dir + "\"";
    string script = "Start-Sleep 2; Remove-Item -LiteralPath " + targets.Replace("\" \"", "\",\"") + " -Recurse -Force -ErrorAction SilentlyContinue";
    Process.Start(new ProcessStartInfo("powershell.exe", "-NoProfile -WindowStyle Hidden -Command \"" + script.Replace("\"", "'") + "\"") { UseShellExecute = false, CreateNoWindow = true });
    if (!silent) MessageBox.Show(AppName + " was uninstalled." + (keepWorlds ? "\nYour worlds are still in " + dir : ""), AppName);
    return true;
  }
}

// ---------------------------------------------------------------- the wizard window
class Wizard : Form {
  readonly Panel[] pages = new Panel[6];
  int page;
  bool updating; Label updText, doneText;
  readonly Button back = new Button(), next = new Button(), cancel = new Button();
  readonly Label title = new Label(), subtitle = new Label();
  TextBox dirBox;
  ComboBox gameBox; TextBox portBox; Label portHint;
  RadioButton rbFwd, rbPlayit, rbLan;
  CheckBox cbStartup, cbShortcuts, cbFirewall, cbLaunch;
  Panel fwdPanel;
  ProgressBar bar; Label status;
  static readonly Color Bg = Color.FromArgb(22, 25, 31), Panel2 = Color.FromArgb(32, 36, 44), Fg = Color.FromArgb(230, 233, 238), Muted = Color.FromArgb(150, 158, 170), Accent = Color.FromArgb(79, 140, 255);

  public Wizard() {
    Text = "BSSU Setup"; ClientSize = new Size(620, 450); FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false;
    StartPosition = FormStartPosition.CenterScreen; BackColor = Bg; ForeColor = Fg; Font = new Font("Segoe UI", 10f);
    try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

    title.SetBounds(28, 20, 560, 34); title.Font = new Font("Segoe UI Semibold", 16f); Controls.Add(title);
    subtitle.SetBounds(30, 56, 560, 40); subtitle.ForeColor = Muted; Controls.Add(subtitle);

    for (int i = 0; i < pages.Length; i++) { pages[i] = new Panel { Bounds = new Rectangle(28, 96, 564, 292), Visible = false }; Controls.Add(pages[i]); }
    BuildFolder(pages[0]); BuildNetwork(pages[1]); BuildOptions(pages[2]); BuildProgress(pages[3]); BuildDone(pages[4]); BuildUpdate(pages[5]);

    Btn(back, "Back", 300); Btn(next, "Next", 405); Btn(cancel, "Cancel", 510);
    next.BackColor = Accent; next.FlatAppearance.BorderColor = Accent;
    back.Click += (s, e) => Show(page - 1);
    next.Click += (s, e) => Next();
    cancel.Click += (s, e) => Close();
    AcceptButton = next;
    // Sizes above are for 100%. Make them fit the screen's scale (setup.manifest makes Windows leave that to us).
    AutoScaleDimensions = new SizeF(96f, 96f); AutoScaleMode = AutoScaleMode.Dpi; PerformAutoScale();
    if (Installer.ExistingDir() != null) ShowUpdate(Installer.ExistingDir()); else Show(0);
  }

  void Btn(Button b, string text, int x) { b.Text = text; b.SetBounds(x, 398, 95, 34); b.FlatStyle = FlatStyle.Flat; b.FlatAppearance.BorderColor = Color.FromArgb(60, 66, 78); b.BackColor = Panel2; b.ForeColor = Fg; Controls.Add(b); }
  Label Text_(Control parent, string text, int y, int h = 24, bool muted = false) { var l = new Label { Text = text, Bounds = new Rectangle(0, y, 564, h), ForeColor = muted ? Muted : Fg }; parent.Controls.Add(l); return l; }

  void BuildFolder(Panel p) {
    Text_(p, "Install folder (servers and worlds go here too, so pick a drive with free space):", 0, 40);
    dirBox = new TextBox { Bounds = new Rectangle(0, 44, 450, 28), Text = Installer.DefaultDir(), BackColor = Panel2, ForeColor = Fg, BorderStyle = BorderStyle.FixedSingle };
    p.Controls.Add(dirBox);
    var browse = new Button { Text = "Browse…", Bounds = new Rectangle(460, 42, 104, 30), FlatStyle = FlatStyle.Flat, BackColor = Panel2 };
    browse.Click += (s, e) => { using (var f = new FolderBrowserDialog { SelectedPath = dirBox.Text, Description = "Choose where to install BSSU" }) if (f.ShowDialog(this) == DialogResult.OK) dirBox.Text = Path.Combine(f.SelectedPath, f.SelectedPath.EndsWith("GameServers") ? "" : "GameServers").TrimEnd('\\'); };
    p.Controls.Add(browse);
    Text_(p, "What you get:\n• Servers for Palworld, Minecraft, Terraria, Counter-Strike 2, Garry's Mod, Team Fortress 2, Rust, Project Zomboid, Hytale and Subnautica\n• One-click mods, plugins and modpacks, worlds, backups, live console\n• No admin rights needed. No game is downloaded now: each server gets only what it needs when you create it.", 100, 140, true);
  }

  void BuildNetwork(Panel p) {
    // Pick the game first; only that game's port is asked for. Other games can be added in BSSU at any time.
    Text_(p, "Which game will you host first?", 0, 24).Font = new Font("Segoe UI Semibold", 11f);
    gameBox = new ComboBox { Bounds = new Rectangle(4, 28, 260, 28), DropDownStyle = ComboBoxStyle.DropDownList, FlatStyle = FlatStyle.Flat, BackColor = Panel2, ForeColor = Fg };
    foreach (var g in Game.All) gameBox.Items.Add(g); p.Controls.Add(gameBox);
    rbFwd = new RadioButton { Text = "I forwarded its port on my router", Bounds = new Rectangle(4, 72, 540, 26), Checked = true };
    fwdPanel = new Panel { Bounds = new Rectangle(26, 100, 530, 62) };
    portBox = new TextBox { Bounds = new Rectangle(0, 2, 90, 28), BackColor = Panel2, ForeColor = Fg, BorderStyle = BorderStyle.FixedSingle }; fwdPanel.Controls.Add(portBox);
    portHint = new Label { Bounds = new Rectangle(100, 5, 430, 22), ForeColor = Muted }; fwdPanel.Controls.Add(portHint);
    gameBox.SelectedIndexChanged += (s, e) => { var g = (Game)gameBox.SelectedItem; portBox.Text = g.Port.ToString(); portHint.Text = g.Protocol + " port for " + g.Name + (g.Two ? ". The next port up is used too." : ". Change it if yours is different."); };
    gameBox.SelectedIndex = 0;
    rbPlayit = new RadioButton { Text = "No port forwarding: use playit.gg (free, no router setup needed)", Bounds = new Rectangle(4, 166, 540, 26) };
    var pl = new Label { Text = "Friends join with an address like  name.gl.joinmc.link. The hub walks you through a one-time playit.gg sign-in after installing.", Bounds = new Rectangle(26, 192, 530, 40), ForeColor = Muted };
    rbLan = new RadioButton { Text = "Home network only (no internet play)", Bounds = new Rectangle(4, 232, 540, 26) };
    var more = new LinkLabel { Text = "What is port forwarding?", Bounds = new Rectangle(4, 262, 300, 22), LinkColor = Accent };
    more.LinkClicked += (s, e) => Process.Start("https://portforward.com/how-to-port-forward/");
    var noipIn = new Label { Text = "Have a No-IP hostname (e.g. myserver.ddns.net)? Enter it in BSSU after installing.", Bounds = new Rectangle(0, 36, 530, 22), ForeColor = Muted }; fwdPanel.Controls.Add(noipIn);
    foreach (Control c in new Control[] { rbFwd, fwdPanel, rbPlayit, pl, rbLan, more }) p.Controls.Add(c);
    EventHandler sync = (s, e) => { fwdPanel.Enabled = rbFwd.Checked; if (cbFirewall != null) cbFirewall.Visible = rbFwd.Checked; };
    rbFwd.CheckedChanged += sync; rbPlayit.CheckedChanged += sync; rbLan.CheckedChanged += sync;
  }

  void BuildOptions(Panel p) {
    cbStartup = new CheckBox { Text = "Start the hub when I log in to Windows (servers with \"Start on boot\" start too)", Bounds = new Rectangle(4, 0, 560, 28), Checked = true };
    cbShortcuts = new CheckBox { Text = "Desktop and Start menu shortcuts", Bounds = new Rectangle(4, 34, 560, 28), Checked = true };
    cbFirewall = new CheckBox { Text = "Allow my forwarded ports through Windows Firewall (Windows will ask for permission)", Bounds = new Rectangle(4, 68, 560, 28), Checked = true };
    foreach (Control c in new Control[] { cbStartup, cbShortcuts, cbFirewall }) p.Controls.Add(c);
    Text_(p, "Tip: to pin it to your taskbar, right-click the BSSU shortcut → Pin to taskbar.", 120, 40, true);
  }

  void BuildProgress(Panel p) {
    bar = new ProgressBar { Bounds = new Rectangle(0, 40, 564, 22) }; p.Controls.Add(bar);
    status = Text_(p, "", 72, 48, true);
  }

  void BuildDone(Panel p) {
    doneText = Text_(p, "Everything is installed. Open the hub, pick a game and click \"New server\".", 0, 40);
    cbLaunch = new CheckBox { Text = "Open BSSU now", Bounds = new Rectangle(4, 50, 560, 28), Checked = true }; p.Controls.Add(cbLaunch);
  }

  // Shown instead of the full setup when BSSU is already there.
  void BuildUpdate(Panel p) {
    updText = Text_(p, "", 0, 190);
    var other = new LinkLabel { Text = "Install a separate copy somewhere else instead", Bounds = new Rectangle(0, 200, 400, 22), LinkColor = Accent };
    other.LinkClicked += (s, e) => { updating = false; dirBox.Text = ""; Show(0); }; p.Controls.Add(other);
  }
  void ShowUpdate(string dir) {
    updating = true; dirBox.Text = dir;
    updText.Text = "BSSU is already installed in:\n" + dir + "\n\nClick Update to get the new version. Your servers, worlds, mods, backups, ports and theme all stay exactly as they are.\n\nServers that are running get saved, stopped, and started again when it's done.";
    Show(5);
  }
  void StartUpdate() {
    string dir = dirBox.Text;
    if (Installer.ServersIn(dir, "installing").Count > 0 && MessageBox.Show(this, "A server is still downloading or installing. Updating now interrupts it (you can click Install / Update on it again afterwards).\n\nUpdate anyway?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
    if (Installer.InstalledIsNewer(dir) && MessageBox.Show(this, "The BSSU you have is newer than this installer. Go back to the older version?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
    Show(3);
    var t = new Thread(() => {
      try {
        Installer.Update(dir, true, (pct, s) => BeginInvoke((Action)(() => { bar.Value = Math.Min(100, pct); status.Text = s; })));
        BeginInvoke((Action)(() => { doneText.Text = "BSSU is up to date. Your servers and settings are just as you left them."; Show(4); }));
      } catch (Exception ex) {
        BeginInvoke((Action)(() => { MessageBox.Show(this, "Update failed: " + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); Show(5); }));
      }
    }) { IsBackground = true };
    t.Start();
  }

  static readonly string[] Titles = { "Install Brody's Server Setter Upper", "How will friends join?", "Options", "Installing…", "All done!", "Update Brody's Server Setter Upper" };
  static readonly string[] Subs = { "Host servers for ten games from one app.", "You can change this later in the hub (Hub settings → Network).", "", "This takes a few seconds.", "", "" };

  void Show(int i) {
    page = i;
    for (int j = 0; j < pages.Length; j++) pages[j].Visible = j == i;
    title.Text = i == 3 && updating ? "Updating…" : Titles[i]; subtitle.Text = i == 3 && updating ? "Running servers are saved first, which can take a minute." : Subs[i];
    back.Visible = i > 0 && i < 3; cancel.Visible = i < 3 || i == 5; next.Enabled = i != 3;
    next.Text = i == 2 ? "Install" : i == 4 ? "Finish" : i == 5 ? "Update" : "Next";
    if (i == 2) cbFirewall.Visible = rbFwd.Checked;
  }

  void Next() {
    if (page == 5) StartUpdate();
    else if (page == 0) {
      try { var d = Path.GetFullPath(dirBox.Text.Trim()); if (d.Length < 4) throw new Exception(); dirBox.Text = d; }
      catch { MessageBox.Show(this, "Please choose a valid folder (not a drive root).", Text); return; }
      if (Installer.IsInstall(dirBox.Text)) { ShowUpdate(dirBox.Text); return; }
      Show(1);
    } else if (page == 1) {
      if (rbFwd.Checked && Installer.ParsePorts(portBox.Text).Length != 1) { MessageBox.Show(this, "\"" + portBox.Text + "\" is not a valid port (1-65535).", Text); portBox.Focus(); return; }
      Show(2);
    } else if (page == 2) {
      var game = (Game)gameBox.SelectedItem; int port = rbFwd.Checked ? Installer.ParsePorts(portBox.Text)[0] : 0; string ports = port == 0 ? "" : port + (game.Two ? "," + (port + 1) : "");
      var o = new Options { Dir = dirBox.Text, Network = rbFwd.Checked ? "portforward" : rbPlayit.Checked ? "playit" : "lan", Ports = ports, DefaultPorts = port > 0 ? new Dictionary<string, int> { { game.Id, port } } : new Dictionary<string, int>(),
        Startup = cbStartup.Checked, Shortcuts = cbShortcuts.Checked, Firewall = rbFwd.Checked && cbFirewall.Checked };
      Show(3);
      var t = new Thread(() => {
        try {
          Installer.Install(o, (pct, s) => BeginInvoke((Action)(() => { bar.Value = Math.Min(100, pct); status.Text = s; })));
          BeginInvoke((Action)(() => Show(4)));
        } catch (Exception ex) {
          BeginInvoke((Action)(() => { MessageBox.Show(this, "Install failed: " + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); Show(2); }));
        }
      }) { IsBackground = true };
      t.Start();
    } else if (page == 4) {
      if (cbLaunch.Checked) {
        string exe = Path.Combine(dirBox.Text, "hub", "app", "BSSU.exe");
        try { Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = Path.GetDirectoryName(exe) }); } catch { }
      }
      Close();
    }
  }
}
