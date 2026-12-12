import { contextBridge, ipcRenderer } from 'electron'
import type { Desktop } from '../src/types'

const api: Desktop = {
  network: request => ipcRenderer.invoke('network', request),
  timeline: request => ipcRenderer.invoke('timeline', request),
  conflict: request => ipcRenderer.invoke('conflict', request),
  query: (expression, limit) => ipcRenderer.invoke('query', expression, limit),
  workspaces: () => ipcRenderer.invoke('workspaces'),
  workspace: task => ipcRenderer.invoke('workspace', task),
  tags: () => ipcRenderer.invoke('tags'),
  catalog: () => ipcRenderer.invoke('catalog'),
  help: name => ipcRenderer.invoke('help', name),
  terminal: (args, cols, rows) => ipcRenderer.invoke('terminal', args, cols, rows),
  terminalInput: data => ipcRenderer.invoke('terminal-input', data),
  terminalResize: (cols, rows) => ipcRenderer.invoke('terminal-resize', cols, rows),
  terminalStop: () => ipcRenderer.invoke('terminal-stop'),
  onTerminalData: listener => {
    const receive = (_: unknown, data: string) => listener(data)
    ipcRenderer.on('terminal-data', receive)
    return () => { ipcRenderer.removeListener('terminal-data', receive) }
  },
  platform: process.platform,
  setIdentity: identity => ipcRenderer.invoke('set-identity', identity),
  start: () => ipcRenderer.invoke('start'),
  choose: () => ipcRenderer.invoke('choose'),
  open: (path, init) => ipcRenderer.invoke('open', path, init),
  sample: () => ipcRenderer.invoke('sample'),
  refresh: more => ipcRenderer.invoke('refresh', more),
  files: id => ipcRenderer.invoke('files', id),
  diff: (id, file) => ipcRenderer.invoke('diff', id, file),
  run: operation => ipcRenderer.invoke('run', operation),
  copy: text => ipcRenderer.invoke('copy', text),
  reveal: () => ipcRenderer.invoke('reveal'),
  forget: path => ipcRenderer.invoke('forget', path),
}
contextBridge.exposeInMainWorld('junction', api)
