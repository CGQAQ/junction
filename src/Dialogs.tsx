import { useState } from 'react'
import { ArrowRight, Bookmark, Check, Combine, File, FolderOpen, GitCommitHorizontal, GripVertical, Laptop, Moon, Plus, Sun } from 'lucide-react'
import type { Identity, Operation, Repository, Revision } from './types'
import { HunkPicker } from './HunkPicker'
import type { ChangeAction } from './History'
import { api, basename, CopyButton, errorText, Modal, mod, shortId, subject } from './ui'

export type Preferences = { theme: 'light' | 'dark' | 'system'; refresh: boolean }
export type Prompt =
  | { type: ChangeAction; rev: Revision; name?: string; destinationId?: string; stack?: boolean; paths?: string[] }
  | { type: 'combine'; rev: Revision; destination: Revision; message: string }
  | { type: 'splitFiles'; rev: Revision; paths: string[]; hunk?: string }
  | { type: 'deleteBookmark'; name: string }
  | { type: 'init'; path: string }
  | { type: 'undo' }
  | { type: 'redo' }

const labels = {
  redo: ['Redo last operation?', 'Redo operation'],
  merge: ['Merge changes', 'Create merge'],
  duplicate: ['Duplicate change', 'Duplicate'],
  revert: ['Revert change', 'Create reverse change'],
  absorb: ['Absorb edits', 'Absorb'],
  restore: ['Restore files', 'Restore'],
  sign: ['Sign change', 'Sign'],
  unsign: ['Remove signature?', 'Unsign'],
  combine: ['Squash changes', 'Squash changes'],
  splitFiles: ['Split into new change', 'Split files'],
  squash: ['Squash into parent', 'Squash changes'],
  abandon: ['Abandon change?', 'Abandon change'],
  rebase: ['Rebase change', 'Rebase'],
  commit: ['Commit working copy', 'Commit'],
  describe: ['Describe change', 'Save description'],
  new: ['New change', 'Create change'],
  edit: ['Edit change', 'Edit change'],
  bookmark: ['Set bookmark', 'Set bookmark'],
  deleteBookmark: ['Delete bookmark?', 'Delete bookmark'],
  undo: ['Undo last operation?', 'Undo operation'],
  init: ['Initialize repository?', 'Initialize'],
}
type Props = {
  prompt: Prompt; repo?: Repository; busy: boolean; error: string
  close: () => void; run: (op: Operation) => void; init: (path: string) => void
}
export function PromptDialog({ prompt, repo, busy, error, close, run, init }: Props) {
  const { type } = prompt
  const rev = 'rev' in prompt ? prompt.rev : undefined
  const parent = repo?.revisions.find(r => r.commitId === rev?.parents[0])
  const [destination, setDestination] = useState(('destinationId' in prompt && prompt.destinationId) ||
    (type === 'duplicate' || type === 'revert' ? repo?.revisions.find(r => r.workingCopy)?.commitId || '' : ''))
  const [others, setOthers] = useState<string[]>([])
  const [scope, setScope] = useState<'revision' | 'subtree' | 'branch'>('stack' in prompt && prompt.stack ? 'subtree' : 'revision')
  const [key, setKey] = useState('')
  const [subset, setSubset] = useState(type === 'restore')
  const [from, setFrom] = useState('')
  const [lines, setLines] = useState<number[]>()
  const [commitHunk, setCommitHunk] = useState(false)
  const hunk = prompt.type === 'splitFiles' ? prompt.hunk : undefined
  const paths = 'paths' in prompt ? prompt.paths : undefined
  const needsDestination = type === 'rebase' || type === 'duplicate' || type === 'revert' || type === 'merge'
  const editMessage = type === 'merge' || type === 'combine' || type === 'splitFiles' || type === 'squash' || type === 'describe' || type === 'commit' || type === 'new'
  const [message, setMessage] = useState(prompt.type === 'combine' ? prompt.message : type === 'new' || type === 'merge' || type === 'splitFiles' ? '' : type === 'squash'
    ? [parent?.description, rev?.description].filter(Boolean).join('\n\n') : rev?.description || '')
  const [mark, setMark] = useState('name' in prompt ? prompt.name || '' : '')
  const moving = repo?.bookmarks.some(bookmark => bookmark.name === mark.trim())
  const [title, label] = labels[type]
  const canSquash = parent && !parent.immutable && rev?.parents.length === 1
  const disabled = busy || (needsDestination && !destination) || lines?.length === 0 || (type === 'squash' && !canSquash) || ((type === 'commit' || commitHunk) && !message.trim()) || (type === 'bookmark' && !mark.trim())

  function submit() {
    if (disabled) return
    if (prompt.type === 'init') return init(prompt.path)
    if (prompt.type === 'deleteBookmark' || prompt.type === 'undo' || prompt.type === 'redo') return run(prompt)
    const revision = prompt.rev.commitId
    if (prompt.type === 'combine') return run({ type: 'combine', revision, destination: prompt.destination.commitId, message })
    if (prompt.type === 'splitFiles') return run({ type: commitHunk ? 'commit' : 'splitFiles', revision, paths: prompt.paths, message, hunk, lines })
    if (prompt.type === 'commit') return run({ type: 'commit', revision, message, paths: subset ? paths : undefined })
    if (prompt.type === 'merge') return run({ type: 'merge', revision, destination, others, message })
    if (prompt.type === 'duplicate' || prompt.type === 'revert') return run({ type: prompt.type, revision, destination })
    if (prompt.type === 'restore') return run({ type:'restore', revision, from:from || undefined, paths: subset ? paths : undefined })
    if (prompt.type === 'absorb') return run({ type: prompt.type, revision, paths: subset ? paths : undefined })
    if (prompt.type === 'sign') return run({ type: 'sign', revision, key: key.trim() })
    if (prompt.type === 'unsign') return run({ type: 'unsign', revision })
    if (prompt.type === 'bookmark') return run({ type: 'bookmark', revision, name: mark.trim() })
    if (prompt.type === 'edit' || prompt.type === 'abandon') return run({ type: prompt.type, revision })
    if (prompt.type === 'rebase') return run({ type: 'rebase', revision, destination, scope })
    run({ type: prompt.type, revision, message })
  }

  return <Modal title={commitHunk ? 'Commit selected lines' : hunk ? 'Split hunk' : title} close={close}>
    <form onSubmit={e => { e.preventDefault(); submit() }}>
      {rev && <div className="target">
        {type === 'new' && 'Parent'} <code>{shortId(rev)}</code><span className="ellipsis">{subject(rev)}</span>
      </div>}
      {prompt.type === 'combine' && <>
        <div className="target destination"><ArrowRight size={15}/><code>{shortId(prompt.destination)}</code>
          <span className="ellipsis">{subject(prompt.destination)}</span></div>
        <p>Moves all edits into the destination and removes the source change. Review the combined description below.</p>
      </>}
      {prompt.type === 'splitFiles' && <>
        <ul className="split-files scroll">{prompt.paths.map(path => <li key={path}>{path}</li>)}</ul>
        {hunk && <>
          <HunkPicker rev={prompt.rev} path={prompt.paths[0]} header={hunk} lines={lines} update={setLines}/>
          {rev?.workingCopy && <label className="choice"><input type="checkbox" checked={commitHunk} onChange={e => setCommitHunk(e.target.checked)}/>Commit selected lines and start a new working copy</label>}
        </>}
        {!commitHunk && <p>The new change becomes the parent. The original keeps its description and remaining edits.</p>}
      </>}
      {type === 'rebase' && <>
        <label>Move</label>
        <div className="theme-switch">{(['revision','subtree','branch'] as const).map(value =>
          <button type="button" className="btn small" aria-pressed={scope === value} key={value} onClick={() => setScope(value)}>
            {value === 'revision' ? 'Change' : value === 'subtree' ? 'Stack' : 'Branch'}
          </button>)}</div>
      </>}
      {needsDestination && <>
        <label htmlFor="onto">{type === 'merge' ? 'Second parent' : 'New parent'}</label>
        <select id="onto" value={destination} onChange={e => { setDestination(e.target.value); setOthers([]) }}>
          <option value="">Choose a change…</option>
          {repo?.revisions.filter(r => type === 'duplicate' || type === 'revert' || (r.commitId !== rev?.commitId && (type !== 'merge' || r.parents.length))).map(r =>
            <option key={r.commitId} value={r.commitId}>
              {shortId(r)} · {r.bookmarks.length ? r.bookmarks.join(', ') + ' · ' : ''}{subject(r).slice(0, 64)}
            </option>)}
        </select>
        {type === 'rebase' && <p>{scope === 'revision' ? 'Move only this change and rebase its children onto its original parents.' :
          scope === 'subtree' ? 'Move this change and all its descendants, including side branches.' :
            'Move the entire branch relative to the new parent’s ancestors.'} Conflicts may need resolution.</p>}
        {type === 'duplicate' && <p>Copy these edits into a new change on the chosen parent.</p>}
        {type === 'revert' && <p>Create a new change that reverses these edits on the chosen parent.</p>}
        {type === 'merge' && <>
          <details className="extra-parents"><summary>Additional parents ({others.length})</summary>
            <div className="scroll">{repo?.revisions.filter(r => r.commitId !== rev?.commitId && r.commitId !== destination && r.parents.length > 0)
              .map(r => <label className="choice ellipsis" key={r.commitId}><input type="checkbox" checked={others.includes(r.commitId)}
                onChange={e => setOthers(e.target.checked ? [...others, r.commitId] : others.filter(id => id !== r.commitId))}/>
                {shortId(r)} · {subject(r)}</label>)}</div>
          </details>
          <p>Start a working copy on all selected parents. Resolve any conflicts in the new change.</p>
        </>}
      </>}
      {(type === 'commit' || type === 'restore' || type === 'absorb') && !!paths?.length && <>
        <label className="choice"><input type="checkbox" checked={subset} onChange={e => setSubset(e.target.checked)}/>Only selected files ({paths.length})</label>
        {subset && <ul className="split-files scroll">{paths.map(path => <li key={path}>{path}</li>)}</ul>}
      </>}
      {type === 'restore' && <>
        <label htmlFor="restoreFrom">Restore from</label>
        <select id="restoreFrom" value={from} onChange={e => setFrom(e.target.value)}>
          <option value="">Parents of this change</option>
          {repo?.revisions.filter(r => r.commitId !== rev?.commitId).map(r =>
            <option key={r.commitId} value={r.commitId}>{shortId(r)} · {subject(r)}</option>)}
        </select>
        <p>{subset && paths?.length ? 'Replace the selected files' : 'Replace the entire file tree'} in this change with the source contents. Files absent from the source will be removed. Descendants may be rebased.</p>
      </>}
      {type === 'absorb' && <p>Move edits into mutable ancestors that last touched those lines. Unmatched edits stay here.</p>}
      {type === 'unsign' && <p>Rewrite this change without its signature and rebase descendants.</p>}
      {type === 'sign' && <>
        <label htmlFor="sign-key">Signing key (optional)</label>
        <input id="sign-key" value={key} onChange={e => setKey(e.target.value)} placeholder="Use configured key"/>
        <p>Uses your jj signing backend. For a terminal passphrase prompt, run jj sign from the command palette.</p>
      </>}
      {type === 'abandon' && <p>Removes this change and its bookmarks from history. Its descendants will be rebased onto its parents. Any edits in this change will leave the working copy.</p>}
      {type === 'squash' && (canSquash
        ? <p>Combines all edits into <code>{shortId(parent)}</code> and removes the selected change. Review the combined description below.</p>
        : <p className="error">Squashing requires a single, mutable parent in the loaded history.</p>)}
      {editMessage && (type !== 'squash' || canSquash) && <>
        <label htmlFor="message">Description {(type === 'new' || type === 'merge' || (type === 'splitFiles' && !commitHunk)) && <span className="dim">(optional)</span>}</label>
        <textarea id="message" value={message} onChange={e => setMessage(e.target.value)}
          placeholder="Describe this change…" disabled={busy} spellCheck={false}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit() }}/>
      </>}
      {type === 'new' && <p>Creates a child of the selected change and switches the working copy to it.</p>}
      {type === 'commit' && <p>{subset ? 'Keep unselected edits in the new working copy.' : 'Record all edits and start a new empty working copy.'}</p>}
      {type === 'edit' && <p>Switches your working copy to this change. Your current edits stay in their existing change.</p>}
      {type === 'bookmark' && <>
        <label htmlFor="mark">Bookmark name</label>
        <input id="mark" value={mark} disabled={busy} onChange={e => setMark(e.target.value)} placeholder="feat/search" spellCheck={false}/>
        {moving && <p>This moves the existing bookmark to the selected change.</p>}
      </>}
      {prompt.type === 'deleteBookmark' && <p>Delete <strong>{prompt.name}</strong>? This may also delete it on tracked remotes the next time you push.</p>}
      {type === 'redo' && <p>Reapply the most recently undone operation in {basename(repo!.path)}.</p>}
      {type === 'undo' && <p>Run <code>jj undo</code> in {basename(repo!.path)}. This can reverse an operation made outside Junction.</p>}
      {prompt.type === 'init' && <p>Create a colocated Jujutsu and Git repository in <strong>{prompt.path}</strong>? Any existing Git history will be imported.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy} className="btn" onClick={close}>Cancel</button>
        <button className={'btn ' + (type === 'deleteBookmark' || type === 'abandon' || type === 'restore' ? 'destructive' : 'primary')} disabled={disabled}>
          {busy ? 'Working…' : commitHunk ? 'Commit lines' : hunk ? 'Split lines' : type === 'bookmark' && moving ? 'Move bookmark' : label}
        </button>
      </div>
    </form>
  </Modal>
}

