; installer.nsh — the Windows assisted installer's custom NSIS logic
; (referenced by package.json → build.nsis.include).
;
; ── WHY THIS FILE NO LONGER ASKS FOR THE PORT ─────────────────────
; electron-builder splices this file into the generated script and
; expands customInit INSIDE `Function .onInit` — BEFORE the wizard
; window exists. That placement constrains what may run here:
; MessageBox is legal (it owns its own window); nsDialogs is NOT.
; nsDialogs panes are CHILDREN of the wizard window's inner 1018
; control — which does not exist yet at .onInit, so `nsDialogs::Create
; 1018` returns "error", and the old error branch (`Abort`) killed
; the installer BEFORE any UI appeared: the downloaded Setup.exe
; double-clicked, UAC cleared, then nothing — the "installation app
; is downloaded but is not starting" report. The Portable target
; never runs NSIS code, which is why it kept working.
;
; The port choice belongs to APP time and Settings, never the installer:
; the shell serves on the default 3458 (auto-incremented when busy) and
; Settings ▸ Desktop ▸ Desktop server port owns the change — the pick
; writes the USER-DATA dupexam-desktop.json (no elevation) and applies
; after an app restart, so every target (NSIS, portable, dmg, AppImage,
; deb) ships the same silent contract with no first-launch modal.
;
; ── WHAT REMAINS: the upgrade notice ───────────────────────────────
; "installer upgrades announce what they replace": electron-builder
; already REPLACES an older installation automatically (same
; com.dupexam.desktop appId, same default location, the old build is
; uninstalled first) — but it did so SILENTLY. customInit detects an
; existing installation (per-user first, then per-machine) and shows
; an OK/Cancel notice: continuing REPLACES the older version while
; settings, recovery manifests and audit history are preserved (the
; app data is explicitly KEPT on uninstall — deleteAppDataOnUninstall:
; false).
;
; electron-builder compiles this include in BOTH passes (installer +
; uninstaller). customInit is expanded only in the installer pass,
; and this file defines no vars/functions of its own, so the
; uninstaller pass compiles it warning-free without any
; BUILD_UNINSTALLER guards (the old guards existed for the removed
; nsDialogs state).

!include "LogicLib.nsh"

!macro customInit
  ; Detect an existing installation (per-user first, then per-machine)
  ; and announce what continuing does. MessageBox is safe at .onInit —
  ; it owns its own window and needs no wizard controls (unlike the
  ; removed nsDialogs page; see the header comment).
  StrCpy $0 ""
  ClearErrors
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion"
  ${If} ${Errors}
    ClearErrors
    StrCpy $0 ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion"
  ${EndIf}
  ${If} $0 != ""
    ; A silent install (/S) skips the notice and upgrades directly.
    IfSilent dupexamUpgradeDone
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "An existing DupeXam installation (version $0) was detected.$\r$\n$\r$\nContinuing will REPLACE it with this version. Your settings, recovery manifests and audit history are preserved." IDOK dupexamUpgradeDone
    Abort
    dupexamUpgradeDone:
  ${EndIf}
!macroend
