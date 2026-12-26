!include MUI2.nsh

!ifndef BUILD_UNINSTALLER

Var StoragePage
Var StorageAppData
Var StoragePortable
Var UsePortableSettings

!macro customPageAfterChangeDir
  Page custom StorageSettingsPage StorageSettingsLeave
!macroend

Function StorageSettingsPage
  !insertmacro MUI_HEADER_TEXT "Место хранения настроек" "Выберите, где OpenRuAI будет хранить подписку и конфигурацию."
  nsDialogs::Create 1018
  Pop $StoragePage

  ${NSD_CreateRadioButton} 0u 10u 300u 12u "В AppData на диске C (рекомендуется)"
  Pop $StorageAppData
  ${NSD_CreateLabel} 18u 27u 280u 24u "Стандартный вариант. Настройки доступны после переустановки приложения."
  ${NSD_CreateRadioButton} 0u 60u 300u 12u "В папке Data рядом с OpenRuAI.exe"
  Pop $StoragePortable
  ${NSD_CreateLabel} 18u 77u 280u 24u "Портативный вариант. Папку приложения можно переносить вместе с настройками."
  ${NSD_Check} $StorageAppData
  nsDialogs::Show
FunctionEnd

Function StorageSettingsLeave
  ${NSD_GetState} $StoragePortable $UsePortableSettings
FunctionEnd

!macro customInstall
  ${If} $UsePortableSettings == ${BST_CHECKED}
    FileOpen $0 "$INSTDIR\settings-location.json" w
    FileWrite $0 '{"storage":"portable"}'
    FileClose $0
    SetShellVarContext current
    Delete "$LOCALAPPDATA\openruai-updater\installer.exe"
    RMDir "$LOCALAPPDATA\openruai-updater"
  ${Else}
    Delete "$INSTDIR\settings-location.json"
  ${EndIf}
!macroend
!endif