function AuthorSettings() {
  const [saved, setSaved] = useState<Identity>(() => JSON.parse(localStorage.identity || '{"name":"","email":""}'))
  const [name, setName] = useState(saved.name)
  const [email, setEmail] = useState(saved.email)
  const [error, setError] = useState('')
  async function save() {
    try {
      const next = { name: name.trim(), email: email.trim() }
      await api.setIdentity(next)
      localStorage.identity = JSON.stringify(next)
      setSaved(next)
      setName(next.name)
      setEmail(next.email)
      setError('')
    } catch (e) { setError(errorText(e)) }
  }
  return <form className="identity" onSubmit={e => { e.preventDefault(); void save() }}>
    <label htmlFor="author">Author for new changes</label>
    <div>
      <input id="author" placeholder="Name" value={name} onChange={e => setName(e.target.value)}/>
      <input type="email" aria-label="Author email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)}/>
      <button className="btn small" disabled={name === saved.name && email === saved.email}>Save</button>
    </div>
    <p className={error ? 'error' : 'dim'}>{error || 'Applies across Junction. Clear both fields to use your jj configuration.'}</p>
  </form>
}

export function Settings({ close, preferences, update, repo, version }: {
  close: () => void; preferences: Preferences; update: (prefs: Preferences) => void
  repo?: Repository; version?: string | null
}) {
  return <Modal title="Settings" close={close}>
    <label>Appearance</label>
    <div className="theme-switch">
      {([['light', Sun], ['dark', Moon], ['system', Laptop]] as const).map(([theme, Icon]) =>
        <button className="btn" key={theme} aria-pressed={preferences.theme === theme}
          onClick={() => update({ ...preferences, theme })}><Icon/>{theme}{theme === preferences.theme && <Check size={13}/>}</button>)}
    </div>
    <label className="pref"><input type="checkbox" checked={preferences.refresh}
      onChange={e => update({ ...preferences, refresh: e.target.checked })}/>Refresh when Junction regains focus</label>
    <AuthorSettings/>
    {repo && <>
      <label>Repository</label>
      <div className="target"><span className="ellipsis" title={repo.path}>{repo.path}</span><div className="spacer"/>
        <CopyButton label="Copy repository path" text={repo.path}/>
        <button className="btn small" onClick={() => api.reveal()}><FolderOpen/>Show folder</button>
      </div>
    </>}
    <p className="dim">Junction 0.2.0 · {version ? 'jj ' + version : 'jj unavailable'}</p>
  </Modal>
}

