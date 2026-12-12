import { useMemo, useRef, useState } from 'react'
import { Check, FileWarning, RotateCcw } from 'lucide-react'
import { conflictBlock } from './conflictTypes'
import type { Revision } from './types'
import { api, errorText, Modal, shortId, subject, useAsync } from './ui'
import './conflict.css'

const sides = ['left', 'base', 'right'] as const
const labels = { left: 'Left', base: 'Base', right: 'Right' }

export function ConflictDialog({ rev, close, done }: { rev: Revision; close: () => void; done: () => void }) {
  const revision = rev.commitId
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState<string>()
  const [whole, setWhole] = useState(false)
  const [busy, setBusy] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [failure, setFailure] = useState('')
  const editor = useRef<HTMLTextAreaElement>(null)
  const list = useAsync(async () => {
    const response = await api.conflict({ type: 'list', revision })
    if (response.type !== 'list' || !response.files.length) throw new Error('No unresolved files in this change.')
    return response.files
  }, revision)
  const entry = list.result?.find(f => f.path === selected) ?? list.result?.[0]
  const file = entry?.path ?? ''
  const { result: preview, error } = useAsync(async () => {
    if (!file || entry?.problem) return
    const response = await api.conflict({ type: 'preview', revision, file })
    if (response.type === 'preview') return response
  }, revision + file)

  const text = draft ?? preview?.merged ?? ''
  const dirty = !!preview && text !== preview.merged
  const { count, block } = useMemo(() => conflictBlock(text, preview?.markerLength ?? 7), [text, preview])
  const current = whole ? undefined : block
  const versions = preview && current ? {
    left: preview.left && current.left,
    base: preview.base && current.base,
    right: preview.right && current.right,
  } : preview
  const problem = failure || list.error || entry?.problem || error
  function update(value?: string) {
    setDraft(value)
    setDiscard(false)
    setFailure('')
  }
  function choose(side: typeof sides[number]) {
    if (!versions) return
    update(current ? text.slice(0, current.start) + versions[side] + text.slice(current.end) : versions[side])
  }
  function cancel() {
    if (busy) return
    if (dirty) return setDiscard(true)
    close()
  }
  async function save() {
    if (busy || !preview || !dirty || count) return
    setBusy(true)
    try {
      await api.conflict({ type: 'apply', revision, file, text })
      done()
    } catch (e) {
      setFailure(errorText(e))
      setBusy(false)
    }
  }

  return <Modal title="Resolve conflicts" close={cancel}>
    <div className="conflict-editor">
      <div className="conflict-target">
        <code>{shortId(rev)}</code><span className="ellipsis">{subject(rev)}</span>
        <span className="spacer"/>
        {list.result && <><FileWarning size={16}/>
          <span>{list.result.length} conflicted {list.result.length === 1 ? 'file' : 'files'}</span>
          <select aria-label="Conflicted file" value={file} disabled={busy || dirty}
            title={dirty ? 'Apply or reset your edits before switching files' : file}
            onChange={e => { setSelected(e.target.value); update(); setWhole(false) }}>
            {list.result.map(f => <option key={f.path} value={f.path}>{f.path}</option>)}
          </select>
        </>}
      </div>
      {preview && versions ? <>
        <div className="conflict-bar">
          <div className="conflict-modes">
            <button aria-pressed={!!current} disabled={!block} onClick={() => setWhole(false)}>Next conflict</button>
            <button aria-pressed={!current} onClick={() => setWhole(true)}>Whole file</button>
          </div>
          <span className="dim">{current ? 'Choose a version for this block, or edit the result.' : 'Choosing a version replaces the entire result.'}</span>
        </div>
        <div className="conflict-previews">
          {sides.map(side => <div key={side}>
            <div className="conflict-pane-title">
              <strong>{labels[side]}</strong>
              <button className="btn small" disabled={busy} onClick={() => choose(side)}>Use {side}</button>
            </div>
            <pre tabIndex={0} aria-label={labels[side] + ' preview'} className="scroll">
              {versions[side] || <i className="dim">Empty</i>}
            </pre>
          </div>)}
        </div>
        <div className="conflict-bar">
          <label htmlFor="merge-result">Result</label>
          {count > 0 ? <button className="btn small plain" onClick={() => {
            const area = editor.current!
            area.focus()
            const offset = text.slice(0, block?.start ?? 0).replace(/\r\n/g, '\n').length
            area.setSelectionRange(offset, offset)
          }}>{count} unresolved</button> : text ? <span className="conflict-ready"><Check size={14}/>Ready to apply</span>
            : <span className="danger">This will leave an empty file.</span>}
          <button className="btn small plain push" disabled={!dirty || busy} onClick={() => { update(); setWhole(false) }}>
            <RotateCcw/>Reset
          </button>
        </div>
        <textarea id="merge-result" ref={editor} value={text} disabled={busy} wrap="off" spellCheck={false} className="scroll"
          onChange={e => update(text.includes('\r\n') ? e.target.value.replace(/\n/g, '\r\n') : e.target.value)}/>
      </> : !problem && <p role="status">Loading conflict…</p>}
      {problem && <p role="alert" className="error">{problem}</p>}
      <div className="dialog-actions">
        {discard ? <>
          <span>Discard your edits to this resolution?</span><span className="spacer"/>
          <button className="btn" onClick={() => setDiscard(false)}>Keep editing</button>
          <button className="btn destructive" onClick={close}>Discard edits</button>
        </> : <>
          <button className="btn" disabled={busy} onClick={cancel}>Cancel</button>
          <button className="btn primary" disabled={!preview || !dirty || !!count || busy} onClick={save}>
            <Check size={15}/>{busy ? 'Applying…' : preview && !text ? 'Save empty file' : 'Apply resolution'}
          </button>
        </>}
      </div>
    </div>
  </Modal>
}
