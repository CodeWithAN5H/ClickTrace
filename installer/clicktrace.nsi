; ClickTrace Windows setup (NSIS 3, per-user, no administrator rights)
Unicode true

; Paths in this script are relative to this file (the installer folder).
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "StrFunc.nsh"

!ifndef VERSION
  !define VERSION "1.0.0"
!endif

; Declare StrFunc macros used here.
${StrRep}

Name "ClickTrace"
Caption "ClickTrace ${VERSION} Setup"
OutFile "ClickTrace-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\ClickTrace"
InstallDirRegKey HKCU "Software\ClickTrace" "InstallDir"
RequestExecutionLevel user
ShowInstDetails show
ShowUninstDetails show
BrandingText "ClickTrace ${VERSION} · local-only browser extension"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "ClickTrace"
VIAddVersionKey "FileDescription" "ClickTrace Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "ClickTrace"
VIAddVersionKey "LegalCopyright" "ClickTrace — local-only browsing journey memory"
VIAddVersionKey "Comments" "Installs the ClickTrace extension for Microsoft Edge and Google Chrome"

!define MUI_ICON "assets\clicktrace.ico"
!define MUI_UNICON "assets\clicktrace.ico"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Install ClickTrace ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "ClickTrace is a local-first browser extension that links the pages you visit into journeys. All data stays on this PC — no account, no server, no telemetry.$\r$\n$\r$\nThis setup copies the extension for Microsoft Edge and Google Chrome to a folder on this PC, creates Start Menu and desktop shortcuts, and opens a short setup guide.$\r$\n$\r$\nNo administrator rights are needed.$\r$\n$\r$\nEdge and Chrome require one manual, one-time 'Load unpacked' step after installation. The guide shows exactly how."

!define MUI_DIRECTORYPAGE_TEXT_TOP "Choose where ClickTrace stores its extension files. Keep this folder in place — the browser loads the extension from it, and the extension ID is tied to the folder path."

!define MUI_FINISHPAGE_TITLE "ClickTrace is installed"
!define MUI_FINISHPAGE_TEXT "The extension files are in place.$\r$\n$\r$\nThe setup guide opens next. It shows how to load ClickTrace in Edge or Chrome (one-time, about 20 seconds), and how to open the explorer.$\r$\n$\r$\nClick Finish to continue."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Open the ClickTrace setup guide"
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchGuide

!define MUI_UNCONFIRMPAGE_TEXT_TOP "Uninstall ClickTrace"
!define MUI_UNCONFIRMPAGE_TEXT_LOCATION ""

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Var EXT_ID
Var EXPLORER_URL
Var EXT_PATH_ESC
Var BROWSER_EXE

Function LaunchGuide
  IfSilent guideDone
  ExecShell "open" "$INSTDIR\guide.html"
  guideDone:
FunctionEnd

