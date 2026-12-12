import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePatch, splitLines } from '../src/patch.ts'

test('hunks reset both line numbers, preserving whitespace and header-like content', () => {
  const patch = [
    'diff --git a/file b/file', 'old mode 100644', 'new mode 100755',
    'index a..b', '--- a/file', '+++ b/file',
    '@@ -2,3 +2,4 @@ function', '   keep', '--- old', '+++ changed', '+', ' ',
    '@@ -20 +21 @@', '-old', '+new', '\\ No newline at end of file', '',
  ].join('\r\n')
  assert.deepEqual(parsePatch(patch), {
    added: 3, removed: 2,
    lines: [
      { kind: 'hunk', text: '@@ -2,3 +2,4 @@ function' },
      { kind: 'context', old: 2, next: 2, text: '  keep' },
      { kind: 'del', old: 3, text: '-- old' },
      { kind: 'add', next: 3, text: '++ changed' },
      { kind: 'add', next: 4, text: '' },
      { kind: 'context', old: 4, next: 5, text: '' },
      { kind: 'hunk', text: '@@ -20 +21 @@' },
      { kind: 'del', old: 20, text: 'old' },
      { kind: 'add', next: 21, text: 'new' },
      { kind: 'meta', text: '\\ No newline at end of file' },
    ],
  })
})

test('accepts zero-length ranges, empty patches, and missing final newlines', () => {
  assert.deepEqual(parsePatch('').lines, [])
  assert.deepEqual(parsePatch('@@ -0,0 +1 @@\n+a').lines[1], { kind: 'add', next: 1, text: 'a' })
  assert.deepEqual(parsePatch('@@ -1 +0,0 @@\n-b').lines[1], { kind: 'del', old: 1, text: 'b' })
})

test('binary, mode-only, and rename-only patches retain useful metadata', () => {
  for (const meta of [
    ['Binary files a/a and b/b differ'],
    ['old mode 100644', 'new mode 100755'],
    ['rename from a', 'rename to b'],
  ]) {
    const patch = ['diff --git a/a b/b', 'index abc..def', ...meta].join('\n')
    assert.deepEqual(parsePatch(patch), {
      lines: meta.map(text => ({ kind: 'meta', text })), added: 0, removed: 0,
    })
  }
})

test('split view aligns unequal replacement blocks and mirrors context, hunk and metadata', () => {
  const { lines } = parsePatch('@@ -1,4 +1,4 @@\n-a\n-b\n+c\n keep\n-d\n+e\n+f\n\\ No newline at end of file')
  const [hunk, a, b, c, keep, d, e, f, meta] = lines
  assert.deepEqual(splitLines(lines), [
    { left: hunk, right: hunk },
    { left: a, right: c },
    { left: b },
    { left: keep, right: keep },
    { left: d, right: e },
    { right: f },
    { left: meta, right: meta },
  ])
})
