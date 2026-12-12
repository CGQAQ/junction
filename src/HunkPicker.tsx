import { useAsync, api } from './ui'
import type { Revision } from './types'

export function HunkPicker({ rev, path, header, lines, update }: {
  rev: Revision; path: string; header: string; lines?: number[]; update: (lines: number[]) => void
}) {
  const { result, error } = useAsync(async () => {
    const raw = await api.diff(rev.commitId, { path, status: 'M' })
    const patch = raw.split(/\r?\n/)
    const start = patch.indexOf(header)
    if (start < 0) throw new Error('Hunk changed. Refresh and try again.')
    const choices: { text: string; offset: number }[] = []
    let offset = 0
    for (const text of patch.slice(start + 1)) {
      if (text.startsWith('@@') || text.startsWith('diff --git ')) break
      if (/^[+-]/.test(text)) choices.push({ text, offset })
      if (/^[ +\-]/.test(text)) offset++
    }
    return choices
  }, rev.commitId + path + header)
  if (!result) return <p className={error && 'error'}>{error || 'Reading hunk…'}</p>
  const selected = new Set(lines ?? result.map(c => c.offset))
  return <>
    <div className="line-count"><code>{header}</code>
      <button className="btn plain small" type="button" onClick={() => update(selected.size === result.length ? [] : result.map(c => c.offset))}>
        {selected.size === result.length ? 'Clear' : 'Select all'}
      </button>
    </div>
    <div className="line-pick scroll">
      {result.map(({ text, offset }) => <label key={offset} className={text[0] === '+' ? 'add' : 'del'}>
        <input type="checkbox" checked={selected.has(offset)} onChange={() => {
          if (selected.has(offset)) selected.delete(offset)
          else selected.add(offset)
          update([...selected])
        }}/>{text}
      </label>)}
    </div>
    <p>Check both the deletion and addition to include a replacement.</p>
  </>
}
