import type { IPty } from 'node-pty'
import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import { commandEnv } from './jj'

// This is a user-authorized interactive jj process, separate from the GUI's
// structured operations. Some jj commands can launch arbitrary executables.
let session: IPty | undefined
function dimension(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 1000
}
export async function terminal(root: string, args: string[], cols: number, rows: number) {
  if (!Array.isArray(args) || !args.length || args.some(arg => typeof arg !== 'string' ||
    /[\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(arg)) || JSON.stringify(args).length > 4000 ||
    !dimension(cols) || !dimension(rows)) throw new Error('Invalid command or terminal size.')
  const win = BrowserWindow.getFocusedWindow()
  if (!win || session) throw new Error('Focus Junction before starting a command.')
  const confirm = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Cancel', 'Run jj'], defaultId: 0, cancelId: 0,
    message: 'Run an interactive jj command?',
    detail: [root, 'jj ' + args.map(a => JSON.stringify(a)).join(' '),
      'Review every argument. Commands can run programs, modify files, or publish changes. Only run commands you trust.'].join('\n\n'),
  })
  if (confirm.response !== 1 || win.isDestroyed()) return null
  // The Windows ConPTY worker needs a physical script path outside app.asar.
  const pty: typeof import('node-pty') = app.isPackaged && process.platform === 'win32'
    ? require(join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'node-pty'))
    : require('node-pty')
  const processPty = pty.spawn(process.env.JJ_BINARY!, ['--no-pager', ...args], {
    name: 'xterm-256color', cols, rows, cwd: root, env: { ...commandEnv(), TERM: 'xterm-256color' },
  })
  session = processPty
  const end = () => processPty.kill()
  win.webContents.once('did-start-loading', end)
  win.once('closed', end)
  processPty.onData(data => {
    if (!win.isDestroyed()) win.webContents.send('terminal-data', data)
  })
  return new Promise<number>(resolve => {
    processPty.onExit(event => {
      session = undefined
      win.removeListener('closed', end)
      if (!win.isDestroyed()) win.webContents.removeListener('did-start-loading', end)
      resolve(event.signal ? 128 + event.signal : event.exitCode)
    })
  })
}
export function terminalInput(data: string) {
  if (typeof data === 'string' && data.length < 1024 * 1024) session?.write(data)
}
export function terminalResize(cols: number, rows: number) {
  if (dimension(cols) && dimension(rows)) session?.resize(cols, rows)
}
export function terminalStop() { session?.kill() }
