import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CircleAlert, FolderOpen, GitGraph, PanelsTopLeft, FolderPlus, Layers, PanelLeft, Plus, RefreshCw, SquareTerminal, History as HistoryIcon, Cloud, Redo2, Undo2, X } from 'lucide-react'
import { filters, History, matches, type Action, type Filter, type View } from './History'
import { Inspector, useFiles } from './Inspector'
import { Logo, RepositoryMenu, Sidebar } from './Sidebar'
import { Guide, PromptDialog, Settings, Shortcuts, type Preferences, type Prompt } from './Dialogs'
import { api, basename, errorText, IconButton } from './ui'
import type { Operation, Repository, Revision } from './types'
import { Gestures } from './Gestures'
import type { DropOperation } from './drop'
import { WorkspaceDialog, TagsDialog } from './Managers'
import { RevisionSearch, useRevset } from './RevisionSearch'
import { Palette, type Tool } from './Palette'
import { ConflictDialog } from './Conflict'
import { TimelineDialog } from './Timeline'
import { NetworkDialog } from './Network'
import './style.css'
import './workspace.css'
import './tools.css'

const defaults: Preferences = { theme: 'light', refresh: true }
const success = {
  merge: 'Merge created', duplicate: 'Change duplicated', revert: 'Reverse change created',
  absorb: 'Absorb complete', restore: 'Files restored', sign: 'Change signed', unsign: 'Signature removed',
  tag: 'Tag set', deleteTag: 'Tag deleted', redo: 'Last operation redone',
  combine: 'Changes squashed', splitFiles: 'Files split into a new change', reorder: 'Change reordered', moveFiles: 'Edits moved',
  squash: 'Changes squashed', abandon: 'Change abandoned', rebase: 'Change rebased',
  describe: 'Description saved', commit: 'Working copy committed', new: 'New change created',
  bookmark: 'Bookmark set', edit: 'Working copy switched', undo: 'Last operation undone', deleteBookmark: 'Bookmark deleted',
}

type Dialog = Prompt | 'settings' | 'shortcuts' | 'guide' | 'palette' | 'evolution' | 'conflict' | 'tags'
  | Exclude<Tool, 'revsets' | 'redo' | 'undo'>

