export type ConflictRequest =
  | { type: 'list'; revision: string }
  | { type: 'preview'; revision: string; file: string }
  | { type: 'apply'; revision: string; file: string; text: string }

export interface ConflictPreview {
  type: 'preview'
  left: string
  base: string
  right: string
  merged: string
  markerLength: number
}

export type ConflictResult =
  | { type: 'list'; files: { path: string; problem?: string }[] }
  | ConflictPreview
  | { type: 'applied' }

// A marker can be longer than seven characters when source text contains
// delimiter-like lines. Preserve the terminator metadata emitted by jj.
export function conflictBlock(text: string, width: number) {
  const pattern = '^(<{' + width + '}|[|]{' + width + '}|={' + width + '}|>{' + width + '})(?: [^\\n]*)?(?:\\r?\\n|$)'
  const markers = Array.from(text.matchAll(new RegExp(pattern, 'gm')))
  const [start, base, split, end] = markers
  const count = markers.filter(marker => marker[1][0] === '<').length
  if (!markers.length) return { count: 0 }
  if (markers.slice(0, 4).map(m => m[1][0]).join('') !== '<|=>') return { count: Math.max(1, count) }
  function part(from: RegExpExecArray, to: RegExpExecArray, label = from) {
    const lines = text.slice(from.index + from[0].length, to.index)
    return label[0].trimEnd().endsWith('(no terminating newline)') ? lines.replace(/\n$/, '') : lines
  }
  const block = {
    left: part(start, base), base: part(base, split), right: part(split, end, end),
    start: start.index, end: end.index + end[0].length,
  }
  return { count, block }
}
