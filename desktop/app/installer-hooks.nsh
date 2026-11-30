; Inturpreneur — ganchos del instalador.

; Actualización desde la app ("Update now"): la app abre este instalador y se cierra sola. Antes de revisar si
; la app sigue abierta, se espera (hasta 20 s) a que termine de cerrarse. Así nunca aparece
; "insufficient permissions to close Inturpreneur" (cuando Windows no deja cerrarla a la fuerza, p. ej. por un antivirus).
Var InturpWait
!macro NSIS_HOOK_PREINSTALL
  ${If} $UpdateMode = 1
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $InturpWait 0
    inturp_wait_app:
    ClearErrors
    ; un programa abierto no se puede abrir para escritura: si se puede, ya se cerró
    FileOpen $0 "$INSTDIR\${MAINBINARYNAME}.exe" a
    ${IfNot} ${Errors}
      FileClose $0
    ${Else}
      IntOp $InturpWait $InturpWait + 1
      ${If} $InturpWait < 40
        Sleep 500
        Goto inturp_wait_app
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; Limpieza total al desinstalar (nunca durante una actualización).
; Todo lo de la app vive en la carpeta de instalación: modelos, caché de la ventana y configuración.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    RMDir /r "$INSTDIR\models"
    RMDir /r "$INSTDIR\EBWebView"
    RMDir /r "$INSTDIR\tmp"
    Delete "$INSTDIR\config.json.tmp"
    ${If} ${FileExists} "$INSTDIR\config.json"
      ; solo se pregunta por el vocabulario, las tarjetas y las preferencias
      MessageBox MB_YESNO|MB_ICONQUESTION "Keep your vocabulary, cards and settings for a future installation?" /SD IDNO IDYES +2
      Delete "$INSTDIR\config.json"
    ${EndIf}
    RMDir "$INSTDIR"
  ${EndIf}
!macroend