Section "ClickTrace" SecMain
  SectionIn RO
  SetShellVarContext current
  SetDetailsPrint both

  ; Remove previous installed files so no stale hashed assets remain.
  RMDir /r "$INSTDIR\extension"
  RMDir /r "$INSTDIR\docs"
  RMDir /r "$INSTDIR\tools"
  Delete "$INSTDIR\guide.html"
  Delete "$INSTDIR\launch.cmd"
  Delete "$INSTDIR\install-info.js"
  Delete "$INSTDIR\clicktrace.ico"
  Delete "$INSTDIR\Uninstall.exe"

  ; --- Extension files ------------------------------------------------------
  DetailPrint "Copying extension files..."
  SetOutPath "$INSTDIR\extension"
  File /r "..\dist\*.*"

  ; --- Documentation --------------------------------------------------------
  DetailPrint "Copying documentation..."
  SetOutPath "$INSTDIR\docs"
  File "..\README.md"
  File "..\docs\PRIVACY.md"
  File "..\docs\LIMITATIONS.md"
  File "..\docs\TESTING.md"
  File "..\docs\ARCHITECTURE.md"

  ; --- Helper files ---------------------------------------------------------
  SetOutPath "$INSTDIR\tools"
  File "tools\extension-id.ps1"

  SetOutPath "$INSTDIR"
  File "guide.html"
  File "assets\clicktrace.ico"

  ; --- Compute the Chromium unpacked-extension ID for the install path ------
  DetailPrint "Computing the local extension ID..."
  nsExec::ExecToStack 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\tools\extension-id.ps1" "$INSTDIR\extension"'
  Pop $0
  Pop $EXT_ID
  ${StrRep} $EXT_ID "$EXT_ID" "$\r" ""
  ${StrRep} $EXT_ID "$EXT_ID" "$\n" ""
  ${StrRep} $EXT_ID "$EXT_ID" " " ""
  StrLen $0 $EXT_ID
  ${If} $0 != 32
    StrCpy $EXT_ID ""
  ${EndIf}

  ${If} $EXT_ID == ""
    StrCpy $EXPLORER_URL ""
    DetailPrint "Note: the extension ID could not be computed. The launcher will open the guide instead."
  ${Else}
    StrCpy $EXPLORER_URL "chrome-extension://$EXT_ID/explorer.html"
    DetailPrint "Extension ID: $EXT_ID"
  ${EndIf}

  ; --- Guide data file (read by guide.html) ---------------------------------
  ${StrRep} $EXT_PATH_ESC "$INSTDIR\extension" "\" "\\"
  FileOpen $0 "$INSTDIR\install-info.js" w
  FileWrite $0 "window.CLICKTRACE_INFO = {$\r$\n"
  FileWrite $0 '  extensionPath: "$EXT_PATH_ESC",$\r$\n'
  FileWrite $0 '  extensionId: "$EXT_ID",$\r$\n'
  FileWrite $0 '  explorerUrl: "$EXPLORER_URL",$\r$\n'
  FileWrite $0 '  version: "${VERSION}"$\r$\n'
  FileWrite $0 "};$\r$\n"
  FileClose $0

  ; --- Explorer launcher (browser-independent fallback) ---------------------
  FileOpen $0 "$INSTDIR\launch.cmd" w
  FileWrite $0 "@echo off$\r$\n"
  FileWrite $0 "setlocal$\r$\n"
  FileWrite $0 'set "CT_URL=$EXPLORER_URL"$\r$\n'
  FileWrite $0 'if "%CT_URL%"=="" goto guide$\r$\n'
  FileWrite $0 'set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"$\r$\n'
  FileWrite $0 'if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"$\r$\n'
  FileWrite $0 'if exist "%EDGE%" ( start "" "%EDGE%" "%CT_URL%" & exit /b 0 )$\r$\n'
  FileWrite $0 'set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"$\r$\n'
  FileWrite $0 'if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"$\r$\n'
  FileWrite $0 'if not exist "%CHROME%" set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"$\r$\n'
  FileWrite $0 'if exist "%CHROME%" ( start "" "%CHROME%" "%CT_URL%" & exit /b 0 )$\r$\n'
  FileWrite $0 ':guide$\r$\n'
  FileWrite $0 'start "" "%~dp0guide.html"$\r$\n'
  FileWrite $0 "exit /b 0$\r$\n"
  FileClose $0

  ; --- Shortcuts -------------------------------------------------------------
  DetailPrint "Creating shortcuts..."
  StrCpy $BROWSER_EXE ""
  ${If} ${FileExists} "$PROGRAMFILES64\Microsoft\Edge\Application\msedge.exe"
    StrCpy $BROWSER_EXE "$PROGRAMFILES64\Microsoft\Edge\Application\msedge.exe"
  ${ElseIf} ${FileExists} "$PROGRAMFILES32\Microsoft\Edge\Application\msedge.exe"
    StrCpy $BROWSER_EXE "$PROGRAMFILES32\Microsoft\Edge\Application\msedge.exe"
  ${ElseIf} ${FileExists} "$PROGRAMFILES64\Google\Chrome\Application\chrome.exe"
    StrCpy $BROWSER_EXE "$PROGRAMFILES64\Google\Chrome\Application\chrome.exe"
  ${ElseIf} ${FileExists} "$PROGRAMFILES32\Google\Chrome\Application\chrome.exe"
    StrCpy $BROWSER_EXE "$PROGRAMFILES32\Google\Chrome\Application\chrome.exe"
  ${ElseIf} ${FileExists} "$LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
    StrCpy $BROWSER_EXE "$LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ${EndIf}

  CreateDirectory "$SMPROGRAMS\ClickTrace"
  ${If} $BROWSER_EXE == ""
    DetailPrint "No Edge or Chrome found; the explorer shortcut will use launch.cmd."
  ${EndIf}

  ; Desktop shortcut opens the guide (which contains the one-time load steps).
  Delete "$DESKTOP\ClickTrace.lnk"
  CreateShortCut "$DESKTOP\ClickTrace.lnk" "$INSTDIR\guide.html" "" "$INSTDIR\clicktrace.ico" 0
  CreateShortCut "$SMPROGRAMS\ClickTrace\ClickTrace Guide.lnk" "$INSTDIR\guide.html" "" "$INSTDIR\clicktrace.ico" 0

  ${If} $BROWSER_EXE != ""
  ${AndIf} $EXPLORER_URL != ""
    CreateShortCut "$SMPROGRAMS\ClickTrace\ClickTrace Explorer.lnk" "$BROWSER_EXE" "$EXPLORER_URL" "$INSTDIR\clicktrace.ico" 0
  ${Else}
    CreateShortCut "$SMPROGRAMS\ClickTrace\ClickTrace Explorer.lnk" "$INSTDIR\launch.cmd" "" "$INSTDIR\clicktrace.ico" 0
  ${EndIf}

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\ClickTrace\Uninstall ClickTrace.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\clicktrace.ico" 0

  ; --- Registry (per-user, uninstall entry) ----------------------------------
  WriteRegStr HKCU "Software\ClickTrace" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\ClickTrace" "ExtensionId" "$EXT_ID"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "DisplayName" "ClickTrace"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "Publisher" "ClickTrace"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "DisplayIcon" "$INSTDIR\clicktrace.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace" "EstimatedSize" $0

  DetailPrint "Installation complete."
SectionEnd

Section "Uninstall"
  SetShellVarContext current

  Delete "$DESKTOP\ClickTrace.lnk"
  RMDir /r "$SMPROGRAMS\ClickTrace"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClickTrace"
  DeleteRegKey HKCU "Software\ClickTrace"

  ; Remove installed files. Browser data (IndexedDB inside the browser profile)
  ; is intentionally left untouched.
  RMDir /r "$INSTDIR\extension"
  RMDir /r "$INSTDIR\docs"
  RMDir /r "$INSTDIR\tools"
  Delete "$INSTDIR\guide.html"
  Delete "$INSTDIR\launch.cmd"
  Delete "$INSTDIR\install-info.js"
  Delete "$INSTDIR\clicktrace.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
