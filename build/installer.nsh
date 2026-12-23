; Propose Text to One dans « Ouvrir avec » pour les fichiers Office, sans jamais devenir le programme par défaut.
!macro ttoExtension ACTION EXT
  !insertmacro tto${ACTION} "${EXT}"
!macroend

!macro ttoAjouter EXT
  WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "TextToOne.Fichier" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".${EXT}" ""
!macroend

!macro ttoRetirer EXT
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "TextToOne.Fichier"
!macroend

!macro ttoToutes ACTION
  !insertmacro ttoExtension ${ACTION} "docx"
  !insertmacro ttoExtension ${ACTION} "docm"
  !insertmacro ttoExtension ${ACTION} "dotx"
  !insertmacro ttoExtension ${ACTION} "dotm"
  !insertmacro ttoExtension ${ACTION} "doc"
  !insertmacro ttoExtension ${ACTION} "dot"
  !insertmacro ttoExtension ${ACTION} "odt"
  !insertmacro ttoExtension ${ACTION} "ott"
  !insertmacro ttoExtension ${ACTION} "fodt"
  !insertmacro ttoExtension ${ACTION} "rtf"
  !insertmacro ttoExtension ${ACTION} "md"
  !insertmacro ttoExtension ${ACTION} "epub"
  !insertmacro ttoExtension ${ACTION} "xlsx"
  !insertmacro ttoExtension ${ACTION} "xlsm"
  !insertmacro ttoExtension ${ACTION} "xltx"
  !insertmacro ttoExtension ${ACTION} "xltm"
  !insertmacro ttoExtension ${ACTION} "xls"
  !insertmacro ttoExtension ${ACTION} "xlt"
  !insertmacro ttoExtension ${ACTION} "xlsb"
  !insertmacro ttoExtension ${ACTION} "ods"
  !insertmacro ttoExtension ${ACTION} "ots"
  !insertmacro ttoExtension ${ACTION} "fods"
  !insertmacro ttoExtension ${ACTION} "csv"
  !insertmacro ttoExtension ${ACTION} "tsv"
  !insertmacro ttoExtension ${ACTION} "pptx"
  !insertmacro ttoExtension ${ACTION} "pptm"
  !insertmacro ttoExtension ${ACTION} "ppsx"
  !insertmacro ttoExtension ${ACTION} "ppsm"
  !insertmacro ttoExtension ${ACTION} "potx"
  !insertmacro ttoExtension ${ACTION} "potm"
  !insertmacro ttoExtension ${ACTION} "ppt"
  !insertmacro ttoExtension ${ACTION} "pps"
  !insertmacro ttoExtension ${ACTION} "pot"
  !insertmacro ttoExtension ${ACTION} "odp"
  !insertmacro ttoExtension ${ACTION} "otp"
  !insertmacro ttoExtension ${ACTION} "fodp"
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\TextToOne.Fichier" "" "Fichier ouvert avec Text to One"
  WriteRegStr SHELL_CONTEXT "Software\Classes\TextToOne.Fichier\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\TextToOne.Fichier\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "Text to One"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$appExe" "%1"'
  !insertmacro ttoToutes Ajouter
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  !insertmacro ttoToutes Retirer
  DeleteRegKey SHELL_CONTEXT "Software\Classes\TextToOne.Fichier"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
!macroend
