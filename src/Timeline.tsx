import { useState } from 'react'
import { ChevronDown, GitCommitHorizontal, History, RefreshCw, Search, Trash2 } from 'lucide-react'
import { api, CopyButton, errorText, IconButton, Modal, relativeTime, shortId, useAsync } from './ui'
import type { Revision } from './types'
import type { Recovery, TimelineEntry, TimelinePage } from './timelineTypes'
import './timeline.css'

const actions = {
  restore: 'Restore state',
  revert: 'Revert operation',
  recover: 'Recover as new change',
  abandon: 'Abandon operation',
  integrate: 'Integrate operation',
}

const shorten = (id: string) => id.slice(0, 12)
function title(item: TimelineEntry) {
  const text = item.description.split('\n')[0]
  if (!text) return /^0+$/.test(item.id) ? 'Root' : '(no description)'
  return text.replace(/\b[0-9a-f]{40,128}\b/g, id => id.slice(0, 10))
}

function Patch({ id, evolution, from, summary }: {
  id: string; evolution: boolean; from?: string; summary: boolean
}) {
  const [limit, show] = useState(1500)
  const request = { type: 'inspect', id, evolution, from, summary } as const
  const { result, error } = useAsync(() => api.timeline(request), JSON.stringify(request))
  if (error) return <p role="alert" className="error">{error}</p>
  const text = result && 'text' in result ? result.text.trimStart() : undefined
  if (!text) return <div className="empty">{text === undefined ? 'Loading changes…' : 'No changes to show.'}</div>
  const lines = text.split('\n')
  return <div className="tl-patch scroll">
    {lines.slice(0, limit).map((line, index) => {
      const kind = line.startsWith('+') ? 'plus' : line.startsWith('-') ? 'minus'
        : /^(Changed |diff --git|@@)/.test(line) ? 'heading' : ''
      return <div key={index} className={kind}>{line || '\u00a0'}</div>
    })}
    {lines.length > limit && <button className="btn small" onClick={() => show(limit + 1500)}>Show more lines</button>}
  </div>
}

function RecoveryForm({ action, entry, head, busy, cancel, apply }: {
  action: Recovery; entry: TimelineEntry; head: string; busy: boolean
  cancel: () => void; apply: (id: string, tracking: boolean, confirmation: string) => void
}) {
  const [tracking, track] = useState(false)
  const [input, setInput] = useState('')
  const short = shorten(entry.id)
  const integrate = action === 'integrate'
  const abandon = action === 'abandon'
  const valid = integrate ? /^[0-9a-f]{12,128}$/.test(input.trim()) : !abandon || input === short
  return <form className="tl-confirm" onSubmit={e => {
    e.preventDefault()
    if (valid && !busy) apply(integrate ? input.trim() : entry.id, tracking, input)
  }}>
    <strong>{actions[action]}{!integrate && <> · <code>{short}</code></>}?</strong>
    {action === 'restore' && <p>Replace the repository and working copy with this state. The preview shows what will change from <code>{shorten(head)}</code>. Later operations remain in the log.</p>}
    {action === 'revert' && <p>Apply the inverse of this operation on top of the current state. This can change files and bookmarks or produce conflicts.</p>}
    {action === 'recover' && <p>Duplicate this version on its original parents with a new change ID. Your current change and working copy stay intact.</p>}
    {abandon && <p>Remove this operation from the log and reconnect its descendants. Previous versions may become unrecoverable. Type <code>{short}</code> to confirm.</p>}
    {integrate && <p>Enter the operation ID printed by <code>jj --no-integrate-operation</code>. Integrating it adds its changes to the repository and may produce conflicts.</p>}
    {(abandon || integrate) && <input aria-label={integrate ? 'Detached operation ID' : 'Confirm operation ID'}
      placeholder={integrate ? 'Operation ID (at least 12 characters)' : short}
      value={input} autoFocus spellCheck={false} disabled={busy} onChange={e => setInput(e.target.value)}/>}
    {(action === 'restore' || action === 'revert') && <label>
      <input type="checkbox" checked={tracking} onChange={e => track(e.target.checked)} disabled={busy}/>
      Include remote-tracking bookmarks
    </label>}
    <div className="tl-actions">
      <button className="btn small" type="button" onClick={cancel} disabled={busy}>Cancel</button>
      <button className={'btn small ' + (abandon ? 'destructive' : 'primary')} disabled={busy || !valid}>
        {busy ? 'Working…' : actions[action]}
      </button>
    </div>
  </form>
}

