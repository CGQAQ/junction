import type { Operation, Revision } from './types.ts'

export type Cargo =
  | { kind: 'files'; rev: Revision; paths: string[]; hunk?: string }
  | { kind: 'change'; rev: Revision }
  | { kind: 'bookmark'; rev: Revision; name: string }

export type Zone = 'above' | 'center' | 'below'
export type DropOperation = Extract<Operation, { type: 'bookmark' | 'moveFiles' | 'splitFiles' | 'combine' | 'reorder' | 'rebase' | 'merge' }>
export type Plan = { label: string; operation?: DropOperation }

export function zoneAt(ratio: number): Zone {
  return ratio < 0.23 ? 'above' : ratio > 0.77 ? 'below' : 'center'
}

export function planDrop(source: Cargo, target: Revision | 'split', zone: Zone, onto = false, mode: 'normal' | 'merge' | 'stack' = 'normal'): Plan {
  const revision = source.rev.commitId
  if (source.kind !== 'bookmark' && source.rev.immutable) return { label: 'Immutable source' }
  if (target === 'split') {
    if (source.kind !== 'files') return { label: 'Drop whole files here' }
    return {
      label: 'Split into a new change',
      operation: { type: 'splitFiles', paths: source.paths, revision, message: '', hunk: source.hunk },
    }
  }
  const destination = target.commitId
  const id = target.changeId.slice(0, 8)
  if (revision === destination) return { label: 'Choose a different change' }
  if (source.kind === 'bookmark') {
    return {
      label: 'Move bookmark to ' + id,
      operation: { type: 'bookmark', revision: destination, name: source.name, expectedTarget: revision },
    }
  }
  if (source.kind === 'change' && mode === 'merge') {
    if (/^0+$/.test(destination)) return { label: 'Root cannot be a merge parent' }
    return { label: 'Merge with ' + id, operation: { type: 'merge', revision, destination, message: '' } }
  }
  if (source.kind === 'change' && mode === 'stack') {
    return { label: 'Rebase stack onto ' + id, operation: { type: 'rebase', revision, destination, scope: 'subtree' } }
  }
  if (source.kind === 'change' && onto) {
    return { label: 'Rebase onto ' + id, operation: { type: 'rebase', revision, destination } }
  }
  if (target.immutable) return { label: 'Immutable change' }
  if (source.kind === 'files') {
    return {
      label: 'Move ' + (source.hunk ? 'hunk' : source.paths.length === 1 ? 'file' : 'files') + ' to ' + id,
      operation: { type: 'moveFiles', revision, destination, paths: source.paths, hunk: source.hunk },
    }
  }
  if (zone !== 'center') {
    // The log puts children above parents. jj calls that "after".
    const position = zone === 'above' ? 'after' : 'before'
    if (position === 'after' ? source.rev.parents.includes(destination) : target.parents.includes(revision)) {
      return { label: 'Already in this position' }
    }
    return {
      label: 'Insert ' + zone + ' ' + id,
      operation: { type: 'reorder', revision, destination, position },
    }
  }
  return {
    label: 'Squash into ' + id,
    operation: { type: 'combine', revision, destination, message: [target.description, source.rev.description].filter(Boolean).join('\n\n') },
  }
}
