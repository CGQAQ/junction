import { useEffect, useMemo, useRef } from 'react'
import { AtSign, Bookmark, ChevronDown, GitGraph, GripVertical, Check, CircleAlert, Combine, Ellipsis, GitPullRequestArrow, Trash2, GitBranch, GitMerge, ListFilter, LockKeyhole, Pencil, SearchX } from 'lucide-react'
import { History as HistoryIcon, Tag, ShieldCheck, ListPlus } from 'lucide-react'
import { usePickup } from './Gestures'
import { Graph, layout } from './Graph'
import { api, Avatar, Dropdown, authorName, relativeTime, shortId, subject } from './ui'
import type { Revision } from './types'

export type ChangeAction = 'new' | 'describe' | 'commit' | 'edit' | 'bookmark' | 'rebase' | 'squash' | 'abandon'
  | 'merge' | 'duplicate' | 'revert' | 'absorb' | 'restore' | 'sign' | 'unsign'
export type Action = ChangeAction | 'evolution' | 'conflict' | 'palette' | 'tags'
export type View = 'History' | 'Working copy' | 'Conflicts'
export const filters = {
  'All changes': () => true,
  'Working copy': (r: Revision) => r.workingCopy,
  'Conflicts': (r: Revision) => r.conflict,
  'Bookmarked': (r: Revision) => !!r.bookmarks.length,
  'Merges': (r: Revision) => r.parents.length > 1,
  'Empty changes': (r: Revision) => r.empty,
  'Mutable changes': (r: Revision) => !r.immutable,
}
export type Filter = keyof typeof filters

export function matches(rev: Revision, query: string) {
  const source = [rev.changeId, rev.commitId, rev.author, rev.email, rev.description,
    ...rev.bookmarks, ...(rev.tags || []), rev.workingCopy ? '@ working copy' : ''].join(' ').toLowerCase()
  return query.toLowerCase().trim().split(/\s+/).every(word => source.includes(word))
}

function ChangeMenu({ rev, action }: { rev: Revision; action: (type: Action, rev: Revision) => void }) {
  return <Dropdown title={'Actions for ' + shortId(rev)} className="icon-btn row-menu" label={<Ellipsis/>}>
    <button onClick={() => action('new', rev)}><GitBranch/>New change on this</button>
    <button disabled={rev.immutable} onClick={() => action('describe', rev)}><Pencil/>Describe</button>
    {!rev.workingCopy && <button disabled={rev.immutable} onClick={() => action('edit', rev)}><AtSign/>Edit this change</button>}
    <button onClick={() => action('merge', rev)}><GitMerge/>Merge changes…</button>
    {rev.conflict && !rev.immutable && <button onClick={() => action('conflict', rev)}><CircleAlert/>Resolve conflicts</button>}
    <button onClick={() => action('evolution', rev)}><HistoryIcon/>Change evolution</button>
    <button onClick={() => action('tags', rev)}><Tag/>Tags…</button>
    <button onClick={() => action('bookmark', rev)}><Bookmark/>Set bookmark</button>
    {!rev.immutable && <>
      <hr/>
      <button onClick={() => action('rebase', rev)}><GitPullRequestArrow/>Rebase change…</button>
      <button disabled={rev.parents.length !== 1} onClick={() => action('squash', rev)}><Combine/>Squash into parent…</button>
      <button className="danger" onClick={() => action('abandon', rev)}><Trash2/>Abandon change…</button>
    </>}
    <hr/>
    <button onClick={() => action('palette', rev)}><ListPlus/>More actions…</button>
    <button onClick={() => api.copy(rev.changeId)}>Copy change ID</button>
    <button onClick={() => api.copy(rev.commitId)}>Copy commit ID</button>
  </Dropdown>
}

