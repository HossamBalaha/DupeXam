/* eslint-disable @typescript-eslint/no-require-imports */
/* The desktop bridge preload: the ONLY channel between the renderer and the Electron
 * shell — the OS-trash call (shell.trashItem), the OS-reveal resolver (shell
 * .showItemInFolder), the webUtils path resolver, the desktop-shell config and the
 * native-fs operations (the verified move / delete / text-write / empty-dir cleanup /
 * the native directory picker) exposed through a contextBridge under
 * window.dupexamDesktop. The browser app detects the bridge's absence and falls back
 * to the .dupexam-trash folder inside a granted root and the clipboard reveal. The
 * File.path property was removed in Electron 32 — webUtils.getPathForFile is the
 * supported way to turn a renderer File back into an absolute OS path, and it must run
 * here in the preload (the main process cannot receive a File object over IPC). */
const {contextBridge, ipcRenderer, webUtils} = require("electron");

contextBridge.exposeInMainWorld("dupexamDesktop", {
  /* True when this is the desktop build (the renderer adapts its copy when needed). */
  isDesktop: true,
  /* Resolve a renderer File object to its absolute OS path (Electron 32+ replacement for the removed File.path property; returns an empty string when the file has no on-disk path). */
  resolveOsPath: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
  /* Move one file (by its absolute OS path) to the OS trash (Finder / the Windows Recycle Bin / the Linux trash). */
  trashFile: (path) => ipcRenderer.invoke("dupexam:trash-file", path),
  /* Reveal one file (by its absolute OS path) in the system file manager with the entry preselected (Finder / Windows Explorer / the Linux desktop's file manager). */
  showInFolder: (path) => ipcRenderer.invoke("dupexam:show-in-folder", path),
  /* Open one file (by its absolute OS path) with the OS default application (the image viewer / the PDF reader / the media player the OS maps to the type). */
  openFile: (path) => ipcRenderer.invoke("dupexam:open-file", path),
  /* Read the desktop-shell config (dupexam-desktop.json — the serving port, the update channel, the GPU / ANGLE fallback); the Settings ▸ Desktop tab renders it. */
  getDesktopConfig: () => ipcRenderer.invoke("dupexam:get-desktop-config"),
  /* Write a validated patch into the desktop-shell config (applied at the next launch). */
  setDesktopConfig: (patch) => ipcRenderer.invoke("dupexam:set-desktop-config", patch),
  /* Open the NATIVE directory picker (the OS dialog) — the desktop move destination and the recovery folders resolve through it; {Ok, Path, Name} or {Ok: false, Cancelled} on a user cancel. */
  pickDirectory: () => ipcRenderer.invoke("dupexam:pick-directory"),
  /* Move one file across ABSOLUTE OS paths with the conflict policy resolved in the main process (suffix / skip / overwrite) — returns {Ok, FinalName, Reason}. */
  moveFile: (srcPath, destRootPath, relName, conflictPolicy) => ipcRenderer.invoke("dupexam:move-file", srcPath, destRootPath, relName, conflictPolicy),
  /* Permanently delete one file by its absolute OS path (the typed-DELETE gate stays in the wizard; the browser build refuses deletion without the FS API). */
  deleteFile: (path) => ipcRenderer.invoke("dupexam:delete-file", path),
  /* Write one text file (a manifest / a log) into an existing absolute folder. */
  writeTextFile: (dirPath, fileName, text) => ipcRenderer.invoke("dupexam:write-text-file", dirPath, fileName, text),
  /* Remove one folder ONLY when it is empty (the emptied-artifacts cleanup after a restore; a non-empty folder is refused, never lost). */
  removeEmptyDir: (path) => ipcRenderer.invoke("dupexam:remove-empty-dir", path),
  /* Probe one absolute path ({Ok, Exists, IsDir}) — the remembered-folders check when a recovery file loads. */
  pathExists: (path) => ipcRenderer.invoke("dupexam:path-exists", path),
  fileSize: (path) => ipcRenderer.invoke("dupexam:file-size", path),
  /* Read one file's timestamps ({Ok, BirthMs, MtimeMs}) — the Smart Organizer's By-Creation-Date technique reads the true filesystem birth time (BirthMs is 0 when the platform keeps none — the honest "unknown"). */
  fileTimes: (path) => ipcRenderer.invoke("dupexam:file-times", path),
  setProgress: (ratio) => ipcRenderer.invoke("dupexam:set-progress", ratio),
});
