import { useMemo, useState, type MouseEvent } from 'react'
import {
  AtSign, CircleAlert, Atom, BookmarkPlus, ChevronsDownUp, ChevronsUpDown, Columns2, FileCode2,
  FileText, Files, GripVertical, Plus, LockKeyhole, GitCommitHorizontal, Hash, Pencil, Rows2, WrapText,
} from 'lucide-react'
import { api, authorName, Avatar, basename, CopyButton, IconButton, useAsync } from './ui'
import type { Action } from './History'
import type { ChangedFile, Revision } from './types'
import { usePickup } from './Gestures'
import type { Cargo } from './drop'
import { parsePatch, splitLines, type Line } from './patch'

const statuses = { M: 'Modified', D: 'Deleted', A: 'Added', R: 'Renamed', C: 'Copied' }
function FileIcon({ name }: { name: string }) {
  const ext = name.split('.').pop()?.toLowerCase() || ''
  if (ext === 'tsx' || ext === 'jsx') return <Atom className="react-icon"/>
  if (ext === 'css' || ext === 'scss') return <Hash className="css-icon"/>
  if (ext === 'ts' || ext === 'js') return <span className={'file-ext ' + ext}>{ext.toUpperCase()}</span>
  if (/^(json|py|rs|go|rb|java|c|h|cpp|vue|html)$/.test(ext)) return <FileCode2 className="code-icon"/>
  return <FileText className="dim"/>
}

