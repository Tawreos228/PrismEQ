
!include "x64.nsh"

!macro NSIS_HOOK_POSTINSTALL
  IfSilent prism_apo_done
  StrCmp $PassiveMode 1 prism_apo_done

  Push $0
  Push $1
  Push $2

  StrCpy $2 ""
  ${If} ${RunningX64}
    SetRegView 64
    ReadRegStr $0 HKLM "SOFTWARE\EqualizerAPO" "InstallPath"
    Call Prism_FindApoSetup
    ${If} $2 == ""
      SetRegView 32
      ReadRegStr $0 HKLM "SOFTWARE\EqualizerAPO" "InstallPath"
      SetRegView 64
      Call Prism_FindApoSetup
    ${EndIf}
    ${If} $2 == ""
      StrCpy $0 "$PROGRAMFILES64\EqualizerAPO"
      Call Prism_FindApoSetup
    ${EndIf}
  ${Else}
    ReadRegStr $0 HKLM "SOFTWARE\EqualizerAPO" "InstallPath"
    Call Prism_FindApoSetup
  ${EndIf}
  ${If} $2 == ""
    StrCpy $0 "$PROGRAMFILES32\EqualizerAPO"
    Call Prism_FindApoSetup
  ${EndIf}

  ${If} $2 == ""
    ${If} $LANGUAGE == ${LANG_RUSSIAN}
      StrCpy $1 "Не удалось найти программу настройки Equalizer APO.$\r$\n$\r$\nОткрыть официальную страницу Equalizer APO? После установки выберите в его настройщике выход, через который слушаете звук."
    ${Else}
      StrCpy $1 "The Equalizer APO device setup tool was not found.$\r$\n$\r$\nOpen the official Equalizer APO download page? After installation, select the playback device you use."
    ${EndIf}
    MessageBox MB_YESNO|MB_ICONINFORMATION|MB_DEFBUTTON1 "$1" IDNO prism_apo_restore
    ExecShell "open" "https://sourceforge.net/projects/equalizerapo/"
    Goto prism_apo_restore
  ${EndIf}

  ${If} $LANGUAGE == ${LANG_RUSSIAN}
    StrCpy $1 "Открыть настройку выходов Equalizer APO?$\r$\n$\r$\nОтметьте выход, через который слушаете звук, и нажмите OK. Если нужный выход уже настроен, этот шаг можно пропустить. Затем откройте Prism EQ и подключите Prism в верхней панели, если он ещё не подключён."
  ${Else}
    StrCpy $1 "Open Equalizer APO device setup?$\r$\n$\r$\nSelect the playback device you use and click OK. Skip this step if your output is already configured. Then open Prism EQ and connect Prism from the toolbar if needed."
  ${EndIf}
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON1 "$1" IDNO prism_apo_restore
  ClearErrors
  ExecShell "runas" "$2"
  IfErrors 0 prism_apo_restore
  ${If} $LANGUAGE == ${LANG_RUSSIAN}
    StrCpy $1 "Настройщик Equalizer APO не запустился. Его можно открыть позже через меню «Пуск».$\r$\n$2"
  ${Else}
    StrCpy $1 "Equalizer APO device setup did not open. You can run it later from the Start menu.$\r$\n$2"
  ${EndIf}
  MessageBox MB_OK|MB_ICONINFORMATION "$1"

  prism_apo_restore:
  Pop $2
  Pop $1
  Pop $0
  prism_apo_done:
!macroend

Function Prism_FindApoSetup
  StrCmp $0 "" prism_apo_path_done
  IfFileExists "$0\EqualizerAPO.dll" 0 prism_apo_path_done
  IfFileExists "$0\DeviceSelector.exe" 0 prism_apo_path_legacy
  StrCpy $2 "$0\DeviceSelector.exe"
  Return

  prism_apo_path_legacy:
  IfFileExists "$0\Configurator.exe" 0 prism_apo_path_done
  StrCpy $2 "$0\Configurator.exe"

  prism_apo_path_done:
FunctionEnd



; Tauri sets this checkbox only when the user requests app-data removal.
; A manual upgrade can also run the uninstaller, with the box unchecked.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
  ${AndIf} $DeleteAppDataCheckboxState = 1
    Push $0
    Push $1
    StrCpy $0 "$APPDATA\PrismEQ"
    Call un.Prism_IsOwnedDirectory
    ${If} $1 = 1
      StrCpy $0 "$APPDATA\PrismEQ\presets"
      Call un.Prism_IsOwnedDirectory
      ${If} $1 = 1
        StrCpy $0 "$APPDATA\PrismEQ\presets\peace-imports"
        Call un.Prism_IsOwnedDirectory
        ${If} $1 = 1
          Delete "$0\*.peace"
          RMDir "$0"
        ${EndIf}
        Delete "$APPDATA\PrismEQ\presets\*.json"
        RMDir "$APPDATA\PrismEQ\presets"
      ${EndIf}
    ${EndIf}
    Pop $1
    Pop $0
  ${EndIf}
!macroend

; Ignore missing paths, non-directories and reparse points (including junctions).
Function un.Prism_IsOwnedDirectory
  System::Call 'kernel32::GetFileAttributesW(w r0) i .r1'
  ${If} $1 <> -1
    IntOp $1 $1 & 0x410
  ${EndIf}
  ${If} $1 = 0x10
    StrCpy $1 1
  ${Else}
    StrCpy $1 0
  ${EndIf}
FunctionEnd
