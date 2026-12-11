; Extra steps for the Windows installer (realline-setup-X.Y.Z.exe), added to Tauri's own.
; Tauri's installer already adds uninstall.exe and lists RealLine under
; Settings > Apps > Installed apps; this also puts "Uninstall RealLine" in the Start menu.

!macro NSIS_HOOK_POSTINSTALL
  CreateShortCut "$SMPROGRAMS\Uninstall ${PRODUCTNAME}.lnk" "$INSTDIR\uninstall.exe" "" "$INSTDIR\uninstall.exe" 0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$SMPROGRAMS\Uninstall ${PRODUCTNAME}.lnk"
!macroend
