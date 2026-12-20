// Brody's Server Setter Upper (BSSU) desktop app: makes sure the hub (Node.js) is running, then shows the panel in its own window (WebView2).
// Closing the window does NOT stop your servers; the hub keeps running in the background.
// Build: see ..\..\HANDOFF.md ("Rebuilding the app").
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("Brody's Server Setter Upper")]
[assembly: System.Reflection.AssemblyProduct("BSSU")]

static class Program
{
    const string Url = "http://localhost:8765/";
    static string AppDir = AppDomain.CurrentDomain.BaseDirectory;           // E:\GameServers\hub\app\
    static string HubDir = Path.GetFullPath(Path.Combine(AppDir, ".."));    // E:\GameServers\hub\

    static bool HubUp()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:8765/api/hub");
            req.Proxy = null; req.Timeout = 1500;
            using (var res = (HttpWebResponse)req.GetResponse()) return res.StatusCode == HttpStatusCode.OK;
        }
        catch { return false; }
    }

    static bool EnsureHub()
    {
        if (HubUp()) return true;
        string vbs = Path.Combine(HubDir, "start-hub.vbs");
        Process.Start(new ProcessStartInfo("wscript.exe", "\"" + vbs + "\"") { WorkingDirectory = HubDir, UseShellExecute = false, CreateNoWindow = true });
        for (int i = 0; i < 60; i++) { Thread.Sleep(500); if (HubUp()) return true; }
        return false;
    }

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        // One window only: if the app is already open, just exit (Windows brings the existing one forward via the taskbar).
        bool created;
        using (var mutex = new Mutex(true, "BSSUApp", out created))
        {
            if (!created) return;
            Application.Run(new HubForm());
        }
    }

    // Startup screen: logo, name and a moving bar, shown until the page says it's ready. Uses the colours of the last used theme.
    class Splash : Panel
    {
        public string Status = "Starting…";
        public Color Accent = Color.FromArgb(79, 179, 255);
        Image logo; float pos = 0;
        System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        public Splash()
        {
            DoubleBuffered = true; ResizeRedraw = true; Dock = DockStyle.Fill;
            try { logo = Image.FromFile(Path.Combine(HubDir, "public", "brand.png")); } catch { }
            timer.Interval = 16; timer.Tick += (s, e) => { pos = (pos + 0.012f) % 1f; Invalidate(BarArea()); }; timer.Start();
        }
        protected override void Dispose(bool d) { if (d) { timer.Dispose(); if (logo != null) logo.Dispose(); } base.Dispose(d); }
        int Top0() { return Math.Max(20, (Height - 300) / 2); }
        Rectangle BarArea() { return new Rectangle((Width - 220) / 2, Top0() + 262, 220, 4); }
        public void Say(string s) { Status = s; Invalidate(); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics; g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            int top = Top0(); Color soft = Color.FromArgb(150, ForeColor);
            if (logo != null) g.DrawImage(logo, new Rectangle((Width - 144) / 2, top, 144, 144));
            using (var big = new Font("Segoe UI Semibold", 17f)) TextRenderer.DrawText(g, "Brody's Server Setter Upper", big, new Rectangle(0, top + 162, Width, 36), ForeColor, TextFormatFlags.HorizontalCenter);
            using (var small = new Font("Segoe UI", 10f)) using (var b = new SolidBrush(soft)) using (var f = new StringFormat { Alignment = StringAlignment.Center }) g.DrawString(Status, small, b, new RectangleF(0, top + 208, Width, 26), f);
            var r = BarArea(); g.SetClip(r);
            using (var track = new SolidBrush(Color.FromArgb(40, ForeColor))) g.FillRectangle(track, r);
            using (var fill = new SolidBrush(Accent)) g.FillRectangle(fill, r.X - 80 + (int)(pos * (r.Width + 80)), r.Y, 80, r.Height);
        }
    }

    class HubForm : Form
    {
        WebView2 web = new WebView2();
        Splash splash = new Splash();
        string lastUrl = Url;
        Stopwatch shown = Stopwatch.StartNew();
        static string ThemeFile { get { return Path.Combine(HubDir, "data", "app-theme.txt"); } }
        async void HideSplash()
        {
            if (splash == null) return;
            var s = splash; splash = null;
            int left = 1200 - (int)shown.ElapsedMilliseconds; if (left > 0) await Task.Delay(left); // long enough to see it
            if (IsDisposed) return;
            Controls.Remove(s); s.Dispose(); web.Focus();
        }

        // Title bar colours. 20 = dark title bar, 35 = background, 36 = text (35/36 need Windows 11; older Windows ignores them).
        [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
        Color barBack = Color.FromArgb(22, 26, 32), barText = Color.FromArgb(231, 234, 239);
        void PaintTitleBar()
        {
            try
            {
                int dark = barBack.GetBrightness() < 0.5f ? 1 : 0, back = ColorTranslator.ToWin32(barBack), text = ColorTranslator.ToWin32(barText);
                DwmSetWindowAttribute(Handle, 20, ref dark, 4);
                DwmSetWindowAttribute(Handle, 35, ref back, 4);
                DwmSetWindowAttribute(Handle, 36, ref text, 4);
            }
            catch { }
        }
        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); PaintTitleBar(); }
        // The page sends "titlebar:#rrggbb:#rrggbb" (background, text) whenever the theme changes.
        void OnPageMessage(object s, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                if (!e.Source.StartsWith("http://localhost:8765/") && !e.Source.StartsWith("http://127.0.0.1:8765/")) return;
                string msg = e.TryGetWebMessageAsString();
                if (msg == "ready") { HideSplash(); return; }
                string[] p = msg.Split(':');
                if (p.Length == 4 && p[0] == "splash") { ColorTranslator.FromHtml(p[1]); ColorTranslator.FromHtml(p[2]); ColorTranslator.FromHtml(p[3]); File.WriteAllText(ThemeFile, p[1] + ":" + p[2] + ":" + p[3]); return; }
                if (p.Length != 3 || p[0] != "titlebar") return;
                barBack = ColorTranslator.FromHtml(p[1]); barText = ColorTranslator.FromHtml(p[2]); PaintTitleBar();
            }
            catch { }
        }
        public HubForm()
        {
            Text = "Brody's Server Setter Upper";
            Width = 1360; Height = 900; StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(14, 17, 21);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            splash.ForeColor = barText;
            try { string[] t = File.ReadAllText(ThemeFile).Trim().Split(':'); BackColor = ColorTranslator.FromHtml(t[0]); splash.ForeColor = ColorTranslator.FromHtml(t[1]); splash.Accent = ColorTranslator.FromHtml(t[2]); barBack = BackColor; barText = splash.ForeColor; } catch { }
            splash.BackColor = BackColor; web.DefaultBackgroundColor = BackColor;
            web.Dock = DockStyle.Fill;
            Controls.Add(web); Controls.Add(splash); splash.BringToFront();
            Load += async (s, e) => await Init();
        }
        async Task Init()
        {
            if (!await Task.Run(() => EnsureHub()))
            {
                MessageBox.Show(this, "The hub didn't start. See " + Path.Combine(HubDir, "data", "hub.log"), "BSSU", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close(); return;
            }
            if (splash != null) splash.Say("Loading your servers…");
            try
            {
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(HubDir, "data", "webview2"));
                await web.EnsureCoreWebView2Async(env);
                web.CoreWebView2.Settings.AreDevToolsEnabled = true;
                web.CoreWebView2.Settings.IsStatusBarEnabled = false;
                // External links (mod pages, EULA, CurseForge console) open in the normal browser.
                web.CoreWebView2.NewWindowRequested += (s, e) => { e.Handled = true; Process.Start(e.Uri); };
                web.CoreWebView2.NavigationStarting += (s, e) =>
                {
                    if (!e.Uri.StartsWith("http://localhost:8765") && !e.Uri.StartsWith("http://127.0.0.1:8765")) { e.Cancel = true; Process.Start(e.Uri); } else lastUrl = e.Uri;
                };
                // While BSSU restarts the page can't load. Keep quiet and try again instead of showing the browser's "can't reach this page".
                web.CoreWebView2.Settings.IsBuiltInErrorPageEnabled = false;
                web.CoreWebView2.NavigationCompleted += async (s, e) =>
                {
                    if (e.IsSuccess || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                    string again = lastUrl;
                    await Task.Run(() => { for (int i = 0; i < 40 && !HubUp(); i++) Thread.Sleep(500); EnsureHub(); });
                    if (!IsDisposed) web.CoreWebView2.Navigate(again);
                };
                web.CoreWebView2.WebMessageReceived += OnPageMessage;
                web.Source = new Uri(Url);
                await Task.Delay(15000); HideSplash(); // never get stuck on the startup screen
            }
            catch (Exception ex)
            {
                // WebView2 runtime missing or broken: fall back to the default browser.
                Process.Start(Url);
                MessageBox.Show("Opened the hub in your browser instead (" + ex.Message + ")", "BSSU");
                Close();
            }
        }
    }
}
