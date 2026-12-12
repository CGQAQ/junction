export type Line = {
  kind: 'add' | 'del' | 'context' | 'hunk' | 'meta'
  old?: number
  next?: number
  text: string
}

export function parsePatch(raw: string) {
  const lines: Line[] = []
  let added = 0
  let removed = 0
  let old: number | undefined
  let next = 0

  const input = raw.split(/\r?\n/)
  if (input.at(-1) === '') input.pop()
  for (const text of input) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (hunk) {
      // Keep rename, mode, or binary metadata only for patches without hunks.
      if (old === undefined) lines.length = 0
      old = Number(hunk[1])
      next = Number(hunk[2])
      lines.push({ kind: 'hunk', text })
    } else if (old === undefined) {
      if (/^(?:diff --git |index |--- |\+\+\+ |$)/.test(text)) continue
      lines.push({ kind: 'meta', text })
      if (text === 'GIT binary patch') break
    } else if (text.startsWith('+')) {
      lines.push({ kind: 'add', next: next++, text: text.slice(1) })
      added++
    } else if (text.startsWith('-')) {
      lines.push({ kind: 'del', old: old++, text: text.slice(1) })
      removed++
    } else if (text.startsWith(' ') || text === '') {
      lines.push({ kind: 'context', old: old++, next: next++, text: text.slice(1) })
    } else {
      lines.push({ kind: 'meta', text })
    }
  }
  return { lines, added, removed }
}

export function splitLines(lines: Line[]) {
  const rows: { left?: Line; right?: Line }[] = []
  let left = 0
  let right = 0
  for (const line of lines) {
    if (line.kind === 'del' || line.kind === 'add') {
      const side = line.kind === 'del' ? 'left' : 'right'
      const index = side === 'left' ? left++ : right++
      rows[index] ??= {}
      rows[index][side] = line
    } else {
      // Align the panes again after a replacement with unequal line counts.
      rows.push({ left: line, right: line })
      left = right = rows.length
    }
  }
  return rows
}
