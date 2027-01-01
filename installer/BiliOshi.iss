; BiliOshi Windows per-user installer script (Inno Setup 6).
; Build with: powershell -ExecutionPolicy Bypass -File .\installer\build_installer.ps1
; Optional Authenticode signing: pass /DSignToolName=<name> (configured via ISCC /S<name>=...).

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

#ifndef SourceExe
  #define SourceExe "..\dist\onefile\BiliOshi.exe"
#endif

#ifndef SourceDir
  #define SourceDir "..\dist\onefile"
#endif

#ifndef OutputDir
  #define OutputDir "..\dist\installer"
#endif

#define AppName "BiliOshi"
#define AppDisplayName "ビリ推し BiliOshi"
#define AppPublisher "BiliOshi Contributors"
#define AppURL "https://github.com/craig9re5/BiliOshi"
#define AppExeName "BiliOshi.exe"
#define AppId "{{8D74C32B-4E15-4D9A-9D8E-3B61C7F42A10}"

[Setup]
AppId={#AppId}
AppName={#AppDisplayName}
AppVersion={#AppVersion}
AppVerName={#AppDisplayName} v{#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}/issues
AppUpdatesURL={#AppURL}/releases
DefaultDirName={localappdata}\Programs\BiliOshi
DefaultGroupName={#AppDisplayName}
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=BiliOshi-Setup-{#AppVersion}-x64
SetupIconFile=..\assets\bilioshi.ico
UninstallDisplayIcon={app}\{#AppExeName}
UninstallDisplayName={#AppDisplayName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no
#ifdef SignToolName
SignTool={#SignToolName}
SignedUninstaller=yes
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
english.LaunchAfterInstall=Launch {#AppDisplayName}
english.CreateDesktopIcon=Create a &desktop shortcut
english.RemoveDataPrompt=Do you also want to delete local settings, saved credentials, and history data?%n%nChoose "No" to keep your data for future reinstalls.
english.RemoveTaskError=Unable to stop the running BiliOshi process automatically. Please exit BiliOshi from the system tray and try again.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "{#SourceExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\build-info.json"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\THIRD_PARTY_LICENSES.md"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist

[Icons]
Name: "{group}\{#AppDisplayName}"; Filename: "{app}\{#AppExeName}"; WorkingDir: "{app}"
Name: "{userdesktop}\{#AppDisplayName}"; Filename: "{app}\{#AppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchAfterInstall}"; Flags: nowait postinstall skipifsilent

[Code]
function StopRunningBiliOshi(): Boolean;
var
  ExePath: string;
  ResultCode: Integer;
  Attempt: Integer;
  StillRunning: Boolean;
begin
  Result := True;
  ExePath := ExpandConstant('{app}\{#AppExeName}');
  if not FileExists(ExePath) then
    Exit;

  Exec(ExePath, '--command exit', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);

  for Attempt := 1 to 20 do
  begin
    StillRunning := Exec(
      ExpandConstant('{sys}\cmd.exe'),
      '/c tasklist /FI "IMAGENAME eq {#AppExeName}" /NH | find /I "{#AppExeName}" >nul',
      '',
      SW_HIDE,
      ewWaitUntilTerminated,
      ResultCode
    ) and (ResultCode = 0);
    if not StillRunning then
      Exit;
    Sleep(500);
  end;

  Result := False;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not StopRunningBiliOshi() then
    Result := CustomMessage('RemoveTaskError');
end;

function InitializeUninstall(): Boolean;
begin
  Result := StopRunningBiliOshi();
  if not Result then
    MsgBox(CustomMessage('RemoveTaskError'), mbError, MB_OK);
end;

procedure RemoveAutostartEntry();
var
  ResultCode: Integer;
begin
  RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'BiliOshi');
  Exec(
    ExpandConstant('{sys}\schtasks.exe'),
    '/Delete /TN "BiliOshi" /F',
    '',
    SW_HIDE,
    ewWaitUntilTerminated,
    ResultCode
  );
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: string;
  LegacyDir: string;
begin
  if CurUninstallStep = usUninstall then
  begin
    RemoveAutostartEntry();
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{localappdata}\BiliOshi');
    LegacyDir := ExpandConstant('{localappdata}\LiveSupport');
    if (DirExists(DataDir) or DirExists(LegacyDir)) and (not UninstallSilent) then
    begin
      if MsgBox(CustomMessage('RemoveDataPrompt'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      begin
        if DirExists(DataDir) then
          DelTree(DataDir, True, True, True);
        if DirExists(LegacyDir) then
          DelTree(LegacyDir, True, True, True);
      end;
    end;
  end;
end;
