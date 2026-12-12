import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Bookmark, FolderOpen, Pencil, Plus, Tag, TextCursorInput, Trash2 } from 'lucide-react'
import type { Repository } from './types'
import type { NetworkRequest, NetworkResult, RefName } from './networkTypes'
import { api, basename, errorText, IconButton, Modal, useAsync } from './ui'
import './network.css'

type Props = { repo?: Repository; clone: boolean; close: () => void; done: (path?: string) => void }

export function NetworkDialog(props: Props) {
  return props.clone ? <Clone {...props}/> : <Remotes {...props}/>
}

function Clone({ close, done }: Props) {
  const [url, setUrl] = useState('')
  const [destination, pick] = useState('')
  const [busy, block] = useState(false)
  const [error, fail] = useState('')

  async function choose() {
    try {
      const folder = await api.choose()
      if (folder) { pick(folder); fail('') }
    } catch (e) { fail(errorText(e)) }
  }
  async function clone(form: FormData) {
    if (busy || !destination || !url.trim()) return
    block(true)
    fail('')
    try {
      await api.network({
        type: 'clone', url: url.trim(), destination,
        branch: String(form.get('branch')).trim() || undefined,
        depth: Number(form.get('depth')) || undefined,
      })
      done(destination)
    } catch (e) { fail(errorText(e)); block(false) }
  }

  return <Modal title="Clone repository" close={() => !busy && close()}>
    <form className="network" onSubmit={event => { event.preventDefault(); void clone(new FormData(event.currentTarget)) }}>
      <fieldset disabled={busy}>
        <label htmlFor="clone-url">Repository URL or local path</label>
        <input id="clone-url" required value={url} onChange={e => setUrl(e.target.value)}
          placeholder="https://github.com/owner/repository.git" spellCheck={false}/>
        <label>Destination</label>
        <div className="target">
          <span className="grow ellipsis" title={destination}>{destination || 'Select an empty folder'}</span>
          <button className="btn small" type="button" onClick={choose}><FolderOpen/>Choose folder</button>
        </div>
        <div className="network-pair">
          <div><label htmlFor="branch">Branch <span className="dim">(optional)</span></label>
            <input id="branch" name="branch" placeholder="Default branch" spellCheck={false}/></div>
          <div><label htmlFor="depth">Clone depth</label>
            <input type="number" min={1} id="depth" name="depth" placeholder="Full history"/></div>
        </div>
        <p>Creates a colocated Git and Jujutsu workspace in the selected folder.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={!destination || !url.trim()}>{busy ? 'Cloning…' : 'Clone repository'}</button>
        </div>
      </fieldset>
    </form>
  </Modal>
}

type Page = 'fetch' | 'push' | 'review' | 'add' | 'edit' | 'rename' | 'remove'
const key = (ref: RefName) => ref.kind + ':' + ref.name
const icon = (ref: RefName) => ref.kind === 'tag' ? <Tag size={15} aria-label="Tag"/> : <Bookmark size={15} aria-label="Bookmark"/>
const titles = {
  fetch: 'Git remotes', push: 'Git remotes', review: 'Review push', add: 'Add remote',
  edit: 'Edit remote URLs', rename: 'Rename remote', remove: 'Remove remote?',
}