// Tokenize short lines as plain text. No repository content is interpreted as markup.
const tokens = /(?<comment>\/\/.*)|(?<string>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|(?<keyword>\b(?:import|from|as|export|const|let|return|function|class|interface|if|else|type|new|true|false|null|var|def|async|await|fn|pub|use|for|default|throw|try|catch)\b)|(?<number>\b\d+\b)|(?<function>\b\w+(?=\())/g
function highlight(text: string) {
  if (text.length > 600) return text
  const parts = []
  let start = 0
  for (const match of text.matchAll(tokens)) {
    const kind = Object.keys(match.groups!).find(key => match.groups![key])
    parts.push(text.slice(start, match.index), <span className={kind} key={match.index}>{match[0]}</span>)
    start = match.index + match[0].length
  }
  parts.push(text.slice(start))
  return parts
}

function CodeLine({ line, side, syntax, hunk }: { line?: Line; hunk?: Cargo; side?: 'left' | 'right'; syntax: boolean }) {
  const pickup = usePickup()
  if (!line) return <div className="code-line filler"/>
  const { kind, old, next, text } = line
  const meta = kind === 'hunk' || kind === 'meta'
  const draggable = kind === 'hunk' && hunk && hunk.kind === 'files'
  return <div className={'code-line ' + kind}
    {...(draggable ? { ...pickup({ ...hunk, hunk: text }), role: 'button', tabIndex: 0, title: 'Drag hunk to a change or click to select lines', 'aria-label': 'Move hunk ' + text } : {})}>
    {draggable && <GripVertical size={14} className="grip"/>}
    {side !== 'right' && <span className="line-number">{old}</span>}
    {side !== 'left' && <span className="line-number">{next}</span>}
    <span className="sign">{kind === 'add' ? '+' : kind === 'del' ? '−' : ''}</span>
    <span className="source">{meta || !syntax ? text : highlight(text)}</span>
  </div>
}

function Code({ lines, split, wrap, syntax, hunk }: { hunk?: Cargo; lines: Line[]; split: boolean; wrap: boolean; syntax: boolean }) {
  const [limit, setLimit] = useState(2000)
  const visible = lines.slice(0, limit)
  return <div className={'patch scroll' + (wrap || split ? ' wrap' : '')}>
    {split ? splitLines(visible).map(({ left, right }, i) => <div className="pair" key={i}>
      <CodeLine hunk={hunk} line={left} syntax={syntax} side="left"/>
      <CodeLine hunk={hunk} line={right} syntax={syntax} side="right"/>
    </div>) : <div className="unified">
      {visible.map((line, i) => <CodeLine hunk={hunk} line={line} key={i} syntax={syntax}/>)}
    </div>}
    {lines.length > visible.length && <button className="btn show-more" onClick={() => setLimit(limit + 2000)}>Show more lines</button>}
  </div>
}

function Diff({ file, rev }: { file: ChangedFile; rev: Revision }) {
  const id = rev.commitId
  const hunk: Cargo | undefined = !rev.immutable && !rev.conflict && file.status === 'M'
    ? { kind: 'files', rev, paths: [file.path] } : undefined
  const [split, setSplit] = useState(localStorage.diffStyle === 'split')
  const [wrap, setWrap] = useState(localStorage.wrap === 'true')
  const key = id + ':' + file.path
  const { result, error } = useAsync(() => api.diff(id, file), key)
  const patch = useMemo(() => result !== undefined ? parsePatch(result) : null, [result])
  const syntax = /\.(jsx?|tsx?|css|html|rs|vue|json|cpp|java|go|c|h|py)$/i.test(file.path)
  return <section className="diff">
    <div className="file-head">
      <FileIcon name={file.path}/>
      <span className="path ellipsis" title={file.path}>
        {file.previousPath && file.previousPath + ' → '}{file.path}
      </span>
      <CopyButton label="Copy file path" text={file.path}/>
      {patch && <span className="stats"><b>+{patch.added}</b><b>−{patch.removed}</b></span>}
      <div className="spacer"/>
      <IconButton title="Wrap lines" disabled={split} aria-pressed={wrap || split} onClick={() => {
        localStorage.wrap = String(!wrap)
        setWrap(!wrap)
      }}><WrapText/></IconButton>
      <div className="segment">
        <IconButton title="Unified diff" aria-pressed={!split} onClick={() => { setSplit(false); localStorage.diffStyle = 'unified' }}><Rows2/></IconButton>
        <IconButton title="Split diff" aria-pressed={split} onClick={() => { setSplit(true); localStorage.diffStyle = 'split' }}><Columns2/></IconButton>
      </div>
    </div>
    {patch?.lines.length
      ? <Code hunk={hunk} key={key} lines={patch.lines} split={split} wrap={wrap} syntax={syntax}/>
      : <div className="empty">{error || (patch ? 'No textual changes' : 'Loading diff…')}</div>}
  </section>
}

export function useFiles(rev: Revision | undefined, refreshKey: number) {
  const key = rev?.commitId + ':' + refreshKey
  const { result: files, error } = useAsync(() => rev ? api.files(rev.commitId) : Promise.resolve([]), key)
  const [selection, set] = useState<{ key: string; paths: string[]; anchor: number }>()
  const current = selection?.key === key ? selection : undefined
  const paths = current?.paths || (files?.[0] ? [files[0].path] : [])
  const file = files?.find(f => f.path === paths.at(-1)) || files?.[0]
  function select(index: number, event: MouseEvent) {
    if (!files) return
    const path = files[index].path
    const anchor = current?.anchor ?? 0
    if (event.shiftKey) {
      const group = files.slice(Math.min(anchor, index), Math.max(anchor, index) + 1)
      set({ key, paths: (index < anchor ? group.reverse() : group).map(f => f.path), anchor })
    } else if (event.ctrlKey || event.metaKey) {
      const next = paths.includes(path) ? paths.filter(p => p !== path) : [...paths, path]
      set({ key, paths: next.length ? next : [path], anchor: index })
    } else {
      set({ key, paths: [path], anchor: index })
    }
  }
  return { files, file, paths, select, error }
}
export type FileSelection = ReturnType<typeof useFiles>

export function FileList({ selection, rev, split }: { selection: FileSelection; rev: Revision; split: () => void }) {
  const { files, paths, select } = selection
  const pickup = usePickup()
  return <div className="file-group">
    <div className="file-list scroll" aria-label="Changed files" role="region" data-pan>
      {files?.map((file, i) => {
        const name = basename(file.path)
        const folder = file.path.slice(0, -name.length).replace(/[\\/]$/, '')
        const on = paths.includes(file.path)
        return <button key={file.path} onClick={event => select(i, event)} aria-pressed={on}
          {...pickup({ kind: 'files', rev, paths: on ? paths : [file.path] })}
          title={statuses[file.status] + ' · ' + file.path}>
          {rev.immutable ? <LockKeyhole className="dim"/> : <GripVertical className="grip"/>}
          <FileIcon name={name}/>
          <span className="file-label"><span className="file-name ellipsis">{name}</span>
            {folder && <span className="folder ellipsis">{folder}</span>}</span>
          <span className={'file-status ' + file.status}>{file.status}</span>
        </button>
      })}
    </div>
    {!rev.immutable && <button data-drop="split" className="split-zone" onClick={split}
      title="Drag files or a hunk here, or click to split selected files">
      <Plus size={15}/>{paths.length > 1 ? 'Split ' + paths.length + ' files' : 'Split into new change'}
    </button>}
  </div>
}

function Details({ rev }: { rev: Revision }) {
  return <div className="details scroll">
    <div className="detail-author">
      <Avatar rev={rev}/><strong>{authorName(rev)}</strong> {rev.email}
      <span>·</span>{new Date(rev.timestamp).toLocaleString()}
    </div>
    <p>{rev.description || '(no description)'}</p>
    <div>Change ID <code>{rev.changeId}</code><CopyButton label="Copy change ID" text={rev.changeId}/></div>
    <div>Commit ID <code>{rev.commitId}</code><CopyButton label="Copy commit ID" text={rev.commitId}/></div>
    {rev.parents.map(p => <div key={p}>Parent <code>{p}</code><CopyButton label="Copy parent ID" text={p}/></div>)}
    {rev.signed && <div>Cryptographically signed</div>}
    {!!rev.tags?.length && <div>Tags <code>{rev.tags.join(', ')}</code></div>}
    {rev.bookmarks.length > 0 && <div>Bookmarks <code>{rev.bookmarks.join(', ')}</code></div>}
  </div>
}

export function Inspector({ rev, action, expanded, toggle, busy, selection, stack, split, revealFiles }: {
  rev: Revision; action: (type: Action, rev: Revision) => void; expanded: boolean
  toggle: () => void; busy: boolean; selection: FileSelection; stack: boolean; split: () => void; revealFiles: number
}) {
  const { files, error, file } = selection
  const [detailsKey, show] = useState<number>()
  const details = detailsKey === revealFiles
  return <section className="inspector">
    <div className="inspector-head">
      <button className="tab" aria-pressed={!details} onClick={() => show(undefined)}>
        Changes {files && <span className="count">{files.length}</span>}
      </button>
      <button className="tab" aria-pressed={details} onClick={() => show(revealFiles)}>Details</button>
      <div className="spacer"/>
      {rev.conflict && !rev.immutable && <button className="btn small resolve-btn" disabled={busy}
        aria-label="Resolve conflicts" title="Resolve conflicts" onClick={() => action('conflict', rev)}><CircleAlert/><span>Resolve</span></button>}
      <IconButton title="Set bookmark" disabled={busy} onClick={() => action('bookmark', rev)}><BookmarkPlus/></IconButton>
      {!rev.immutable && <>
        <button className="btn small" disabled={busy} onClick={() => action('describe', rev)}><Pencil/>Describe</button>
        {rev.workingCopy
          ? <button className="btn small" disabled={busy} onClick={() => action('commit', rev)}><GitCommitHorizontal/>Commit</button>
          : <button className="btn small" disabled={busy} onClick={() => action('edit', rev)}><AtSign/>Edit change</button>}
      </>}
      <span className="divider"/>
      <IconButton title={expanded ? 'Restore history' : 'Expand inspector'} onClick={toggle}>
        {expanded ? <ChevronsDownUp/> : <ChevronsUpDown/>}
      </IconButton>
    </div>
    {details ? <Details rev={rev}/> : file ? <div className="files">
        {!stack && <FileList rev={rev} selection={selection} split={split}/>}
        <Diff rev={rev} file={file}/>
      </div>
      : <div className="empty"><Files/>{error || (files ? 'This change has no file changes.' : 'Loading files…')}</div>}
  </section>
}
