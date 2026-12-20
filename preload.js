const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('alcomBridge', {
  init: () => ipcRenderer.invoke('init'),
  setIgnore: ignore => ipcRenderer.send('set-ignore', ignore),
  focus: () => ipcRenderer.send('focus'),
  contextMenu: () => ipcRenderer.send('context-menu'),
  reportState: s => ipcRenderer.send('mate-state', s),
  notify: (title, body) => ipcRenderer.send('notify', { title, body }),
  saveState: s => ipcRenderer.invoke('save-state', s),
  saveSettings: patch => ipcRenderer.invoke('save-settings', patch),
  setKey: key => ipcRenderer.invoke('set-key', key),
  ask: (messages, context) => ipcRenderer.invoke('ask', { messages, context }),
  ollamaModels: () => ipcRenderer.invoke('ollama-models'),
  tts: (text, voice, speed) => ipcRenderer.invoke('tts', { text, voice, speed }),
  ttsStatus: () => ipcRenderer.invoke('tts-status'),
  abyssal: () => ipcRenderer.invoke('abyssal'),
  chooseModel: () => ipcRenderer.invoke('choose-model'),
  chooseAbyssal: () => ipcRenderer.invoke('choose-abyssal'),
  onCmd: fn => ipcRenderer.on('cmd', (_e, c) => fn(c)),
  onWorkArea: fn => ipcRenderer.on('work-area', (_e, a) => fn(a)),
});