function Remotes({ repo, close, done }: Props) {
  const [serial, reload] = useState(0)
  const { result, error: loadError } = useAsync(() => api.network({ type: 'list' }), String(serial))
  const [page, setPage] = useState<Page>('fetch')
  const [selected, selectRemote] = useState('origin')
  const [checked, selectRefs] = useState<string[]>([])
  const [filter, search] = useState('')
  const [scope, setScope] = useState<'' | 'tracked' | 'all'>('')
  const [preview, review] = useState<NetworkResult>()
  const [notice, notify] = useState('')
  const [error, fail] = useState('')
  const [busy, block] = useState(false)
  const remotes = result?.remotes || []
  const remote = remotes.find(item => item.name === selected) || remotes[0]
  const name = remote?.name || ''
  const refs = result?.refs || []
  const local = new Map(refs.filter(ref => !ref.remote).map(ref => [key(ref), ref]))
  const remoteRefs = refs.filter(ref => ref.remote === name)
  const publishable = [...local.values(), ...remoteRefs.filter(ref => ref.tracked && !local.has(key(ref)))]
  const chosen = publishable.filter(ref => checked.includes(key(ref))).map(({ kind, name }) => ({ kind, name }))
  const matches = (ref: RefName) => ref.name.toLowerCase().includes(filter.toLowerCase())
  const filterBox = <input type="search" className="network-filter" placeholder="Filter bookmarks and tags"
    aria-label="Filter bookmarks and tags" value={filter} onChange={event => search(event.target.value)}/>

  function visit(next: Page) {
    setPage(next)
    fail('')
    search('')
    notify('')
    if (next !== 'review') review(undefined)
  }
  function dismiss() {
    if (!busy && (result || loadError)) serial ? done() : close()
  }
  async function execute(request: NetworkRequest) {
    if (busy) return
    block(true)
    fail('')
    notify('')
    try {
      const response = await api.network(request)
      if (request.type === 'preview') {
        review(response)
        visit('review')
      } else {
        if (request.type === 'add') selectRemote(request.remote)
        if (request.type === 'rename') selectRemote(request.name)
        selectRefs([])
        visit('fetch')
        notify(response.output || (request.type === 'push' ? 'Push complete.' : 'Remote settings updated.'))
        reload(n => n + 1)
      }
    } catch (e) {
      if (request.type === 'push') visit('push')
      fail(errorText(e))
    } finally { block(false) }
  }

  function save(form: FormData) {
    const input = (key: string) => String(form.get(key) || '').trim()
    if (page === 'rename') return execute({ type: page, remote: name, name: input('remote') })
    if (page === 'remove') return execute({ type: page, remote: name })
    if (page === 'edit' || page === 'add') return execute({
      type: page, remote: page === 'add' ? input('remote') : name, url: input('url'), pushUrl: input('push') || undefined,
    })
  }

  return <Modal title={titles[page]} close={dismiss}>
    <div className="network">
      <fieldset disabled={busy}>
        {loadError ? <p role="alert" className="error">{loadError}</p> : !result ? <p>Reading remotes…</p>
          : page === 'review' ? <>
            <p>Review the changes from <strong>{repo ? basename(repo.path) : 'this repository'}</strong> to <strong>{name}</strong> before publishing.</p>
            <div className="network-endpoint">{preview?.endpoint}</div>
            <pre className="network-output scroll">{preview?.output}</pre>
            <div className="dialog-actions">
              <button className="btn" onClick={() => visit('push')}>Back</button>
              {preview?.confirmation && <button className="btn primary" onClick={() =>
                execute({ type: 'push', remote: name, refs: chosen, confirmation: preview.confirmation! })}>
                <ArrowUpFromLine/>{busy ? 'Pushing…' : 'Confirm push'}
              </button>}
            </div>
          </> : page !== 'fetch' && page !== 'push' ? (
            <form key={page} onSubmit={event => { event.preventDefault(); void save(new FormData(event.currentTarget)) }}>
              {(page === 'add' || page === 'rename') && <>
                <label htmlFor="remote-name">Remote name</label>
                <input name="remote" id="remote-name" required spellCheck={false}
                  defaultValue={page === 'rename' ? name : remote ? '' : 'origin'} placeholder="upstream"/>
              </>}
              {(page === 'add' || page === 'edit') && <>
                <label htmlFor="fetch-url">Fetch URL or local path</label>
                <input id="fetch-url" name="url" required spellCheck={false}
                  defaultValue={page === 'edit' ? remote.url : ''} placeholder="git@github.com:owner/repository.git"/>
                <label htmlFor="push-url">Push URL <span className="dim">(optional)</span></label>
                <input id="push-url" name="push" spellCheck={false} defaultValue={page === 'edit' ? remote.pushUrl : ''}
                  placeholder="Same as fetch URL"/>
              </>}
              {page === 'remove' && <p>Remove <strong>{name}</strong> and its remote bookmarks and tags from this repository? The server is unchanged.</p>}
              <div className="dialog-actions">
                <button type="button" className="btn" onClick={() => visit('fetch')}>Cancel</button>
                <button className={'btn ' + (page === 'remove' ? 'destructive' : 'primary')}>
                  {page === 'remove' ? 'Remove remote' : page === 'add' ? 'Add remote' : 'Save changes'}
                </button>
              </div>
            </form>
          ) : !remote ? <>
            <p>Add a Git remote to fetch branches, track bookmarks and publish changes.</p>
            <div className="dialog-actions">
              <button className="btn" onClick={dismiss}>Close</button>
              <button className="btn primary" onClick={() => visit('add')}><Plus/>Add remote</button>
            </div>
          </> : <>
            <div className="network-picker">
              <select className="grow" aria-label="Remote" value={name} onChange={event => {
                selectRemote(event.target.value)
                selectRefs([])
                visit('fetch')
              }}>{remotes.map(item => <option key={item.name}>{item.name}</option>)}</select>
              <IconButton title="Add remote" onClick={() => visit('add')}><Plus/></IconButton>
              <IconButton title="Edit URLs" onClick={() => visit('edit')}><Pencil/></IconButton>
              <IconButton title="Rename remote" onClick={() => visit('rename')}><TextCursorInput/></IconButton>
              <IconButton title="Remove remote" onClick={() => visit('remove')}><Trash2/></IconButton>
            </div>
            {remote.warning ? <p className="error">{remote.warning}</p> :
              <div className="network-endpoint">{page === 'push' ? remote.pushUrl || remote.url : remote.url}</div>}
            <div className="network-tabs">
              <button aria-pressed={page === 'fetch'} onClick={() => visit('fetch')}><ArrowDownToLine/>Fetch &amp; track</button>
              <button aria-pressed={page === 'push'} onClick={() => visit('push')}><ArrowUpFromLine/>Push</button>
            </div>
            {page === 'fetch' ? <>
              <div className="network-picker">
                <strong className="grow">Bookmarks &amp; tags</strong>
                <select aria-label="Fetch scope" value={scope} onChange={e => setScope(e.target.value as typeof scope)}>
                  <option value="">Configured refs</option>
                  <option value="all">All branches &amp; tags</option>
                  <option value="tracked">Tracked only</option>
                </select>
              </div>
              {remoteRefs.length > 8 && filterBox}
              <div className="network-list scroll">
                {remoteRefs.length === 0 && <p>Fetch to discover remote bookmarks and tags.</p>}
                {remoteRefs.filter(matches).map(ref => <div className="network-row" key={key(ref)}>
                  {icon(ref)}<span className="grow ellipsis" title={ref.name}>{ref.name}</span>
                  <code>{ref.id.slice(0, 8) || 'Conflict'}</code>
                  <button className="btn small" onClick={() => execute({
                    type: ref.tracked ? 'untrack' : 'track', remote: name, ref: { kind: ref.kind, name: ref.name },
                  })}>{ref.tracked ? 'Untrack' : 'Track'}</button>
                </div>)}
              </div>
            </> : <>
              <strong>Choose bookmarks and tags to push</strong>
              {publishable.length > 8 && filterBox}
              <div className="network-list scroll">
                {!publishable.length && <p>Create a local bookmark or tag to publish a change.</p>}
                {publishable.filter(matches).map(ref => <label className="network-row" key={key(ref)}>
                  <input type="checkbox" checked={checked.includes(key(ref))} disabled={!ref.id}
                    onChange={e => selectRefs(e.target.checked ? [...checked, key(ref)] : checked.filter(n => n !== key(ref)))}/>
                  {icon(ref)}
                  <span className="grow ellipsis" title={ref.name}>{ref.name}</span>
                  {ref.remote ? <span className="danger">Delete on remote</span> : <code>{ref.id.slice(0, 8) || 'Conflict'}</code>}
                </label>)}
              </div>
            </>}
            {notice && <pre role="status" className="network-output scroll">{notice}</pre>}
            <div className="dialog-actions">
              <button className="btn" onClick={dismiss}>Done</button>
              {page === 'fetch'
                ? <button className="btn primary" disabled={!!remote.warning} onClick={() =>
                  execute({ type: 'fetch', remote: name, scope: scope || undefined })}><ArrowDownToLine/>Fetch</button>
                : <button className="btn primary" disabled={!!remote.warning || !checked.length} onClick={() =>
                  execute({ type: 'preview', remote: name, refs: chosen })}>Preview push</button>}
            </div>
          </>}
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      {busy && <p className="dim" role="status">Working…</p>}
    </div>
  </Modal>
}