export function History({ rows, selected, select, action, filter, setFilter, view, clear, loadMore, stack, conflicted }: {
  stack: boolean
  conflicted: Set<string>
  rows: Revision[]
  selected?: Revision
  select: (rev: Revision) => void
  action: (type: Action, rev: Revision) => void
  filter: Filter
  setFilter: (name: Filter) => void
  view: View
  clear: () => void
  loadMore?: () => void
}) {
  const pickup = usePickup()
  const graph = useMemo(() => layout(rows), [rows])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('.selected')
    if (!row) return
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected?.commitId, view, filter, stack])
  const picker = <Dropdown title="Filter history" className={(stack ? 'filter-btn ' : 'icon-btn ') + (filter !== 'All changes' ? 'active' : '')}
    label={stack ? <>{filter}<ChevronDown size={14}/></> : <ListFilter size={16}/>}>
    <div className="caption">Show in history</div>
    {(Object.keys(filters) as Filter[]).map(name => <button key={name} onClick={() => setFilter(name)}>
      {name}{filter === name && <Check className="push"/>}
    </button>)}
  </Dropdown>
  const width = stack ? Math.max(44, ...graph.rows.map(row => 40 + row.lane * 19)) : graph.width
  return <section className={stack ? 'stack-view' : 'table-view'}>
    {stack && <header className="stack-head"><GitGraph/><h2>Change graph</h2><span className="count">{rows.length}</span>
      <div className="spacer"/>{picker}</header>}
    <div ref={list} className="history scroll" role="region" aria-label={stack ? 'Change graph' : view} data-pan
    onKeyDown={e => {
      if (e.target !== list.current && !(e.target as HTMLElement).classList.contains('change')) return
      const index = selected ? rows.indexOf(selected) : -1
      const next = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: rows.length - 1 }[e.key]
      if (next != null && rows[next]) {
        e.preventDefault()
        select(rows[next])
        list.current!.querySelectorAll<HTMLElement>('.change')[next].focus({ preventScroll: true })
      }
    }}>
    <div className="log" style={{ gridTemplateColumns: stack ? undefined : width + 'px var(--cols)' }}>
      {!stack && <div className="column-head">
        <span>Graph</span><span>Change ID</span><span>Description</span><span>Author</span><span>Time</span>{picker}
      </div>}
      {rows.map((rev, i) => {
        const active = rev.commitId === selected?.commitId
        const title = subject(rev)
        const lane = <Graph row={graph.rows[i]} width={width} height={stack ? 84 : 42}/>
        const id = <span className="hash" title={rev.changeId}><b>{rev.changePrefix}</b>{shortId(rev).slice(rev.changePrefix.length)}</span>
        const marks = <>
          {rev.signed && <ShieldCheck size={14} aria-label="Signed"/>}
          {rev.tags?.slice(0, 1).map(tag => <span key={tag} title={tag} className="badge"><Tag/>{tag}</span>)}
          {rev.conflict && <span className="badge conflict"><CircleAlert/>Conflict</span>}
          {rev.bookmarks.slice(0, 2).map(mark => <span key={mark} title={mark} className={'badge ' + bookmarkTone(mark)}
            {...(conflicted.has(mark) ? { onPointerDown: e => e.stopPropagation() } : pickup({ kind: 'bookmark', name: mark, rev }))}>
            <Bookmark/>{mark}
          </span>)}
          {rev.bookmarks.length > 2 && <span className="dim">+{rev.bookmarks.length - 2}</span>}
        </>
        const time = <time title={new Date(rev.timestamp).toLocaleString()}>{rev.parents.length ? relativeTime(rev.timestamp) : '—'}</time>
        const avatar = <span className="author" title={authorName(rev) + ' · ' + rev.email}>
          <Avatar rev={rev}/><span className="ellipsis">{authorName(rev)}</span>
        </span>
        return <div key={rev.commitId} data-drop={rev.commitId} data-locked={rev.immutable || undefined}
          style={{ '--lane': width + 'px' } as React.CSSProperties} className={'log-row' + (active ? ' selected' : '')}>
          {stack && lane}
          <button type="button" className="change" tabIndex={active ? 0 : -1} aria-pressed={active}
            {...pickup({ kind: 'change', rev })}
            onClick={() => select(rev)} onDoubleClick={() => !rev.immutable && action('describe', rev)}>
            {!stack && <>{lane}{id}</>}
            {!rev.immutable && <GripVertical className="grip" size={15}/>}
            <span className="subject">
              {rev.workingCopy && <span className="at" title="Working copy">@</span>}
              {!rev.workingCopy && rev.parents.length > 1 && <GitMerge className="dim" size={15}/>}
              {rev.immutable && <LockKeyhole size={13} className="dim"/>}
              <span className={'ellipsis' + (rev.workingCopy ? ' working' : !rev.description ? ' dim' : '')}
                title={rev.description || title}>{title}</span>
              {!stack && marks}
            </span>
            {stack ? <span className="card-meta">{avatar}{id}{marks}<span className="spacer"/>{time}</span>
              : <>{avatar}{time}</>}
          </button>
          <ChangeMenu rev={rev} action={action}/>
        </div>
      })}
    </div>
    {loadMore && <button className="btn show-more" onClick={loadMore}>Load older changes</button>}
    {!rows.length && <div className="empty">
      {view === 'Conflicts' ? <><Check/>No conflicts in the loaded changes</> : <><SearchX/>No matching changes</>}
      <button className="btn" onClick={clear}>Show history</button>
    </div>}
    </div>
  </section>
}

export function bookmarkTone(mark: string) {
  return /^(main|master|trunk)$/.test(mark) ? 'main' : mark.startsWith('fix') ? 'fix' : 'feature'
}
