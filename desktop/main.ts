import { catalog, helpFor } from './catalog'
import { terminal, terminalInput, terminalResize, terminalStop } from './terminal'
import { workspace, workspaces, tags } from './workspaces'
import { conflict } from './conflict'
import type { ConflictRequest } from '../src/conflictTypes'
import { timeline } from './timeline'
import type { TimelineRequest } from '../src/timelineTypes'
import { network } from './network'
import type { NetworkRequest } from '../src/networkTypes'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ChangedFile, Operation, Repository, WorkspaceTask } from '../src/types'
import * as jj from './jj'
import { createSample } from './sample'

const mac = process.platform === 'darwin'
const linux = process.platform === 'linux'
const devUrl = process.env.JUNCTION_DEV_URL
const entry = !app.isPackaged && devUrl && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(devUrl)
  ? devUrl : pathToFileURL(join(__dirname, '../ui/index.html')).href
const toolDir = app.isPackaged ? join(process.resourcesPath, 'tools') : join(app.getAppPath(), '.tools')
const binary = process.env.JJ_BINARY || join(toolDir, process.platform === 'win32' ? 'jj.exe' : 'jj')
process.env.JJ_BINARY = binary
app.setName('Junction')

const dataDir = app.getPath('userData')
const sampleParent = join(dataDir, 'Examples')
const recentFile = join(dataDir, 'recent.json')
let recent: string[] = []
let picked: string | undefined
let active: string | undefined
let busy = false
let historyLimit = jj.pageSize

async function saveRecent(paths: string[]) {
  recent = paths.slice(0, 10)
  await writeFile(recentFile, JSON.stringify(recent), 'utf8')
}

function current() {
  if (!active) throw new Error('Open a repository first.')
  return active
}

async function select(repository: Promise<Repository>) {
  const repo = await repository
  await saveRecent([repo.path, ...recent.filter(path => path !== repo.path)])
  active = repo.path
  historyLimit = jj.pageSize
  return repo
}

function registerHandlers() {
  function handle<T extends unknown[]>(name: string, fn: (...args: T) => unknown, exclusive: boolean | ((...args: T) => boolean) = false) {
    ipcMain.handle(name, async (event, ...args) => {
      if (event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== entry) {
        throw new Error('Unexpected window.')
      }
      const lock = typeof exclusive === 'function' ? exclusive(...args as T) : exclusive
      if (lock && busy) throw new Error('Another operation is running.')
      if (lock) busy = true
      try {
        return await fn(...args as T)
      } finally {
        if (lock) busy = false
      }
    })
  }

  handle('query', (expression: string, limit: number) => jj.refresh(current(), limit, expression))
  handle('tags', () => tags(current()))
  handle('workspaces', () => workspaces(current()))
  handle('workspace', async (task: WorkspaceTask) => {
    const root = await workspace(current(), task, picked)
    return root === active ? jj.refresh(root, historyLimit) : select(jj.open(root, false))
  }, true)
  handle('catalog', catalog)
  handle('help', helpFor)
  handle('terminal', (args: string[], cols: number, rows: number) => terminal(current(), args, cols, rows), true)
  handle('terminal-input', terminalInput)
  handle('terminal-resize', terminalResize)
  handle('terminal-stop', terminalStop)
  handle('network', (request: NetworkRequest) => network(active, request, picked), true)
  handle('timeline', (request: TimelineRequest) => timeline(current(), request), request => !['list','inspect'].includes(request.type))
  handle('conflict', (request: ConflictRequest) => conflict(current(), request), request => request.type === 'apply')
  handle('start', async () => ({
    recent, version: await jj.version(), samplePath: join(sampleParent, 'orbit-web'),
  }))
  handle('set-identity', jj.setIdentity, true)
  handle('choose', async () => {
    const { filePaths } = await dialog.showOpenDialog({
      title: 'Choose repository folder',
      properties: ['openDirectory', 'createDirectory'],
    })
    picked = filePaths[0]
    return picked ?? null
  })
  handle('open', (path: string, init: boolean) => {
    if (typeof path !== 'string' || (path !== picked && (init || !recent.includes(path)))) {
      throw new Error('Please select a repository folder.')
    }
    return select(jj.open(path, init))
  }, true)
  handle('sample', async () => select(jj.open(await createSample(sampleParent, binary), false)), true)
  handle('files', (id: string) => jj.files(current(), id))
  handle('diff', (id: string, file: ChangedFile) => jj.diff(current(), id, file))
  handle('refresh', async (more: boolean) => {
    const limit = more ? historyLimit + jj.pageSize : historyLimit
    const next = await jj.refresh(current(), limit)
    historyLimit = limit
    return next
  }, true)
  handle('run', (op: Operation) => jj.run(current(), op, historyLimit), true)
  handle('forget', (path: string) => saveRecent(recent.filter(item => item !== path)), true)
  handle('copy', (text: string) => clipboard.writeText(text))
  handle('reveal', async () => {
    const error = await shell.openPath(current())
    if (error) throw new Error(error)
  })
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 860, minHeight: 600,
    backgroundColor: '#f8f9fb',
    title: 'Junction',
    ...(!linux && { titleBarStyle: 'hidden' }),
    ...(mac && { trafficLightPosition: { x: 18, y: 21 } }),
    ...(process.platform === 'win32' && {
      titleBarOverlay: { color: '#f8f9fb', symbolColor: '#4e5362', height: 56 },
    }),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  void win.loadURL(entry)
}

void app.whenReady().then(async () => {
  try {
    const paths = JSON.parse(await readFile(recentFile, 'utf8'))
    if (Array.isArray(paths)) recent = paths.filter(path => typeof path === 'string').slice(0, 10)
  } catch { /* First launch or an unreadable list. */ }
  registerHandlers()
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { label: 'View', submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' },
    ] }, { role: 'windowMenu' },
  ]) : null)
  createWindow()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow()
  })
})
app.on('window-all-closed', () => { if (!mac) app.quit() })
