; Naphian kurulum eklentisi: Spotify efektleri için Equalizer APO'yu sor.
; Yalnız bir kez sorulur (HKCU\Software\Naphian\ApoAsked). Evet denirse Naphian
; ilk açılışta resmi APO kurulumunu indirip doğrular ve açar (Windows izin ister).
!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $0 HKCU "Software\Naphian" "ApoAsked"
  StrCmp $0 "1" naphian_apo_done
  SetRegView 64
  ReadRegStr $1 HKLM "SOFTWARE\EqualizerAPO" "ConfigPath"
  SetRegView lastused
  StrCmp $1 "" 0 naphian_apo_mark
  MessageBox MB_YESNO|MB_ICONQUESTION "Spotify şarkılarında da ses efektleri (Bas+, Radyo, Plak...) duyulsun mu?$\r$\n$\r$\nBunun için ücretsiz Equalizer APO kurulur. Naphian ilk açılışta resmi kurulumu indirip başlatır; Windows bir kez izin ister, sonra hoparlörünü işaretlersin ve bilgisayarı bir kez yeniden başlatırsın.$\r$\n$\r$\nSonradan Ayarlar > Ses bölümünden de kurabilirsin." /SD IDNO IDNO naphian_apo_mark
  WriteRegStr HKCU "Software\Naphian" "ApoInstall" "1"
  naphian_apo_mark:
  WriteRegStr HKCU "Software\Naphian" "ApoAsked" "1"
  naphian_apo_done:
!macroend

; Kaldırılınca Windows başlangıç kaydı da silinsin (güncellemede dokunma).
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Naphian"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Naphian"
    DeleteRegKey HKCU "Software\Classes\naphian"
  ${EndIf}
!macroend
