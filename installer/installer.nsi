; VaultHub installer (built with NSIS). The app was called Lelons Converter before 1.30.0,
; and Ultimate Recording from 1.30.0 to 2.2.0.
; Installs just for the current user, so it never asks for admin rights.

Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

; The same file makes both installers: with -DSERVER it's VaultServer's (the app for a server PC).
!ifdef SERVER
  !define APP_NAME "VaultServer"
  !define APP_MAIN "server_main.py"
  !define APP_ICON "server.ico"
  !define APP_ABOUT "Turns this PC into your server, for shared files and game servers you reach from VaultHub."
!else
  !define APP_NAME "VaultHub"
  !define APP_MAIN "main.py"
  !define APP_ICON "icon.ico"
  !define APP_ABOUT "Turn YouTube links into MP3 or MP4, convert files and pictures, and share sounds with friends."
!endif
!define OLD_NAME "Lelons Converter"  ; its name before 1.30.0
!define OLD_NAME2 "Ultimate Recording"  ; its name from 1.30.0 to 2.2.0
!ifndef APP_VERSION
  !define APP_VERSION "0.0.0"  ; build.sh passes the real one from src/version.py
!endif
; (The same key as before the rename, so Windows lists one app with the new name.)
!ifdef SERVER
  !define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\VaultServer"
!else
  !define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LelonsConverter"
!endif
!define APP_PUBLISHER "Lelon"
; STAGE is passed in by build.sh: the folder holding app\ and runtime\.

; The app starts with "VaultHub.exe": Python's own pythonw.exe with
; the app's name and icon (see build.sh), so Windows shows it as the app.
; -E and -s keep any Python the user installed themselves from interfering.
!define RUN_EXE "$INSTDIR\runtime\${APP_NAME}.exe"
!define RUN_ARGS '-E -s "$INSTDIR\app\${APP_MAIN}"'
!define RUN_ICON "$INSTDIR\app\${APP_ICON}"

Name "${APP_NAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APP_NAME} ${APP_VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow

; Version details shown in the file's Properties window.
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "FileDescription" "${APP_NAME} Setup"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "LegalCopyright" "${APP_PUBLISHER}"

!define MUI_ICON "../assets/${APP_ICON}"
!define MUI_UNICON "../assets/${APP_ICON}"
!define MUI_ABORTWARNING
; Clean look: our own dark art on the side and top, no long file list.
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_WELCOMEPAGE_TITLE "Welcome to ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "${APP_ABOUT}$\r$\n$\r$\nClick Next to install it."
!define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "All done"
!define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "${APP_NAME} is installed."
!define MUI_FINISHPAGE_TITLE "${APP_NAME} is ready"
!define MUI_FINISHPAGE_TEXT "You can find it on your desktop and in the Start menu."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION OpenApp
!define MUI_FINISHPAGE_RUN_TEXT "Open ${APP_NAME} now"

!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipWelcomeWhenUpdating
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_HEADER_TEXT "Installing ${APP_NAME}"
!define MUI_PAGE_HEADER_SUBTEXT "This only takes a moment."
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function OpenApp
  Exec '"${RUN_EXE}" ${RUN_ARGS}'
FunctionEnd

; The app starts the installer with /update when it updates itself.
Function SkipWelcomeWhenUpdating
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/update" $1
  IfErrors +2
  Abort
FunctionEnd

; Files of a running app can't be replaced, so close the app first.
; Only programs started from this app's folder, or using a file from it
; (like WebView2Loader.dll), are closed. Never another app's ffmpeg.
; (4.0) This installer is 32-bit, so plain "powershell" was the 32-bit one, and it can't read where a
; 64-bit program runs from: VaultHub and its ffmpeg (both 64-bit) were never found, so a running
; recorder's ffmpeg.exe blocked the install. Use the 64-bit PowerShell (Sysnative) when there is one,
; and ask Windows (CIM) for each program's path, which works either way. VaultHub itself is closed
; before its ffmpeg, so it can't start a new one in between.
!macro CloseAppIn DIR
  System::Call 'kernel32::SetEnvironmentVariable(t "LELONS_DIR", t "${DIR}")'
  StrCpy $9 "powershell"
  IfFileExists "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" 0 +2
  StrCpy $9 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  nsExec::Exec `"$9" -NoProfile -ExecutionPolicy Bypass -Command "$$d = $$env:LELONS_DIR.TrimEnd('\') + '\'; $$ids = @(Get-CimInstance Win32_Process -EA 0 | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$d, 'OrdinalIgnoreCase') } | ForEach-Object { [int]$$_.ProcessId }); $$ids += @(Get-Process -EA 0 | Where-Object { try { ($$_.Path -and $$_.Path.StartsWith($$d, 'OrdinalIgnoreCase')) -or ($$_.Modules | Where-Object { $$_.FileName -and $$_.FileName.StartsWith($$d, 'OrdinalIgnoreCase') }) } catch { $$false } } | ForEach-Object { $$_.Id }); $$ps = @($$ids | Where-Object { $$_ -ne $$PID } | Sort-Object -Unique | ForEach-Object { Get-Process -Id $$_ -EA 0 }); $$ps | Where-Object { $$_.ProcessName -ne 'ffmpeg' } | Stop-Process -Force -EA 0; $$ps | Where-Object { $$_.ProcessName -eq 'ffmpeg' } | Stop-Process -Force -EA 0"`
  Pop $0
  Sleep 800
