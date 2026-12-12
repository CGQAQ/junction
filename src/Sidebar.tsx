import {
  AtSign, CloudDownload, Folders, Bookmark, Check, ChevronsUpDown, CircleAlert, Ellipsis, FolderOpen, FolderPlus,
  GitGraph, Keyboard, Layers, Pencil, Plus, Settings2, Trash2, X, GripVertical, MousePointer2, GitCommitHorizontal,
} from 'lucide-react'
import { FileList, type FileSelection } from './Inspector'
import { usePickup } from './Gestures'
import type { Repository, Revision } from './types'
import { api, basename, Dropdown, IconButton, mod, shortId, subject } from './ui'
import { type View, bookmarkTone } from './History'

// Contour lines in the sidebar are decorative and scale with the window.
function Landscape() {
  return <svg className="landscape" viewBox="0 0 240 160" fill="none" aria-hidden>
    <defs>
      <linearGradient id="haze" x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".11"/>
        <stop offset="1" stopColor="currentColor" stopOpacity=".01"/>
      </linearGradient>
    </defs>
    <circle cx="159" cy="42" r="19" fill="currentColor" opacity=".09"/>
    <path d="M-10 68 Q34 64 68 78 T145 68 T253 39 V170 H-10Z" fill="url(#haze)"/>
    {Array.from({length: 25}, (_, i) => <path key={i} stroke="currentColor" strokeWidth=".85" opacity={.3 - i * .011}
      d={`M-10 ${68 + 4*i} C${45 + i*2} ${42 + 5*i} ${79 + i*3} ${117 + i*2} ${141 + i*2} ${71 + i*3} S230 ${32 + i*4} 258 ${47 + i*4}`}/>)}
    <path d="M-5 34 C72 45 58 103 151 98 S236 64 250 73 V170 H-5Z" fill="var(--sidebar)"/>
    <path d="M-5 34 C72 45 58 103 151 98 S236 64 250 73 V170 H-5Z" fill="url(#haze)"/>
    {Array.from({length: 33}, (_, i) => <path key={i} stroke="currentColor" strokeWidth=".82" opacity={.52 - i * .015}
      d={`M-5 ${34 + 3.8*i} C${72-i*1.5} ${45 + 2.8*i} ${58+i} ${103+i} ${151+i*1.6} ${98 + i*2.2} S236 ${64 + 3*i} 250 ${73 + 3.4*i}`}/>)}
  </svg>
}

export function Logo() {
  return <span className="logo"><Layers size={21} strokeWidth={2.2}/></span>
}

type Props = {
  repo?: Repository; view: View; samplePath: string; recent: string[]; disabled: boolean
  navigate: (view: View, target?: string) => void
  open: (path?: string) => void; init: () => void; sample: () => void; forget: (path: string) => void
  setMark: (name?: string) => void; removeMark: (name: string) => void
  settings: () => void; shortcuts: () => void; selected?: Revision
}
export function RepositoryMenu({ repo, recent, samplePath, disabled, open, init, sample, forget, clone, workspaces }:
  Pick<Props, 'repo' | 'recent' | 'samplePath' | 'disabled' | 'open' | 'init' | 'sample' | 'forget'> & { clone: () => void; workspaces: () => void }) {
  const other = recent.filter(path => path !== repo?.path)
  return <Dropdown className="switcher" title="Switch repository" direction="left" wide disabled={disabled} label={<>
      <Logo/>
      <span className="repo-name ellipsis" title={repo?.path}>
        <strong className="ellipsis">{repo ? basename(repo.path) : 'Junction'}</strong>
        <small>{!repo ? 'Choose repository' : repo.path === samplePath ? 'Sample repository' : 'Local repository'}</small>
      </span>
      <ChevronsUpDown className="push dim" size={16}/>
    </>}>
      <button onClick={() => open()}><FolderOpen/>Open repository<kbd>{mod}O</kbd></button>
      <button onClick={clone}><CloudDownload/>Clone repository</button>
      {repo && <button onClick={workspaces}><Folders/>Workspaces</button>}
      <button onClick={init}><FolderPlus/>Initialize repository</button>
      {repo && <button onClick={() => api.reveal()}><FolderOpen/>Show in file manager</button>}
      {repo?.path !== samplePath && !other.includes(samplePath) && <button onClick={sample}><Layers/>Open sample repository</button>}
      {!!other.length && <>
        <hr/><div className="caption">Recent repositories</div>
        {other.map(path => <div key={path} className="recent">
          <button className="grow" onClick={() => open(path)}>
            <span className="ellipsis">{basename(path)}<small className="ellipsis" title={path}>{path}</small></span>
          </button>
          <IconButton title="Remove from recent" onClick={() => forget(path)}><X/></IconButton>
        </div>)}
      </>}
      {repo && <><hr/><div className="current-repo"><Check/><span className="ellipsis" title={repo.path}>{repo.path}</span></div></>}
    </Dropdown>
}

