' Starts Brody's Server Setter Upper (BSSU) (node server.js) with no console window.
' Used by the Windows Startup shortcut and by the desktop app if the hub isn't running.
' Uses the bundled Node.js in ..\tools\node if present (installs made by Setup), otherwise the system Node.js.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(dir)
node = root & "\tools\node\node.exe"
If Not fso.FileExists(node) Then node = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(node) Then node = "node.exe"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
extra = ""
For Each a In WScript.Arguments: extra = extra & " " & a: Next
sh.Run """" & node & """ """ & dir & "\server.js""" & extra, 0, False
