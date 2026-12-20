; Before the files go: take Agent Guard out of Claude Code's settings and stop
; starting with Windows. Not on an update, which keeps both.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --remove-agent-guard'
  ${endIf}
!macroend
