import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { conflict } from '../desktop/conflict.ts'
import { jj, refresh } from '../desktop/jj.ts'
import { conflictBlock } from '../src/conflictTypes.ts'

const binary = fileURLToPath(new URL(process.platform === 'win32' ? '../.tools/jj.exe' : '../.tools/jj', import.meta.url))
if (existsSync(binary)) process.env.JJ_BINARY ||= binary

const file = 'src/β [1] $output.ts'
const base = 'top\nshared\nbase\nfooter\nend\n'
const left = 'first\nshared\nleft\nfooter\nend\n'
const right = 'top\nshared\nright\nfooter\nlast\n'
async function fixture(t: TestContext, extras = false) {
  const root = await mkdtemp(join(tmpdir(), 'junction conflicts '))
  t.after(() => rm(root, { recursive: true, force: true }))
  Object.assign(process.env, {
    JJ_USER: 'Test', JJ_EMAIL: 'test@example.org', JJ_CONFIG: '',
    XDG_CONFIG_HOME: root, GIT_CONFIG_GLOBAL: join(root, 'no-git-config'), GIT_CONFIG_NOSYSTEM: '1',
  })
  const dir = join(root, 'repo')
  await mkdir(join(dir, 'src'), { recursive: true })
  const command = (...args: string[]) => jj(args, dir)
  const current = async () => (await refresh(dir)).revisions.find(r => r.workingCopy)!
  const write = async (content: string, other: string) => {
    await writeFile(join(dir, file), content)
    await writeFile(join(dir, 'other'), other)
    if (extras) {
      await writeFile(join(dir, 'binary'), '\0' + other)
      const deleted = join(dir, 'deleted')
      if (other === 'left') await rm(deleted)
      else await writeFile(deleted, other)
      await writeFile(join(dir, 'blocks'), [other, 'middle', other, ''].join('\r\n'))
    }
  }
  await jj(['git', 'init', '--no-colocate', '--', dir])
  await write(base, 'base')
  await command('commit', '-m', 'Base')
  await write(left, 'left')
  await command('describe', '-m', 'Left')
  await command('bookmark', 'create', 'left')
  await command('new', '@-', '-m', 'Right')
  await write(right, 'right')
  await command('new', 'left', '@', '-m', 'Merge')
  const revision = (await current()).commitId
  return { dir, command, revision, current }
}

test('list and preview real merge inputs without rewriting a revision, then resolve one block and undo', async t => {
  const { dir, command, revision, current } = await fixture(t)
  const list = await conflict(dir, { type: 'list', revision })
  assert.equal(list.type, 'list')
  assert.deepEqual(list.files.map(f => f.path), ['other', file])
  const op = () => command('op', 'log', '-G', '-n', '1', '-T', 'id')
  const before = await op()
  const preview = await conflict(dir, { type: 'preview', revision, file })
  assert.equal(preview.type, 'preview')
  assert.equal(await op(), before)
  assert.equal(preview.base, base)
  assert.equal(preview.left, left)
  assert.equal(preview.right, right)
  const { count, block } = conflictBlock(preview.merged, preview.markerLength)
  assert.equal(count, 1)
  assert.ok(block)
  assert.equal(block.left, 'left\n')
  assert.equal(block.base, 'base\n')
  assert.equal(block.right, 'right\n')
  const text = preview.merged.slice(0, block.start) + block.left + preview.merged.slice(block.end)
  assert.equal(text, 'first\nshared\nleft\nfooter\nlast\n')
  await conflict(dir, { type: 'apply', revision, file, text })
  assert.equal(await readFile(join(dir, file), 'utf8'), text)
  const next = await current()
  assert.ok(next.conflict)
  const remaining = await conflict(dir, { type: 'list', revision: next.commitId })
  assert.equal(remaining.type, 'list')
  assert.deepEqual(remaining.files.map(f => f.path), ['other'])
  await assert.rejects(conflict(dir, { type: 'apply', revision, file, text }), /revision changed/)
  await command('undo')
  assert.equal((await current()).commitId, revision)
})

test('resolve a non-working-copy revision and retain missing final newlines', async t => {
  const { dir, command, revision } = await fixture(t)
  await command('new', 'left')
  const preview = await conflict(dir, { type: 'preview', revision, file: 'other' })
  assert.equal(preview.type, 'preview')
  const { block } = conflictBlock(preview.merged, preview.markerLength)
  assert.ok(block)
  assert.equal(block.base, 'base')
  assert.equal(block.right, 'right')
  const text = 'custom β\r\nno final newline'
  await conflict(dir, { type: 'apply', revision, file: 'other', text })
  assert.equal(await command('file', 'show', '-r', 'merges()', 'root-file:other'), text)
  assert.equal(await readFile(join(dir, 'other'), 'utf8'), 'left')
})

test('an empty result is one undoable edit to the selected file only', async t => {
  const { dir, revision, current, command } = await fixture(t)
  const before = await readFile(join(dir, 'other'))
  await conflict(dir, { type: 'apply', revision, file, text: '' })
  assert.equal(await readFile(join(dir, file), 'utf8'), '')
  assert.deepEqual(await readFile(join(dir, 'other')), before)
  const list = await conflict(dir, { type: 'list', revision: (await current()).commitId })
  assert.equal(list.type, 'list')
  assert.deepEqual(list.files.map(f => f.path), ['other'])
  await command('undo')
  assert.equal((await current()).commitId, revision)
})

test('reject unknown files, markers, malformed data and stale edits', async t => {
  const { dir, revision, current } = await fixture(t)
  const apply = (text: string) => conflict(dir, { type: 'apply', revision, file, text })
  await assert.rejects(conflict(dir, { type: 'preview', revision, file: 'all()' }), /no conflict/)
  await assert.rejects(conflict(dir, { type: 'preview', revision: '@', file }), /commit ID/)
  await assert.rejects(apply('a\0b'), /UTF-8/)
  await assert.rejects(apply('<<<<<<< left\ncontent\n'), /markers/)
  assert.equal((await current()).commitId, revision)
  await writeFile(join(dir, file), 'edited externally')
  await assert.rejects(apply('overwrite'), /revision changed/)
  assert.equal(await readFile(join(dir, file), 'utf8'), 'edited externally')
})

test('preserve CRLF across two blocks and reject binary and delete/modify conflicts', async t => {
  const { dir, revision, current } = await fixture(t, true)
  const preview = await conflict(dir, { type: 'preview', revision, file: 'blocks' })
  assert.equal(preview.type, 'preview')
  let result = preview.merged
  for (const side of ['left', 'right'] as const) {
    const { block, count } = conflictBlock(result, preview.markerLength)
    assert.ok(block)
    assert.equal(count, side === 'left' ? 2 : 1)
    result = result.slice(0, block.start) + block[side] + result.slice(block.end)
  }
  assert.equal(result, 'left\r\nmiddle\r\nright\r\n')
  await assert.rejects(conflict(dir, { type: 'preview', revision, file: 'deleted' }), /deletions/)
  await assert.rejects(conflict(dir, { type: 'apply', revision, file: 'binary', text: '' }), /UTF-8/)
  assert.equal((await current()).commitId, revision)
})
