; VaultAudio's installer. It goes in Program Files and asks for administrator, because the sound driver needs that.
; VB-CABLE's own package is included unchanged (it's donationware by VB-Audio, see the page about it below).
; makensis -DVERSION=0.1.0 -DEXE=...\VaultAudio.exe -DCABLE=...\vb-cable -DOUTFILE=... vaultaudio.nsi

Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"

!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\VaultAudio"
Name "VaultAudio"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\VaultAudio"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
BrandingText "VaultAudio ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "VaultAudio"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "VaultAudio Setup"
VIAddVersionKey "LegalCopyright" "Lelon"

!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"
!define MUI_WELCOMEPAGE_TITLE "Welcome to VaultAudio"
!define MUI_WELCOMEPAGE_TEXT "VaultAudio cleans up your voice, adds effects and gives every app its own volume.$\r$\n$\r$\nIt comes with VB-CABLE, a sound driver made by VB-Audio (www.vb-cable.com). VB-CABLE is donationware: free to use, and if you like it you can support VB-Audio on their website.$\r$\n$\r$\nWindows may ask if you trust the driver from VB-Audio. Say yes to that."
!define MUI_FINISHPAGE_TITLE "All done"
!define MUI_FINISHPAGE_TEXT "Pick VaultAudio Mic as your microphone in Discord and OBS. VaultAudio shows you how when it opens."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Open VaultAudio"
!define MUI_FINISHPAGE_RUN_FUNCTION Open
!define MUI_FINISHPAGE_LINK "Support VB-Audio, who made VB-CABLE"
!define MUI_FINISHPAGE_LINK_LOCATION "https://vb-audio.com/Cable/"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; (Explorer opens it as you, not as administrator.)
Function Open
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\VaultAudio.exe"'
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "VaultAudio needs 64-bit Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
FunctionEnd

Function un.onInit
  SetRegView 64
FunctionEnd

Section
  nsExec::Exec 'taskkill /IM VaultAudio.exe /F'
  Pop $0
  Sleep 500
  SetOutPath "$INSTDIR"
  File "/oname=VaultAudio.exe" "${EXE}"
  File "THIRD-PARTY.txt"
  SetOutPath "$INSTDIR\vb-cable"
  File /r "${CABLE}\*.*"
  SetOutPath "$INSTDIR"
  SetShellVarContext current
  CreateShortcut "$SMPROGRAMS\VaultAudio.lnk" "$INSTDIR\VaultAudio.exe"
  CreateShortcut "$DESKTOP\VaultAudio.lnk" "$INSTDIR\VaultAudio.exe"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKLM "${KEY}" "DisplayName" "VaultAudio"
  WriteRegStr HKLM "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${KEY}" "Publisher" "Lelon"
  WriteRegStr HKLM "${KEY}" "DisplayIcon" "$INSTDIR\VaultAudio.exe"
  WriteRegStr HKLM "${KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKLM "${KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKLM "${KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKLM "${KEY}" "EstimatedSize" $0

  DetailPrint "Installing the sound driver from VB-Audio..."
  ExecWait '"$INSTDIR\VaultAudio.exe" --cable install' $0
  ${If} $0 == 3
    MessageBox MB_OK|MB_ICONINFORMATION "Windows needs a restart to finish the sound driver. VaultAudio works after that." /SD IDOK
  ${ElseIf} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "The sound driver didn't install (code $0). You can try again in VaultAudio under Settings, Driver." /SD IDOK
  ${EndIf}
SectionEnd

Section Uninstall
  nsExec::Exec 'taskkill /IM VaultAudio.exe /F'
  Pop $0
  Sleep 500
  MessageBox MB_YESNO|MB_ICONQUESTION "Remove the VB-CABLE sound driver too? Say no if another program uses it." /SD IDNO IDNO keep
    ExecWait '"$INSTDIR\VaultAudio.exe" --cable remove' $0
  keep:
  SetShellVarContext current
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VaultAudio"
  Delete "$SMPROGRAMS\VaultAudio.lnk"
  Delete "$DESKTOP\VaultAudio.lnk"
  RMDir /r "$INSTDIR\vb-cable"
  Delete "$INSTDIR\VaultAudio.exe"
  Delete "$INSTDIR\THIRD-PARTY.txt"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKLM "${KEY}"
SectionEnd
