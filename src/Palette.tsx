import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowRight, Search, SquareTerminal } from 'lucide-react'
import { api, Modal, shortId, subject, useAsync } from './ui'
import type { Action } from './History'
import type { Revision } from './types'

const Runner = lazy(() => import('./Runner'))
export type Tool = 'workspaces' | 'sparse' | 'network' | 'clone' | 'timeline' | 'revsets' | 'undo' | 'redo' | 'bisect'
const tools: [Tool, string, string][] = [
  ['network','Remotes','Git fetch, push and bookmark tracking'], ['clone','Clone repository','Git'],
  ['revsets','Search with revsets','Filter the change graph'], ['timeline','Operation log','Inspect and restore history'],
  ['undo','Undo','Reverse the latest operation'], ['redo','Redo','Reapply the last undo'],
  ['workspaces','Workspaces','Add, open, rename or forget'], ['sparse','Sparse checkout','Choose included paths'],
  ['bisect','Bisect','Find the first bad revision'],
]
const actions: [Action, string, string][] = [
  ['conflict','Resolve conflicts','Edit a three-way merge'], ['evolution','Change evolution','Recover an earlier version'],
  ['merge','Merge changes','Start a multi-parent change'], ['duplicate','Duplicate change','Copy edits onto a parent'],
  ['revert','Revert change','Create a reverse change'], ['tags','Tags','Create, move or delete tags'],
  ['absorb','Absorb edits','Distribute edits into ancestors'], ['restore','Restore files','Discard edits from this change'],
  ['rebase','Rebase','Change, stack or branch'], ['sign','Sign change','Use a signing key'], ['unsign','Unsign change','Remove the signature'],
  ['new','New change','Create a child'], ['describe','Describe','Edit the description'], ['edit','Edit change','Switch the working copy'],
  ['bookmark','Set bookmark','Point a bookmark here'], ['commit','Commit','Record working copy edits'],
  ['squash','Squash','Combine with the parent'], ['abandon','Abandon','Remove the change'],
]
const globalActions = new Set<Action>(['merge','duplicate','revert','tags','new','bookmark','evolution'])
export function Palette({ rev, close, choose, done, bisect }: {
  rev?: Revision; close: () => void; choose: (action: Action | Tool) => void; done: () => void; bisect?: boolean
}) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [command, setCommand] = useState<string | undefined>(bisect ? 'bisect run' : undefined)
  const list = useRef<HTMLDivElement>(null)
  const {result, error} = useAsync(api.catalog, 'catalog')
  const entries = [
    ...(rev ? actions.filter(([key]) => (globalActions.has(key) || !rev.immutable)
      && (key !== 'conflict' || rev.conflict) && (key !== 'commit' || rev.workingCopy)) : []),
    ...tools,
  ].map(([key,name,summary]) => ({name, summary, terminal: false, open: () => key === 'bisect' ? setCommand('bisect run') : choose(key)}))
  for (const {name,summary} of result || []) {
    entries.push({ name:'jj ' + name, summary, terminal:true, open:() => setCommand(name) })
  }
  const needle = query.trim().toLowerCase()
  const matches = entries.filter(item => needle.split(/\s+/).every(part =>
    (item.name + ' ' + item.summary).toLowerCase().includes(part)))
  if (needle) {
    const rank = (title: string) => title.toLowerCase().startsWith(needle) ? 0 :
      title.toLowerCase().startsWith('jj ' + needle) ? 1 : 2
    matches.sort((a, b) => rank(a.name) - rank(b.name))
  }
  const custom = query.trim().replace(/^jj\s+/, '')
  if (custom && !matches.some(item => item.name === 'jj ' + custom)) matches.push({ name:'jj ' + custom, summary:'Custom arguments or alias', terminal:true, open:() => setCommand(custom) })
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
  }, [index, query, command])
  if (command !== undefined) return <Suspense fallback={null}>
    <Runner rev={rev} initial={command} close={close} back={() => setCommand(undefined)} done={done}/>
  </Suspense>
  return <Modal title="Command palette" close={close}>
    <div className="palette">
      <div className="palette-search"><Search/><input aria-label="Find command" value={query}
        placeholder="Find an action or type jj …" spellCheck={false}
        onChange={e => { setQuery(e.target.value); setIndex(0) }}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            matches[index]?.open()
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((index + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
          }
        }}/></div>
      {rev && <div className="selection-note"><code>{shortId(rev)}</code> <span className="ellipsis">{subject(rev)}</span></div>}
      <div role="listbox" ref={list} className="palette-list scroll">
        {matches.map(({name,summary,terminal,open},i) =>
          <button type="button" key={i} role="option" aria-selected={index === i} tabIndex={-1} onClick={open}>
            {terminal ? <SquareTerminal/> : <ArrowRight/>}
            <span className={'ellipsis' + (terminal ? ' cli-name' : '')}>{name}</span>
            <small className="ellipsis">{summary}</small>
          </button>)}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="palette-footer">{result?.length || 'Loading'} jj commands <kbd>↑ ↓ Navigate　↵ Open　Esc Close</kbd></div>
    </div>
  </Modal>
}
