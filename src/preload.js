import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('seshdBreak', {
  start: (breakDetails) => ipcRenderer.invoke('break-enforcement:start', breakDetails),
  end: () => ipcRenderer.invoke('break-enforcement:end'),
  openDoodle: (details) => ipcRenderer.invoke('doodle:open', details),
  update: (details) => ipcRenderer.invoke('doodle:update', details),
  onUpdate: (callback) => ipcRenderer.on('break:update', (_event, details) => callback(details)),
});

contextBridge.exposeInMainWorld('seshdNotify', {
  sessionEnd: (notification) => ipcRenderer.invoke('session:notify', notification),
});

contextBridge.exposeInMainWorld('seshdDoodles', {
  save: (doodle) => ipcRenderer.invoke('doodles:save', doodle),
  list: () => ipcRenderer.invoke('doodles:list'),
  load: (doodle) => ipcRenderer.invoke('doodles:load', doodle),
  delete: (doodle) => ipcRenderer.invoke('doodles:delete', doodle),
});
