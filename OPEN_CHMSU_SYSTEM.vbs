Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)

' Check if server is already listening on port 4000
Function IsServerUp()
  On Error Resume Next
  Set http = CreateObject("MSXML2.XMLHTTP")
  http.Open "GET", "http://127.0.0.1:4000/api/health", False
  http.Send
  If Err.Number = 0 And http.Status = 200 Then
    IsServerUp = True
  Else
    IsServerUp = False
  End If
  On Error GoTo 0
End Function

If Not IsServerUp() Then
  shell.CurrentDirectory = appDir
  ' Start Node server completely hidden in the background (stays alive even if IDE closes)
  shell.Run "cmd /c cd /d """ & appDir & """ && node server\index.js", 0, False
  ' Wait up to 8 seconds for server to become ready
  For i = 1 To 16
    WScript.Sleep 500
    If IsServerUp() Then Exit For
  Next
End If

' Open the system in your default web browser
shell.Run "http://localhost:4000", 1, False