function App() {
  const [base, setRepo] = useState<Repository>()
  const [recent, setRecent] = useState<string[]>([])
  const [version, setVersion] = useState<string | null>()
  const [samplePath, setSamplePath] = useState('')
  const [busy, setBusy] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState('')
  const [toast, notify] = useState('')
  const [modal, show] = useState<Dialog>()
  const [view, setView] = useState<View>('History')
  const [query, setQuery] = useState('')
  const [revset, setRevset] = useState(false)
  const expression = revset ? query.trim() : ''
  const result = useRevset(base, expression, refreshKey)
  const repo = useMemo(() => {
    if (!base || !result.repo) return base
    const ids = new Set(base.revisions.map(r => r.commitId))
    return { ...base, revisions: [...base.revisions, ...result.repo.revisions.filter(r => !ids.has(r.commitId))] }
  }, [base, result.repo])
  const [filter, setFilter] = useState<Filter>('All changes')
  const [target, setTarget] = useState('')
  const [workspaceMode, setWorkspaceMode] = useState(localStorage.layout !== 'history')
  const [revealFiles, reveal] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [split, setSplit] = useState(Number(localStorage.split) || 51)
  const [prefs, setPrefs] = useState<Preferences>(() => JSON.parse(localStorage.preferences || 'null') || defaults)
  const search = useRef<HTMLInputElement>(null)
  const workspace = useRef<HTMLElement>(null)
  const working = repo?.revisions.find(r => r.workingCopy)
  const rows = useMemo(() => ((expression ? result.repo : base)?.revisions || []).filter(r =>
    (view === 'History' || (view === 'Working copy' ? r.workingCopy : r.conflict)) && filters[filter](r) && (revset || matches(r, query))
  ), [base, result.repo, view, filter, query, revset, expression])
  const selected = rows.find(r => r.commitId === target) || rows[0]

  const stack = workspaceMode && !!repo
  const files = useFiles(selected, refreshKey)
  const selection = { ...files, select(...args: Parameters<typeof files.select>) {
    files.select(...args)
    reveal(n => n + 1)
  } }
  const conflicted = useMemo(() => new Set(repo?.bookmarks.filter(b => !b.target).map(b => b.name)), [repo])

  function layout(workspace: boolean) {
    localStorage.layout = workspace ? 'workspace' : 'history'
    setWorkspaceMode(workspace)
    navigate('History', selected?.commitId)
    setCollapsed(false)
  }
  function splitFiles() {
    if (selected && files.paths.length) ask({ type: 'splitFiles', rev: selected, paths: files.paths })
  }
  function drop(operation: DropOperation) {
    if (busy || modal) return
    const rev = repo?.revisions.find(r => r.commitId === operation.revision)
    if (!rev) return
    if (operation.type === 'combine') {
      const destination = repo?.revisions.find(r => r.commitId === operation.destination)
      if (destination) ask({ type: 'combine', rev, destination, message: operation.message })
    } else if (operation.type === 'splitFiles') {
      ask({ type: 'splitFiles', rev, paths: operation.paths, hunk: operation.hunk })
    } else if (operation.type === 'merge' || (operation.type === 'rebase' && operation.scope === 'subtree')) {
      ask({ type: operation.type, rev, destinationId: operation.destination, stack: operation.type === 'rebase' })
    } else run(operation)
  }

  function navigate(next: View, id?: string) {
    setQuery('')
    setRevset(false)
    setFilter('All changes')
    setView(next)
    setTarget(id || working?.commitId || '')
    setExpanded(false)
  }
  function close() {
    if (!busy) { show(undefined); setError('') }
  }
  function ask(prompt: Dialog) {
    if (busy) return
    setError('')
    show(prompt)
  }
  function action(type: Action, rev: Revision) {
    if (type === 'palette' || type === 'tags' || type === 'conflict' || type === 'evolution') {
      setTarget(rev.commitId)
      return ask(type)
    }
    ask({ type, rev, paths: rev === selected ? files.paths : undefined })
  }
  function searchFor(value: string, mode: boolean) {
    setQuery(value)
    setRevset(mode)
    setExpanded(false)
    setFilter('All changes')
    setView('History')
    setTarget('')
  }
  function choose(type: Action | Tool) {
    if (type === 'revsets') {
      close()
      searchFor('', true)
      requestAnimationFrame(() => search.current?.focus())
    } else if (type === 'undo' || type === 'redo') ask({ type })
    else if (type === 'network' || type === 'clone' || type === 'workspaces' || type === 'sparse' || type === 'timeline' || type === 'bisect') ask(type)
    else if (selected) action(type, selected)
  }

  function done(path?: string) {
    show(undefined)
    notify('')
    void perform(async () => {
      if (path) return load(api.open(path, false))
      const next = await api.refresh()
      setRepo(next)
      setRefreshKey(n => n + 1)
      const focus = next.revisions.find(r => r.changeId === selected?.changeId) || next.revisions.find(r => r.workingCopy)
      navigate('History', focus?.commitId)
    })
  }

  async function perform(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function load(request: Promise<Repository>) {
    const repo = await request
    notify('')
    setRepo(repo)
    setRefreshKey(key => key + 1)
    setRecent(paths => [repo.path, ...paths.filter(path => path !== repo.path)].slice(0, 10))
    show(undefined)
    navigate('History', repo.revisions.find(r => r.workingCopy)?.commitId)
  }
  function open(path?: string, init = false) {
    if (busy) return
    void perform(async () => {
      const folder = path ?? await api.choose()
      if (!folder) return
      if (init && !path) show({ type: 'init', path: folder })
      else {
        try {
          await load(api.open(folder, init))
        } catch (e) {
          if (path || !errorText(e).includes('No jj workspace found')) throw e
          show({ type: 'init', path: folder })
        }
      }
    })
  }
  function sample() { void perform(() => load(api.sample())) }
  function refresh(auto = false, more = false) {
    if (busy || !repo || modal) return
    void perform(async () => {
      const next = await api.refresh(more)
      if (JSON.stringify(base) !== JSON.stringify(next)) {
        notify('')
        setRepo(next)
        const replacement = next.revisions.find(r => r.commitId === selected?.commitId)
          || next.revisions.find(r => selected?.workingCopy ? r.workingCopy : r.changeId === selected?.changeId)
        setTarget(replacement?.commitId || '')
      } else if (!auto) setRefreshKey(key => key + 1)
      if (!auto && !more) notify('Repository refreshed')
    })
  }
  function run(operation: Operation) {
    if (busy) return
    notify('')
    void perform(async () => {
      const next = await api.run(operation)
      const focusId = operation.type === 'combine' ? operation.destination : 'revision' in operation ? operation.revision : selected?.commitId
      const rev = repo?.revisions.find(r => r.commitId === focusId)
      const added = (operation.type === 'duplicate' || operation.type === 'revert')
        ? next.revisions.find(r => !repo?.revisions.some(old => old.changeId === r.changeId)) : undefined
      const focus = ['new', 'edit', 'commit', 'undo', 'redo', 'merge', 'squash', 'abandon'].includes(operation.type)
        ? next.revisions.find(r => r.workingCopy)
        : added || next.revisions.find(r => r.commitId === rev?.commitId) || next.revisions.find(r => r.changeId === rev?.changeId)
      setRepo(next)
      setRefreshKey(key => key + 1)
      navigate('History', focus?.commitId)
      show(undefined)
      const destination = 'destination' in operation ? repo?.revisions.find(r => r.commitId === operation.destination) : undefined
      const message = operation.type === 'moveFiles'
        ? (operation.hunk ? 'Hunk' : operation.paths.length > 1 ? operation.paths.length + ' files' : 'File') + ' moved to ' + destination?.changeId.slice(0, 8)
        : operation.type === 'bookmark' && operation.expectedTarget ? 'Moved ' + operation.name : success[operation.type]
      if (next.revisions.some(r => r.conflict && !repo?.revisions.some(old => old.conflict && old.changeId === r.changeId))) {
        setError(message + '. A conflict needs resolution. Check the Conflicts filter or undo this operation.')
      } else notify(message)
    })
  }
  useEffect(() => {
    void perform(async () => {
      if (localStorage.identity) await api.setIdentity(JSON.parse(localStorage.identity))
      const info = await api.start()
      setRecent(info.recent)
      setVersion(info.version)
      setSamplePath(info.samplePath)
      if (!info.version) throw new Error('Jujutsu is unavailable. Check your installation or JJ_BINARY setting.')
      await load(info.recent.length ? api.open(info.recent[0], false) : api.sample())
    })
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => notify(''), 4200)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    document.title = repo ? basename(repo.path) + ' — Junction' : 'Junction'
  }, [repo?.path])
  useEffect(() => {
    localStorage.preferences = JSON.stringify(prefs)
    document.documentElement.dataset.theme = prefs.theme
  }, [prefs])
  useEffect(() => {
    function focus() { if (prefs.refresh && !error && !document.body.dataset.drag) refresh(true) }
    function keys(event: KeyboardEvent) {
      if (modal || event.defaultPrevented || document.querySelector('.menu')) return
      if (event.key === '?' && event.target !== search.current) { ask('guide'); return }
      if (event.key === 'Escape') {
        setQuery('')
        setRevset(false)
        search.current?.blur()
        setExpanded(false)
        setError('')
        return
      }
      if (!(event.metaKey || event.ctrlKey)) return
      const key = event.key.toLowerCase()
      if (event.shiftKey && (key === 'p' || key === 'f')) {
        event.preventDefault()
        if (repo) key === 'p' ? ask('palette') : choose('revsets')
        return
      }
      if (!['b', 'k', 'f', 'o', 'n', 'd', 'r', 'enter'].includes(key)) return
      event.preventDefault()
      if (key === 'k' || key === 'f') { if (revset) searchFor('', false); search.current?.focus(); search.current?.select() }
      if (key === 'b') setCollapsed(c => !c)
      if (key === 'o') open()
      if (key === 'n' && (selected || working)) action('new', selected || working!)
      if (key === 'd' && selected && !selected.immutable) action('describe', selected)
      if (key === 'r') refresh()
      if (key === 'enter' && working) action('commit', working)
    }
    window.addEventListener('focus', focus)
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('focus', focus)
      window.removeEventListener('keydown', keys)
    }
  })

  function resize(value: number) {
    const percent = Math.max(24, Math.min(72, value))
    localStorage.split = String(percent)
    setSplit(percent)
  }

  return <Gestures revisions={repo?.revisions} disabled={busy || !!modal} drop={drop}>
    <div className={'app ' + api.platform + (stack ? ' workspace' : ' classic') + (collapsed ? ' collapsed' : '')}>
    <div className="top-left">
      <RepositoryMenu repo={repo} recent={recent} samplePath={samplePath} disabled={busy}
        open={open} clone={() => ask('clone')} workspaces={() => ask('workspaces')} init={() => open(undefined, true)} sample={sample}
        forget={path => perform(async () => { await api.forget(path); setRecent(recent.filter(item => item !== path)) })}/>
    </div>
    {!collapsed && <Sidebar repo={repo} view={view} navigate={navigate} selection={selection} stack={stack} split={splitFiles}
      open={open} selected={selected} disabled={busy} guide={() => ask('guide')}
      setMark={name => selected && ask({ type: 'bookmark', name, rev: selected })}
      removeMark={name => ask({ type: 'deleteBookmark', name })}
      settings={() => ask('settings')} shortcuts={() => ask('shortcuts')}/>}
    <header className="toolbar">
      <IconButton title="Toggle sidebar" aria-pressed={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelLeft/></IconButton>
      <div className="view-switch">
        <button title="Workspace" aria-label="Workspace" aria-pressed={stack} onClick={() => layout(true)}><PanelsTopLeft/><span>Workspace</span></button>
        <button title="History view" aria-label="History view" aria-pressed={!stack} onClick={() => layout(false)}><GitGraph/><span>History</span></button>
      </div>
      <RevisionSearch repo={repo} text={query} mode={revset} field={search} change={searchFor}/>
      <div className="tools">
        <IconButton title="Command palette" disabled={!repo || busy} onClick={() => ask('palette')}><SquareTerminal/></IconButton>
        <IconButton title="Remotes" disabled={!repo || busy} onClick={() => ask('network')}><Cloud/></IconButton>
        <IconButton title="Operation log" disabled={!repo || busy} onClick={() => ask('timeline')}><HistoryIcon/></IconButton>
        <IconButton title="Refresh repository" disabled={busy || !repo} onClick={() => refresh()}>
          <RefreshCw size={16} className={busy ? 'spin' : ''}/>
        </IconButton>
        <span className="divider"/>
        <button className="btn plain" aria-label="Undo" title="Undo" disabled={busy || !repo} onClick={() => ask({ type: 'undo' })}><Undo2/><span>Undo</span></button>
        <IconButton title="Redo" disabled={!repo || busy} onClick={() => ask({type:'redo'})}><Redo2/></IconButton>
        <button className="btn primary" aria-label="New change" disabled={busy || !(selected || working)}
          onClick={() => action('new', selected || working!)}><Plus size={17}/><span>New change</span></button>
      </div>
    </header>

    <main ref={workspace} className={(view === 'Working copy' ? 'working-view' : '') + (expanded && selected ? ' expanded' : '')}
      style={{ '--split': split + '%' } as React.CSSProperties}>
      {repo ? <>
        {!(expanded && selected) && <History stack={stack} conflicted={conflicted} rows={rows} selected={selected} select={rev => setTarget(rev.commitId)}
          view={view} clear={() => navigate('History')} filter={filter}
          loadMore={expression ? (result.repo?.hasMore ? result.more : undefined) : repo.hasMore && view !== 'Working copy' ? () => refresh(false, true) : undefined}
          setFilter={name => { setFilter(name); setView('History') }} action={action}/>}
        {selected && <>
          {!stack && !expanded && view !== 'Working copy' && <div className="resize" tabIndex={0} role="separator" aria-label="Resize history"
            aria-valuenow={Math.round(split)} aria-valuemin={24} aria-valuemax={72}
            onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
            onDoubleClick={() => resize(51)}
            onKeyDown={e => {
              if (e.key === 'ArrowUp') resize(split - 3)
              if (e.key === 'ArrowDown') resize(split + 3)
            }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              const rect = workspace.current!.getBoundingClientRect()
              resize((e.clientY - rect.top) / rect.height * 100)
            }}/>}
          <Inspector rev={selected} busy={busy} action={action} stack={stack}
            split={splitFiles} selection={selection} revealFiles={revealFiles}
            expanded={expanded} toggle={() => setExpanded(!expanded)}/>
        </>}
      </> : <div className="welcome">
        <Logo/><h2>{busy ? 'Opening repository…' : 'Open a Jujutsu repository'}</h2>
        {!busy && <>
          <button className="btn primary" onClick={() => open()}><FolderOpen/>Open repository</button>
          <button className="btn" onClick={() => open(undefined, true)}><FolderPlus/>Initialize repository</button>
          <button className="btn" onClick={() => ask('clone')}><Cloud/>Clone repository</button>
          <button className="btn plain" onClick={sample}><Layers/>Open sample repository</button>
        </>}
      </div>}
      {repo?.stale && !error && !modal && <div className="alert" role="alert"><CircleAlert/>
        <div className="grow">This workspace is stale. The graph shows recorded history. Update the files on disk to continue editing.</div>
        <button className="btn small" disabled={busy} onClick={() => perform(() => load(api.workspace({type:'update'})))}>Update workspace</button>
      </div>}
      {result.error && !modal && !error && <div className="alert" role="alert"><CircleAlert/><div className="grow">{result.error}</div>
        <IconButton title="Clear revset" onClick={() => navigate('History')}><X/></IconButton></div>}
      {error && !modal && <div className="alert" role="alert"><CircleAlert/><div className="grow">{error}</div>
        <IconButton title="Dismiss" onClick={() => setError('')}><X/></IconButton></div>}
      {toast && !error && !modal && <div className="toast" role="status"><Check/>{toast}
        {toast !== 'Repository refreshed' && toast !== success.undo &&
          <button aria-label="Undo last edit" onClick={() => { notify(''); ask({ type: 'undo' }) }}>Undo</button>}
      </div>}
    </main>
    {modal === 'settings' ? <Settings close={close} preferences={prefs} update={setPrefs} repo={repo} version={version}/>
      : modal === 'guide' ? <Guide close={close}/>
      : modal === 'shortcuts' ? <Shortcuts close={close}/>
      : modal === 'palette' || modal === 'bisect' ? <Palette rev={selected} close={close} choose={choose} done={done} bisect={modal === 'bisect'}/>
      : modal === 'timeline' || modal === 'evolution' ? <TimelineDialog rev={selected} evolution={modal === 'evolution'} close={close} done={done}/>
      : modal === 'clone' || modal === 'network' ? <NetworkDialog repo={repo} clone={modal === 'clone'} close={close} done={done}/>
      : modal === 'conflict' ? selected && <ConflictDialog rev={selected} close={close} done={done}/>
      : modal === 'workspaces' || modal === 'sparse' ? repo && <WorkspaceDialog repo={repo} rev={selected} sparse={modal === 'sparse'} close={close}
          busy={busy} error={error} submit={task => perform(() => load(api.workspace(task)))}/>
      : modal === 'tags' ? selected && <TagsDialog rev={selected} busy={busy} error={error} run={run} close={close}/>
      : modal && <PromptDialog prompt={modal} repo={repo} busy={busy} error={error} close={close} run={run} init={path => open(path, true)}/>}
  </div></Gestures>
}

createRoot(document.getElementById('root')!).render(<App/>)
