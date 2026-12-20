// Palworld Panel launcher: makes sure the panel (and server) is running, then opens the panel in its own window.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Palworld Server Panel")]
[assembly: System.Reflection.AssemblyProduct("Palworld Server Panel")]

static class Program
{
    const string Url = "http://localhost:8765/";

    static bool PanelUp()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:8765/api/config");
            req.Proxy = null;
            req.Timeout = 1500;
            using (var res = (HttpWebResponse)req.GetResponse()) return res.StatusCode == HttpStatusCode.OK;
        }
        catch { return false; }
    }

    [STAThread]
    static void Main()
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;           // E:\PalworldServer\
        string panel = Path.Combine(root, "panel");

        if (!PanelUp())
        {
            string vbs = Path.Combine(panel, "start-panel.vbs");
            if (!File.Exists(vbs))
            {
                MessageBox.Show("Could not find " + vbs, "Palworld Server Panel", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            Process.Start(new ProcessStartInfo("wscript.exe", "\"" + vbs + "\"") { WorkingDirectory = panel, UseShellExecute = false, CreateNoWindow = true });
            bool up = false;
            for (int i = 0; i < 40 && !up; i++) { Thread.Sleep(500); up = PanelUp(); }
            if (!up)
            {
                MessageBox.Show("The panel didn't start. See " + Path.Combine(panel, "data", "panel.log"), "Palworld Server Panel", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
        }

        string[] edges = {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) + @"\Microsoft\Edge\Application\msedge.exe",
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) + @"\Microsoft\Edge\Application\msedge.exe",
        };
        foreach (var edge in edges)
        {
            if (!File.Exists(edge)) continue;
            string profile = Path.Combine(panel, "data", "window-profile");
            try
            {
                Process.Start(new ProcessStartInfo(edge, "--app=" + Url + " --user-data-dir=\"" + profile + "\" --window-size=1300,880 --no-first-run --no-default-browser-check") { WorkingDirectory = panel });
                return;
            }
            catch { /* try the next option */ }
        }
        try { Process.Start(Url); } // fall back to the default browser
        catch (Exception e) { MessageBox.Show("Open " + Url + " in your browser.\n\n" + e.Message, "Palworld Server Panel"); }
    }
}
