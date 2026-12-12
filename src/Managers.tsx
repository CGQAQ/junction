import { useState } from 'react'
import { Check, FolderOpen, Plus, Tag, Trash2 } from 'lucide-react'
import { api, IconButton, Modal, shortId, subject, useAsync } from './ui'
import type { Operation, Repository, Revision, WorkspaceTask } from './types'

type Props = { busy: boolean; error: string; close: () => void }

export function WorkspaceDialog({ repo, rev, sparse, submit, busy, error, close }: Props & {
  repo: Repository; rev?: Revision; sparse: boolean; submit: (task: WorkspaceTask) => void
}) {
  const { result, error: failure } = useAsync(api.workspaces, repo.path)
  const [parent, setParent] = useState('')
  const [name, setName] = useState('')
  const [patterns, setPatterns] = useState<string>()
  const [revision, setRevision] = useState(rev?.commitId || '')
  const [task, setTask] = useState<'add' | 'rename' | 'forget'>()
  const paths = patterns ?? result?.patterns.join('\n') ?? ''
  const actions = <div className="dialog-actions">
    <button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
    {sparse && <button type="button" className="btn" disabled={busy} onClick={() => submit({type:'reset'})}>Include all files</button>}
    <button className={'btn ' + (task === 'forget' ? 'destructive' : 'primary')}
      disabled={busy || (sparse ? !paths.trim() : !name.trim() || (task === 'add' && (!parent || !revision)))}>
      {busy ? 'Working…' : sparse ? 'Apply patterns' : task === 'forget' ? 'Forget workspace' : task === 'rename' ? 'Rename' : 'Create and open'}
    </button>
  </div>
  return <Modal title={sparse ? 'Sparse checkout' : 'Workspaces'} close={close}>
    <form className="manager" onSubmit={event => {
      event.preventDefault()
      if (sparse) submit({type:'sparse', patterns: paths.split('\n').filter(Boolean)})
      else if (task === 'add') submit({type:task, name, parent, revision})
      else if (task) submit({type:task, name})
    }}>
      {sparse ? <>
        <label htmlFor="patterns">Included paths, one per line</label>
        <textarea spellCheck={false} id="patterns" value={paths} onChange={e => setPatterns(e.target.value)}/>
        <p>Only matching paths will be present on disk in this workspace. Other tracked files stay in the repository. A dot includes everything.</p>
        {actions}
      </> : <>
        <div className="scroll managed-list">{result?.items.map(item =>
          <div className="managed" key={item.name}>
            {item.current ? <Check size={16}/> : <FolderOpen size={16}/>}
            <div className="grow">
              <b>{item.name}</b><small className="ellipsis" title={item.path || ''}>{item.path || item.commitId.slice(0, 12)}</small>
            </div>
            {item.current ? <button type="button" className="btn small" disabled={busy} onClick={() => { setName(item.name); setTask('rename') }}>Rename</button> : <>
              <button type="button" className="btn small" disabled={busy || !item.path} onClick={() => submit({ type: 'switch', name: item.name })}>Open</button>
              <button type="button" className="btn plain small" disabled={busy} onClick={() => { setName(item.name); setTask('forget') }}>Forget</button>
            </>}
          </div>)}</div>
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => submit({type:'update'})}>Update stale workspace</button>
          <button type="button" className="btn" disabled={busy} onClick={() => { setTask('add'); setName('') }}><Plus/>Add workspace</button>
        </div>
        {task && <>
          {task === 'forget' ? <p>Stop tracking <strong>{name}</strong>? Its files will remain on disk.</p> : <>
            <label htmlFor="workspaceName">Workspace name</label>
            <input id="workspaceName" value={name} onChange={e => setName(e.target.value)} required/>
          </>}
          {task === 'add' && <>
            <label htmlFor="workspaceParent">Parent revision</label>
            <select id="workspaceParent" value={revision} onChange={e => setRevision(e.target.value)}>
              <option value="" disabled>Select a revision</option>
              {repo.revisions.map(r => <option key={r.commitId} value={r.commitId}>{shortId(r)} · {subject(r)}</option>)}
            </select>
            <label>New folder</label>
            <button type="button" disabled={busy} className="btn" onClick={async () => setParent(await api.choose() || '')}><FolderOpen/>Choose parent folder</button>
            {parent && <p>{parent}/{name}</p>}
          </>}
          {actions}
        </>}
      </>}
      {(error || failure) && <p role="alert" className="error">{error || failure}</p>}
    </form>
  </Modal>
}

export function TagsDialog({ rev, run, busy, error, close }: Props & { rev: Revision; run: (op: Operation) => void }) {
  const {result, error: failure} = useAsync(api.tags, 'tags')
  const [name, setName] = useState('')
  const [remove, setRemove] = useState('')
  const move = !!result?.some(t => t.name === name)
  return <Modal title="Tags" close={close}>
    <form className="manager" onSubmit={e => {
      e.preventDefault()
      if (remove) run({ type: 'deleteTag', name: remove })
      else if (name) run({type:'tag', revision:rev.commitId, name, move})
    }}>
      <div className="target"><code>{shortId(rev)}</code><span className="ellipsis">{subject(rev)}</span></div>
      <div className="managed-list scroll">{result?.map(t => <div key={t.name} className="managed">
        <Tag size={14}/><div className="grow ellipsis">{t.name}</div><code>{t.target.length === 1 ? t.target[0].slice(0,8) : 'Conflict'}</code>
        <button type="button" className="btn small" onClick={() => {setRemove('');setName(t.name)}}>Move</button>
        <IconButton title={'Delete ' + t.name} onClick={() => setRemove(t.name)}><Trash2/></IconButton>
      </div>)}</div>
      {remove ? <p>Delete the local tag <b>{remove}</b>?</p> : <>
        <label htmlFor="tagName">Local tag</label>
        <input id="tagName" value={name} onChange={e => setName(e.target.value.trim())} placeholder="v1.0.0"/>
        <p>{move && 'Move this tag to the selected change. '}Tagged changes and their ancestors may become immutable.</p>
      </>}
      {(failure || error) && <p role="alert" className="error">{error || failure}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy} onClick={remove ? () => setRemove('') : close}>Cancel</button>
        <button className={'btn ' + (remove ? 'destructive' : 'primary')} disabled={busy || !result || (!remove && !name)}>
          {remove ? 'Delete tag' : move ? 'Move tag' : 'Create tag'}
        </button>
      </div>
    </form>
  </Modal>
}