function Details({ entry, page, evolution, busy, setBusy, done }: {
  entry: TimelineEntry; page: TimelinePage; evolution: boolean
  busy: boolean; setBusy: (busy: boolean) => void; done: () => void
}) {
  const [summary, setSummary] = useState(false)
  const [from, compare] = useState('')
  const [action, confirm] = useState<Recovery>()
  const [error, report] = useState('')
  const { id } = entry
  const root = /^0+$/.test(id)
  const current = id === page.head
  const base = action === 'restore' ? page.head : action ? '' : from

  async function submit(id: string, tracking: boolean, confirmation: string) {
    if (!action || busy) return
    setBusy(true)
    report('')
    try {
      await api.timeline({ type: action, id, head: page.head, tracking, confirmation })
      done()
    } catch (e) {
      report(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return <section className="tl-details">
    <div className="tl-info">
      <div>
        {evolution ? <GitCommitHorizontal/> : <History/>}
        <code>{shorten(id)}</code><CopyButton label={evolution ? 'Copy commit ID' : 'Copy operation ID'} text={id}/>
        {!root && <time>{new Date(entry.time).toLocaleString()}</time>}
      </div>
      <strong className="scroll">{entry.description.trim() || title(entry)}</strong>
      {!root && <small className="ellipsis" title={entry.user}>{[entry.user, entry.workspace].filter(Boolean).join(' · ')}</small>}
      {entry.operation && <div>
        <code>{shorten(entry.operation)}</code><CopyButton label="Copy operation ID" text={entry.operation}/>
        <span className="ellipsis" title={entry.action}>{entry.action}</span>
      </div>}
    </div>
    <div className="tl-options">
      <select aria-label="Compare from" disabled={!!action} value={base} onChange={e => compare(e.target.value)}>
        <option value="">{evolution ? 'Since previous version' : 'Changes in operation'}</option>
        {page.entries.filter(item => item.id !== id).map(item =>
          <option key={item.id} value={item.id}>From {shorten(item.id)} · {title(item).slice(0, 60)}</option>)}
      </select>
      <label><input type="checkbox" checked={summary} onChange={e => setSummary(e.target.checked)}/>Summary</label>
    </div>
    <Patch key={base} id={id} from={base || undefined} evolution={evolution} summary={summary}/>
    {error && <p className="error" role="alert">{error}</p>}
    {action
      ? <RecoveryForm action={action} entry={entry} head={page.head} busy={busy}
          cancel={() => { confirm(undefined); report('') }} apply={submit}/>
      : <div className="tl-actions">
        {evolution ? <button className="btn small primary" disabled={root} onClick={() => confirm('recover')}>{actions.recover}</button> : <>
          <IconButton title="Abandon operation" className="danger" disabled={root || current}
            onClick={() => confirm('abandon')}><Trash2/></IconButton>
          <div className="spacer"/>
          <button className="btn small" disabled={root || entry.parents !== 1} onClick={() => confirm('revert')}>{actions.revert}</button>
          <button className="btn small primary" disabled={root || current} onClick={() => confirm('restore')}>{actions.restore}</button>
        </>}
      </div>}
    {!evolution && !action && <button className="tl-integrate" onClick={() => confirm('integrate')}>Integrate detached operation…</button>}
  </section>
}

export function TimelineDialog({ rev, evolution, close, done }: {
  rev?: Revision; evolution: boolean; close: () => void; done: () => void
}) {
  const [limit, setLimit] = useState(80)
  const [nonce, reload] = useState(0)
  const [query, search] = useState('')
  const [selected, select] = useState('')
  const [busy, setBusy] = useState(false)
  const revision = evolution ? rev?.commitId : undefined
  const { result, error } = useAsync(async () => {
    if (evolution && !revision) throw new Error('Select a change first.')
    const page = await api.timeline({ type: 'list', limit, revision })
    if ('entries' in page) return page
  }, [revision, limit, nonce].join(':'))
  const term = query.trim().toLowerCase()
  const rows = result?.entries.filter(item =>
    [item.description, item.id, item.user, item.workspace, item.action, item.operation].join(' ').toLowerCase().includes(term))
  const active = rows?.find(item => item.id === selected) || rows?.[0]
  return <Modal title={evolution ? 'Change evolution' : 'Operation log'} close={() => { if (!busy) close() }}>
    <div className="timeline">
      <section className="tl-sidebar">
        <div className="tl-search">
          <Search size={15}/><input type="search" aria-label="Search log" disabled={busy} value={query}
            placeholder={evolution && rev ? 'Search ' + shortId(rev) + ' versions' : 'Search operations'}
            onChange={e => search(e.target.value)}/>
          <IconButton title="Reload log" disabled={busy} onClick={() => reload(nonce + 1)}><RefreshCw size={14}/></IconButton>
        </div>
        <div className="tl-list scroll" onKeyDown={event => {
          if (!rows || !active || busy || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
          event.preventDefault()
          const index = rows.indexOf(active) + (event.key === 'ArrowDown' ? 1 : -1)
          if (!rows[index]) return
          select(rows[index].id)
          event.currentTarget.querySelectorAll<HTMLElement>('.tl-entry')[index]?.focus()
        }}>
          {rows?.map(item => <button key={item.id} type="button" className="tl-entry" disabled={busy}
            aria-pressed={item === active} tabIndex={item === active ? 0 : -1} onClick={() => select(item.id)}>
            <span><code>{shorten(item.id)}</code>
              {item.id === (revision || result?.head) && <b>Current</b>}
              {!/^0+$/.test(item.id) && <time>{relativeTime(item.time)}</time>}
            </span>
            <span className="ellipsis" title={item.description}>{title(item)}</span>
          </button>)}
          {result?.hasMore && <button className="btn plain" disabled={busy} onClick={() => setLimit(limit + 80)}>
            <ChevronDown/>Load more
          </button>}
        </div>
      </section>
      {error ? <p role="alert" className="error">{error}</p> : active && result
        ? <Details key={active.id} page={result} entry={active} evolution={evolution}
            busy={busy} setBusy={setBusy} done={done}/>
        : <div className="empty">{result ? 'No matching entries' : 'Loading history…'}</div>}
    </div>
  </Modal>
}
