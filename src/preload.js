import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('seshdBreak', {
  start: (breakDetails) => ipcRenderer.invoke('break-enforcement:start', breakDetails),
  end: () => ipcRenderer.invoke('break-enforcement:end'),
});

contextBridge.exposeInMainWorld('seshdNotify', {
  sessionEnd: (notification) => ipcRenderer.invoke('session:notify', notification),
});

contextBridge.exposeInMainWorld('seshdDoodles', {
  save: (doodle) => ipcRenderer.invoke('doodles:save', doodle),
  list: () => ipcRenderer.invoke('doodles:list'),
});