export function Sidebar({ repo, view, disabled, navigate, open, selected, selection, stack, split, setMark, removeMark,
  settings, shortcuts, guide }: Omit<Props, 'samplePath' | 'recent' | 'init' | 'sample' | 'forget'> & {
  selection: FileSelection; stack: boolean; split: () => void; guide: () => void
}) {
  const pickup = usePickup()
  const conflicts = repo?.revisions.filter(r => r.conflict).length
  const nav = [
    ['History', GitGraph, undefined],
    ['Working copy', AtSign, repo?.changedFiles],
    ['Conflicts', CircleAlert, conflicts],
  ] as const
  const bookmarks = [...(repo?.bookmarks || [])].sort((a,b) =>
    Number(bookmarkTone(b.name) === 'main') - Number(bookmarkTone(a.name) === 'main'))
  return <aside>
    {stack && <section className="workspace-files">
      <header className="section-title">
        {selected?.workingCopy ? <span className="at">@</span> : <GitCommitHorizontal/>}
        <h2 className="ellipsis" title={selected && subject(selected)}>{!selected ? 'Files' : selected.workingCopy ? 'Working copy' : subject(selected)}</h2>
        {selected && <span className="hash push">{shortId(selected)}</span>}
      </header>
      <div className="caption file-caption">Changed files <span className="count">{selection.files?.length || 0}</span>
        {selection.paths.length > 1 && <span className="picked-count">{selection.paths.length} selected</span>}
      </div>
      {selected && selection.file ? <FileList rev={selected} selection={selection} split={split}/> :
        <div className="empty">{!selected ? 'Select a change to see its files' : selection.error || (selection.files ? 'No files changed' : 'Loading files…')}</div>}
    </section>}
    <div className="sidebar-body scroll" data-pan>
      {!stack && <>
      <div className="caption">Workspace</div>
      {nav.map(([name, Icon, count]) => (
        <button key={name} className="nav" aria-pressed={view === name} disabled={!repo} onClick={() => navigate(name)}>
          <Icon/>{name}{count !== undefined && <span className="count push">{count}</span>}
        </button>
      ))}
      </>}
      <div className="caption marks">Bookmarks
        <IconButton title="Create bookmark" className="push" disabled={!selected || disabled} onClick={() => setMark()}><Plus/></IconButton>
      </div>
      {bookmarks.map(mark => {
        const rev = repo?.revisions.find(r => r.commitId === mark.target)
        return <div key={mark.name} className="mark" data-drop={mark.target || undefined} data-onto="true">
        <button className="nav" {...pickup(rev ? { kind: 'bookmark', name: mark.name, rev } : undefined)} title={mark.target ? mark.name : 'Conflicted bookmark · ' + mark.name}
          onClick={() => navigate('History', mark.target || repo?.revisions.find(rev => rev.bookmarks.includes(mark.name))?.commitId)}>
          {rev && <GripVertical className="grip" size={14}/>}
          <Bookmark className={bookmarkTone(mark.name)}/><span className="ellipsis">{mark.name}</span>
          {!mark.target && <CircleAlert size={13} className="danger"/>}
        </button>
        <Dropdown title={'Manage ' + mark.name} label={<Ellipsis/>} direction="left" className="icon-btn">
          <button onClick={() => setMark(mark.name)} disabled={disabled || !selected}><Pencil/>Move to selection</button>
          <button onClick={() => removeMark(mark.name)} disabled={disabled} className="danger"><Trash2/>Delete bookmark</button>
        </Dropdown>
      </div>})}
      {!bookmarks.length && <div className="no-marks">No local bookmarks</div>}
    </div>
    {!stack && <Landscape/>}
    <button className="guide-btn" onClick={guide}><MousePointer2 size={15}/>Drag gestures<kbd>?</kbd></button>
    <div className="utilities">
      {stack ? <>
        <button className="nav" disabled={disabled} onClick={() => open()}><FolderOpen/>Open repository</button>
        <IconButton title="Keyboard shortcuts" onClick={shortcuts}><Keyboard/></IconButton>
        <IconButton title="Settings" onClick={settings}><Settings2/></IconButton>
      </> : <>
      <button className="nav" disabled={disabled} onClick={() => open()}><FolderOpen/>Open repository<kbd>{mod}O</kbd></button>
      <button className="nav" onClick={shortcuts}><Keyboard/>Keyboard shortcuts</button>
      <button className="nav" onClick={settings}><Settings2/>Settings</button>
      </>}
    </div>
  </aside>
}
