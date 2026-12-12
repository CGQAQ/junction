import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { ArrowLeft, Play, Square } from 'lucide-react'
import { api, errorText, Modal, shortId, useAsync } from './ui'
import { parseArgs } from './commands'
import type { Revision } from './types'
import '@xterm/xterm/css/xterm.css'

export default function Runner({ initial, rev, close, back, done }: {
  initial: string; rev?: Revision; close: () => void; back: () => void; done: () => void
}) {
  const [command, setCommand] = useState(initial)
  const [range, setRange] = useState('trunk()..@')
  const [test, setTest] = useState('')
  const [good, setGood] = useState(false)
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [started, setStarted] = useState(false)
  const [help, setHelp] = useState(true)
  const [bisect, setBisect] = useState(initial === 'bisect run')
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal>(undefined)
  const fit = useRef<FitAddon>(undefined)
  const name = command.match(/^[a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*){0,2}/)?.[0] || 'help'
  const {result} = useAsync(async () => {
    try { return await api.help(name) }
    catch { return api.help(name.split(' ')[0]) }
  }, name)
  useEffect(() => {
    const t = new Terminal({
      fontFamily: '"JetBrains Mono",monospace', fontSize: 12, lineHeight: 1.25, scrollback: 10000,
      theme: {background:'#161f1c', foreground:'#e9f2ed', magenta:'#e6ae68', brightMagenta:'#ffc38a'},
      allowProposedApi: false, allowTransparency: false,
    })
    const addon = new FitAddon()
    t.loadAddon(addon)
    t.open(host.current!)
    term.current = t
    fit.current = addon
    const unsubscribe = api.onTerminalData(data => t.write(data))
    const input = t.onData(data => { void api.terminalInput(data) })
    const resize = t.onResize(({cols,rows}) => { void api.terminalResize(cols,rows) })
    const observer = new ResizeObserver(() => { if (host.current?.offsetHeight) addon.fit() })
    observer.observe(host.current!)
    return () => {
      observer.disconnect()
      input.dispose()
      resize.dispose()
      unsubscribe()
      t.dispose()
    }
  }, [])
  async function run() {
    if (running) return
    setError('')
    try {
      if (bisect && (!test.trim() || !range.trim())) throw new Error('Enter a range and a test command.')
      const args = bisect ? ['bisect', 'run', '--range=' + range, ...(good ? ['--find-good'] : []), '--', ...parseArgs(test)]
        : parseArgs(command)
      if (!args.length) throw new Error('Enter a jj command.')
      setRunning(true)
      setStatus('Running jj…')
      setHelp(false)
      await new Promise(resolve => requestAnimationFrame(resolve))
      const terminal = term.current!
      fit.current!.fit()
      terminal.reset()
      terminal.focus()
      const code = await api.terminal(args, terminal.cols, terminal.rows)
      setStatus(code === null ? 'Canceled' : 'Exited with code ' + code)
      if (code !== null) setStarted(true)
    } catch (e) { setError(errorText(e)); setStatus('') }
    finally { setRunning(false) }
  }
  const finish = () => { if (!running) (started ? done : close)() }
  return <Modal title={bisect ? 'Bisect' : 'Run jj'} close={finish}>
    <div className="runner">
      <form onSubmit={e => { e.preventDefault(); void run() }}>
        {bisect ? <>
          <div className="bisect-fields">
            <label>Revision range<input value={range} required disabled={running} onChange={e => setRange(e.target.value)}/></label>
            <label>Test command<input required value={test} placeholder="npm test" disabled={running} onChange={e => setTest(e.target.value)}/></label>
          </div>
          <p>jj temporarily checks out revisions to run this test. Exit code 0 means good, 125 skips a revision, and other failures mark it bad.</p>
          <label className="choice"><input type="checkbox" disabled={running} checked={good} onChange={e => setGood(e.target.checked)}/>Find the first good revision</label>
        </> : <div className="command-field"><code>jj</code>
          <input aria-label="Command and arguments" required value={command} disabled={running}
            onChange={e => setCommand(e.target.value)} spellCheck={false}/>
          {rev && <button type="button" disabled={running} className="btn small" title="Append selected commit ID"
            onClick={() => setCommand(command + ' ' + rev.commitId)}>+ {shortId(rev)}</button>}
        </div>}
        <div className="runner-tools">
          <button type="button" className="btn small plain" disabled={running} onClick={() => setHelp(!help)}>{help ? 'Terminal' : 'Help'}</button>
          {bisect && <button type="button" className="btn small plain" disabled={running} onClick={() => setBisect(false)}>All options</button>}
          <span className="grow dim">{status}</span>
          {running ? <button type="button" className="btn small destructive" onClick={() => api.terminalStop()}><Square/>Stop</button>
            : <button className="btn small primary"><Play/>Review and run</button>}
        </div>
      </form>
      {help && <pre className="command-help scroll">{result || 'Enter a jj command. Use quotes for arguments containing spaces.'}</pre>}
      <div ref={host} className="terminal-host" hidden={help}/>
      {error && <p className="error">{error}</p>}
      <div className="runner-tools">
        {!started && <button className="btn plain" disabled={running} onClick={back}><ArrowLeft/>Commands</button>}
        <span className="grow dim">Runs in this workspace. Quote arguments with spaces. No shell expansion.</span>
        <button className="btn" disabled={running} onClick={finish}>{started ? 'Done and refresh' : 'Close runner'}</button>
      </div>
    </div>
  </Modal>
}