export function Shortcuts({ close }: { close: () => void }) {
  return <Modal title="Keyboard shortcuts" close={close}>
    {[
      ['Command palette', mod + 'Shift+P'], ['Revset search', mod + 'Shift+F'], ['Open repository', mod + 'O'], ['Search history', mod + 'K'], ['New change', mod + 'N'],
      ['Describe selection', mod + 'D'], ['Commit working copy', mod + 'Enter'], ['Refresh', mod + 'R'],
      ['Select adjacent change', '↑  ↓'], ['Toggle sidebar', mod + 'B'], ['Dismiss', 'Esc'],
    ].map(([name, key]) => <div className="shortcut" key={key}>{name}<kbd>{key}</kbd></div>)}
  </Modal>
}

export function Guide({ close }: { close: () => void }) {
  return <Modal title="Drag gestures" close={close}>
    <div className="gesture-guide">
      <div><File/>File or diff hunk<ArrowRight/><span>Move edits to a change</span></div>
      <div><Plus/>Files or hunk<ArrowRight/><span>Drop on Split to create a parent</span></div>
      <div><GripVertical/>Change<ArrowRight/><span>Drop at a card edge to reorder</span></div>
      <div><Combine/>Change<ArrowRight/><span>Drop in the center to squash</span></div>
      <div><GitCommitHorizontal/>Change<ArrowRight/><span>Rebase onto a bookmark</span></div>
      <div><Combine/>Shift + change<ArrowRight/><span>Create a merge</span></div>
      <div><GripVertical/>Alt + change<ArrowRight/><span>Rebase the whole stack</span></div>
      <div><Bookmark/>Bookmark<ArrowRight/><span>Move it to another change</span></div>
    </div>
    <p>Click a hunk header to select individual lines. Use {mod}click or Shift+click to pick multiple files. Release outside a target or press Esc to cancel.</p>
    <p>With the keyboard, press Space to pick up an item. Use ↑ ↓ to choose a change and ← → to choose a card edge or center. Press S to split files or hunks or Enter to drop.</p>
  </Modal>
}
