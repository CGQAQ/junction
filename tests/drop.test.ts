import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planDrop, zoneAt } from '../src/drop.ts'
import type { Revision } from '../src/types.ts'

function rev(id: string, parents: string[] = [], immutable = false): Revision {
  return { changeId: id, changePrefix: id, commitId: id, description: 'Title ' + id, author: '', email: '',
    parents, immutable, bookmarks: [], timestamp: '', conflict: false, empty: false, workingCopy: false }
}
const source = { kind: 'change', rev: rev('a', ['b']) } as const
const other = rev('c')

test('change card edges insert children above or parents below, center squashes, bookmark rebases', () => {
  for (const [ratio, position] of [[0.12, 'after'], [0.9, 'before']] as const) {
    assert.deepEqual(planDrop(source, other, zoneAt(ratio)).operation,
      { type: 'reorder', position, revision: 'a', destination: 'c' })
  }
  assert.deepEqual(planDrop(source, other, zoneAt(0.5)).operation,
    { type: 'combine', revision: 'a', destination: 'c', message: 'Title c\n\nTitle a' })
  assert.equal(planDrop(source, other, 'center', true).operation?.type, 'rebase')
})

test('file and bookmark drops use the entire card and protect the source', () => {
  const files = { kind: 'files' as const, rev: source.rev, paths: ['hello.txt'] }
  assert.equal(planDrop(files, other, 'above').operation?.type, 'moveFiles')
  assert.equal(planDrop(files, 'split', 'center').operation?.type, 'splitFiles')
  assert.equal(planDrop({ ...files, hunk: '@@' }, 'split', 'center').operation?.type, 'splitFiles')
  assert.equal(planDrop(files, source.rev, 'below').operation, undefined)
  assert.deepEqual(planDrop({ kind: 'bookmark', name: 'main', rev: other }, rev('d', [], true), 'below').operation,
    { type: 'bookmark', name: 'main', revision: 'd', expectedTarget: 'c' })
})

test('invalid and redundant rewrites produce no operation', () => {
  assert.equal(planDrop(source, source.rev, 'center').operation, undefined)
  assert.equal(planDrop(source, rev('b'), 'above').operation, undefined)
  assert.equal(planDrop(source, rev('d', ['a']), 'below').operation, undefined)
  assert.equal(planDrop(source, rev('d', [], true), 'center').operation, undefined)
  assert.equal(planDrop({ kind: 'change', rev: rev('e', [], true) }, other, 'above').operation, undefined)
})

test('change modifiers select a stack rebase or a new merge even on immutable targets', () => {
  assert.deepEqual(planDrop(source, rev('b', [], true), 'above', false, 'stack').operation,
    { type: 'rebase', revision: 'a', destination: 'b', scope: 'subtree' })
  assert.equal(planDrop(source, other, 'center', false, 'merge').operation?.type, 'merge')
})
