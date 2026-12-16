const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  getRoadmap: () => ipcRenderer.invoke('get-roadmap'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setRepoDir: () => ipcRenderer.invoke('set-repo-dir'),
  loadProgress: () => ipcRenderer.invoke('load-progress'),
  saveProgress: (p) => ipcRenderer.invoke('save-progress', p),
  listNotebooks: () => ipcRenderer.invoke('list-notebooks'),
  loadNotebook: (n) => ipcRenderer.invoke('load-notebook', n),
  saveNotebook: (n, nb) => ipcRenderer.invoke('save-notebook', n, nb),
  runCode: (c) => ipcRenderer.invoke('run-code', c),
  restartKernel: () => ipcRenderer.invoke('restart-kernel'),
  gitPush: (m) => ipcRenderer.invoke('git-push', m),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onUpdateStatus: (cb) => ipcRenderer.on('update-status', (_e, s) => cb(s)),
});
