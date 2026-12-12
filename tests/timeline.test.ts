import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { jj } from '../desktop/jj.ts'
import { timeline } from '../desktop/timeline.ts'

async function workspace(t: TestContext) {
  const path = await mkdtemp(join(tmpdir(), 'junction-timeline-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  process.env.JJ_BINARY ||= fileURLToPath(new URL(process.platform === 'win32' ? '../.tools/jj.exe' : '../.tools/jj', import.meta.url))
  Object.assign(process.env, {
    JJ_CONFIG: '', JJ_USER: 'Test User', JJ_EMAIL: 'test@example.org',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
  })
  await jj(['git', 'init', '--colocate', '--', path])
  return path
}

async function list(path: string, revision?: string, limit = 100) {
  const result = await timeline(path, { type: 'list', revision, limit })
  assert.ok('entries' in result)
  return result
}

test('inspect and compare operations, revert a bookmark, and restore an earlier tree', async t => {
  const path = await workspace(t)
  const file = join(path, 'note.txt')
  await writeFile(file, 'before\n')
  await jj(['describe', '-m', 'First'], path)
  const before = await list(path)
  await writeFile(file, 'after\n')
  await jj(['bookmark', 'create', 'topic'], path)
  const { entries, head, hasMore } = await list(path, undefined, 2)
  assert.ok(hasMore)
  assert.equal(entries.length, 2)
  assert.equal(head, entries[0].id)
  const inspect = await timeline(path, { type: 'inspect', evolution: false, id: head })
  assert.ok('text' in inspect && inspect.text.includes('topic'))
  const diff = await timeline(path, { type: 'inspect', evolution: false, id: head, from: before.head })
  assert.ok('text' in diff && diff.text.includes('+after'))
  await timeline(path, { type: 'revert', id: head, head })
  assert.equal(await jj(['bookmark', 'list'], path), '')
  assert.equal(await readFile(file, 'utf8'), 'after\n')
  await timeline(path, { type: 'restore', id: before.head, head: (await list(path)).head })
  assert.equal(await readFile(file, 'utf8'), 'before\n')
})

test('recover a hidden version as an independent change without rewriting the current one', async t => {
  const path = await workspace(t)
  await writeFile(join(path, 'one'), 'first\n')
  await jj(['describe', '-m', 'Earlier'], path)
  const old = await jj(['log', '-G', '-r', '@', '-T', 'commit_id'], path)
  await writeFile(join(path, 'one'), 'second\n')
  await jj(['describe', '-m', 'Now'], path)
  const revision = await jj(['log', '-G', '-r', '@', '-T', 'commit_id'], path)
  const { entries, head } = await list(path, revision)
  assert.equal(entries[0].id, revision)
  assert.ok(entries.some(item => item.id === old && item.description.trim() === 'Earlier'))
  const patch = await timeline(path, { type: 'inspect', id: old, evolution: true })
  assert.ok('text' in patch && patch.text.includes('+Earlier'))
  const diff = await timeline(path, { type: 'inspect', id: revision, evolution: true, from: old })
  assert.ok('text' in diff && diff.text.includes('+second'))
  await timeline(path, { type: 'recover', id: old, head })
  assert.equal(await jj(['log', '-G', '-r', '@', '-T', 'commit_id'], path), revision)
  assert.match(await jj(['log', '-G', '-r', 'visible_heads()', '-T', 'description'], path), /Earlier/)
  assert.equal((await list(path, '0'.repeat(40))).entries.length, 1)
})

test('reject malformed IDs, root recovery, workspace deletion, and stale previews', async t => {
  const path = await workspace(t)
  const { head, entries } = await list(path)
  await assert.rejects(timeline(path, { type: 'inspect', id: '--help', evolution: false }), /operation ID/)
  await assert.rejects(timeline(path, { type: 'inspect', id: '@', evolution: true }), /commit ID/)
  await assert.rejects(timeline(path, { type: 'restore', id: entries.at(-1)!.id, head }), /root/)
  await assert.rejects(timeline(path, { type: 'revert', id: head, head }), /working-copy commit/)
  await writeFile(join(path, 'unsaved'), 'pending')
  await assert.rejects(timeline(path, { type: 'restore', id: head, head }), /changed/)
  assert.equal(await readFile(join(path, 'unsaved'), 'utf8'), 'pending')
})

test('integrate a detached operation and require its short ID before pruning history', async t => {
  const path = await workspace(t)
  const { head } = await list(path)
  const output = await jj(['--no-integrate-operation', 'bookmark', 'create', 'detached'], path, true)
  const short = output.match(/[a-f0-9]{12,}$/m)?.[0]
  assert.ok(short, output)
  await timeline(path, { type: 'integrate', id: short, head })
  const id = (await list(path)).entries.find(entry => entry.id.startsWith(short))?.id
  assert.ok(id)
  assert.match(await jj(['bookmark', 'list'], path), /detached/)
  await jj(['describe', '-m', 'Later'], path)
  const current = await list(path)
  await assert.rejects(timeline(path, { type: 'abandon', id, head: current.head }), /Confirm/)
  await timeline(path, { type: 'abandon', id, head: current.head, confirmation: id.slice(0, 12) })
  assert.ok(!(await list(path)).entries.some(entry => entry.id === id))
})