!macroend
; VaultServer first gets the time to save its game servers' worlds. $R5 is 0 when it was running.
!macro StopServer
  !ifdef SERVER
    StrCpy $R5 1
    IfFileExists "$INSTDIR\app\${APP_MAIN}" 0 stop_done
    nsExec::Exec '"$INSTDIR\runtime\python.exe" -E -s "$INSTDIR\app\${APP_MAIN}" --stop'
    Pop $R5
    stop_done:
  !endif
!macroend
!macro CloseRunningApp
  !insertmacro CloseAppIn "$INSTDIR"
!macroend

; Show one friendly line at a time instead of every file being copied.
!macro Status TEXT
  SetDetailsPrint textonly
  DetailPrint "${TEXT}"
  SetDetailsPrint none
!macroend

!macro MoveFromOld NAME ID
  StrCpy $2 "$LOCALAPPDATA\Programs\${NAME}"
  StrCmp $2 $INSTDIR old_done_${ID}
  IfFileExists "$2\*.*" 0 old_done_${ID}
  !insertmacro Status "Moving over from ${NAME}..."
  !insertmacro CloseAppIn "$2"
  StrCpy $1 0
  old_again_${ID}:
  RMDir /r "$2"
  IfFileExists "$2\*.*" 0 old_gone_${ID}
  IntOp $1 $1 + 1
  IntCmp $1 6 old_gone_${ID}
  !insertmacro CloseAppIn "$2"
  Sleep 1500
  Goto old_again_${ID}
  old_gone_${ID}:
  Delete "$DESKTOP\${NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${NAME}"
  old_done_${ID}:
!macroend

Section "Install"
  !insertmacro Status "Getting things ready..."
  !insertmacro StopServer
  !insertmacro CloseRunningApp
  !ifndef SERVER
  ; Moving from an old name: close and remove the old copy and its shortcuts. Settings, the login
  ; and history stay (they're kept in %LOCALAPPDATA%\LelonsConverter, which isn't renamed).
  !insertmacro MoveFromOld "${OLD_NAME}" a
  !insertmacro MoveFromOld "${OLD_NAME2}" b
  !endif
  ; Clear out an older version first so no stale files are left behind.
  ; If something still holds a file (an app that's slow to close), close it again and wait a bit.
  StrCpy $1 0
  clear_old:
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\runtime"
  IfFileExists "$INSTDIR\app\*.*" still_there
  IfFileExists "$INSTDIR\runtime\*.*" still_there
  Goto cleared
  still_there:
  IntOp $1 $1 + 1
  IntCmp $1 6 cleared
  !insertmacro Status "Waiting for ${APP_NAME} to close..."
  !insertmacro CloseRunningApp
  Sleep 1500
  Goto clear_old
  cleared:
  Delete "$INSTDIR\${APP_NAME}.exe"

  !insertmacro Status "Installing the app..."
  SetOutPath "$INSTDIR"
  File /r "${STAGE}/*.*"
  ; Left over from testing a fix on one PC.
  RMDir /r "$INSTDIR\pycache_backup"
  RMDir /r "$INSTDIR\pycache_backup2"

  ; Python turns its code into a faster-loading form the first time it runs
  ; it, which would make the app's first start slow. Do it now instead.
  ; (Done here rather than shipped, so the download is smaller.)
  !insertmacro Status "Getting the app ready..."
  nsExec::Exec '"$INSTDIR\runtime\python.exe" -E -s -m compileall -q -j 0 --invalidation-mode unchecked-hash "$INSTDIR\runtime\Lib" "$INSTDIR\app"'
  Pop $0
  !insertmacro Status "Adding shortcuts..."
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "${RUN_EXE}" '${RUN_ARGS}' "${RUN_ICON}"
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "${RUN_EXE}" '${RUN_ARGS}' "${RUN_ICON}"

  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "${RUN_ICON}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1

  !ifdef SERVER
  ; Updated by itself (or over a running one): it goes on by the clock, without its window.
  IfSilent 0 server_done
  StrCmp $R5 "0" server_start
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/update" $1
  IfErrors server_done
  server_start:
  Exec '"${RUN_EXE}" ${RUN_ARGS} --tray'
  server_done:
  !endif
SectionEnd

Section "Uninstall"
  !insertmacro StopServer
  !insertmacro CloseRunningApp
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_NAME}"  ; start with Windows
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
SectionEnd
