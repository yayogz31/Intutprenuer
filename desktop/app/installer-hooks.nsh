; Inturpreneur — ganchos del instalador.

; Actualización desde la app ("Update now"): la app abre este instalador y se cierra sola. Antes de revisar si
; la app sigue abierta, se espera a que termine de cerrarse; si a los 10 s sigue (atorada), se termina, y se
; espera hasta 25 s en total. Así nunca aparece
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
      ${If} $InturpWait = 20
        ; 10 s y sigue abierta (atorada al cerrarse): se termina ese proceso de la app
        nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "${MAINBINARYNAME}.exe"'
        Pop $0
      ${EndIf}
      ${If} $InturpWait < 50
        Sleep 500
        Goto inturp_wait_app
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; Al terminar una actualización pedida desde la app (/INTURPOPEN), se abre la versión nueva con un Exec normal
; (la instalación es por usuario, sin permisos de administrador). No se usa /R: su forma de reabrir la app
; a través del Explorador puede dejar la ventana del instalador trabada.
!macro NSIS_HOOK_POSTINSTALL
  ClearErrors
  ${GetOptions} $CMDLINE "/INTURPOPEN" $0
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\${MAINBINARYNAME}.exe"'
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
