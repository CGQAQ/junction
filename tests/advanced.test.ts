import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { diff, files, jj, open, refresh, run } from '../desktop/jj.ts'
import { tags, workspace, workspaces } from '../desktop/workspaces.ts'
import type { Repository } from '../src/types.ts'

process.env.JJ_BINARY ||= fileURLToPath(new URL(process.platform === 'win32' ? '../.tools/jj.exe' : '../.tools/jj', import.meta.url))

function current(repo: Repository) {
  const revision = repo.revisions.find(row => row.workingCopy)
  assert.ok(revision)
  return revision
}

async function setup(t: TestContext) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'junction advanced ')))
  t.after(() => rm(parent, { recursive: true, force: true }))
  Object.assign(process.env, {
    JJ_CONFIG: '', JJ_USER: 'Test User', JJ_EMAIL: 'tester@example.org',
    XDG_CONFIG_HOME: join(parent, 'config'), GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1',
  })
  const path = join(parent, 'main')
  await mkdir(path)
  await open(path, true)
  await writeFile(join(path, 'a.txt'), 'first\n')
  await writeFile(join(path, 'b.txt'), 'second\n')
  await jj(['commit', '-m', 'Base'], path)
  const base = current(await refresh(path)).parents[0]
  async function branch(name: string, onto = base) {
    await run(path, { type: 'new', revision: onto, message: name })
    await writeFile(join(path, name + '.txt'), name + '\n')
    return current(await refresh(path))
  }
  return { path, parent, base, branch }
}

test('revision queries filter by expression, page results and reject invalid input', async t => {
  const { path, base, branch } = await setup(t)
  const left = await branch('Left')
  const right = await branch('Right')
  const result = await refresh(path, 2, '::@')
  assert.deepEqual(result.revisions.map(r => r.commitId), [right.commitId, base])
  assert.ok(result.hasMore)
  const query = await refresh(path, 1, 'subject("Left")')
  assert.deepEqual(query.revisions.map(r => r.commitId), [left.commitId])
  assert.equal(query.hasMore, false)
  const byPath = await refresh(path, 10, 'files(root:"Right.txt")')
  assert.deepEqual(byPath.revisions.map(r => r.commitId), [right.commitId])
  assert.equal((await refresh(path, 10, 'files(root-glob:"*.txt")')).revisions.length, 3)
  assert.deepEqual((await refresh(path, 10, 'none()')).revisions, [])
  await assert.rejects(refresh(path, 0, 'all()'), /Invalid revision query/)
  await assert.rejects(refresh(path, 10, ' '), /Invalid revision query/)
  await assert.rejects(refresh(path, 10, '--help'))
})

test('subtree rebase moves descendants together and can be undone and redone', async t => {
  const { path, base, branch } = await setup(t)
  const first = await branch('First')
  const child = await branch('Child', first.commitId)
  const destination = await branch('Target')
  const rebased = await run(path, { type: 'rebase', scope: 'subtree', revision: first.commitId, destination: destination.commitId })
  const moved = rebased.revisions.find(row => row.changeId === first.changeId)!
  const leaf = rebased.revisions.find(row => row.changeId === child.changeId)!
  assert.deepEqual(moved.parents, [destination.commitId])
  assert.deepEqual(leaf.parents, [moved.commitId])
  const undone = await run(path, { type: 'undo' })
  assert.deepEqual(undone.revisions.find(row => row.commitId === first.commitId)?.parents, [base])
  assert.deepEqual(undone.revisions.find(row => row.commitId === child.commitId)?.parents, [first.commitId])
  const redone = await run(path, { type: 'redo' })
  assert.deepEqual(redone.revisions.find(row => row.commitId === leaf.commitId)?.parents, [moved.commitId])
  assert.equal(current(redone).commitId, destination.commitId)
})

test('multi-parent merges require distinct visible changes and materialize all three branches', async t => {
  const { path, branch } = await setup(t)
  const first = await branch('First')
  const second = await branch('Second')
  const third = await branch('Third')
  const merge = { type: 'merge', revision: first.commitId, destination: second.commitId, message: 'Merge three' } as const
  await assert.rejects(run(path, { ...merge, others: [second.commitId] }), /distinct/)
  const result = current(await run(path, { ...merge, others: [third.commitId] }))
  assert.equal(result.description, merge.message)
  assert.deepEqual(result.parents, [first.commitId, second.commitId, third.commitId])
  assert.equal(result.conflict, false)
  for (const name of ['First', 'Second', 'Third']) {
    assert.equal(await readFile(join(path, name + '.txt'), 'utf8'), name + '\n')
  }
})

test('create, move and delete an exact tag while retaining a similar tag', async t => {
  const { path, base, branch } = await setup(t)
  const target = await branch('Newer')
  const name = 'release/v1'
  const tag = { type: 'tag', name, revision: base, move: false } as const
  const result = await run(path, tag)
  assert.deepEqual(result.revisions.find(row => row.commitId === base)?.tags, [name])
  await run(path, { ...tag, name: name + '0' })
  await assert.rejects(run(path, { ...tag, revision: target.commitId }))
  await run(path, { ...tag, revision: target.commitId, move: true })
  assert.deepEqual((await tags(path)).find(item => item.name === name)?.target, [target.commitId])
  await run(path, { type: 'deleteTag', name })
  assert.deepEqual(await tags(path), [{ name: name + '0', target: [base] }])
})

test('duplicate onto a sibling and revert onto the original without editing the checkout', async t => {
  const { path, branch } = await setup(t)
  const source = await branch('Source')
  const target = await branch('Target')
  const repo = await run(path, { type: 'duplicate', revision: source.commitId, destination: target.commitId })
  const copy = repo.revisions.find(r => r.parents.includes(target.commitId))!
  assert.notEqual(copy.changeId, source.changeId)
  assert.deepEqual(await files(path, copy.commitId), [{ status: 'A', path: 'Source.txt' }])
  const after = await run(path, { type: 'revert', revision: source.commitId, destination: source.commitId })
  const inverse = after.revisions.find(r => r.parents.includes(source.commitId))!
  assert.deepEqual(await files(path, inverse.commitId), [{ status: 'D', path: 'Source.txt' }])
  assert.equal(current(after).commitId, target.commitId)
})

test('absorb only the selected file, then restore individual paths and the whole change', async t => {
  const { path, base } = await setup(t)
  await writeFile(join(path, 'a.txt'), 'absorbed\n')
  await writeFile(join(path, 'b.txt'), 'pending\n')
  await writeFile(join(path, 'extra.txt'), 'extra\n')
  const start = current(await refresh(path))
  const after = current(await run(path, { type: 'absorb', revision: start.commitId, paths: ['a.txt'] }))
  assert.notEqual(after.parents[0], base)
  assert.match(await diff(path, after.parents[0], { path: 'a.txt', status: 'A' }), /\+absorbed/)
  assert.deepEqual((await files(path, after.commitId)).map(row => row.path), ['b.txt', 'extra.txt'])
  const restored = current(await run(path, { type: 'restore', revision: after.commitId, paths: ['b.txt'] }))
  assert.deepEqual(await files(path, restored.commitId), [{ status: 'A', path: 'extra.txt' }])
  assert.equal(await readFile(join(path, 'b.txt'), 'utf8'), 'second\n')
  await assert.rejects(run(path, { type: 'restore', revision: after.commitId }), /refresh/)
  const empty = current(await run(path, { type: 'restore', revision: restored.commitId }))
  assert.equal(empty.empty, true)
  assert.equal(existsSync(join(path, 'extra.txt')), false)
  assert.equal(await readFile(join(path, 'a.txt'), 'utf8'), 'absorbed\n')
})

test('add, switch, rename, update and forget a workspace while keeping its files', async t => {
  const { path, parent, base } = await setup(t)
  const add = { type: 'add', name: 'review', parent, revision: base } as const
  await assert.rejects(workspace(path, add), /parent folder/)
  await assert.rejects(workspace(path, { ...add, name: '..' }, parent), /folder name/)
  const other = await workspace(path, add, parent)
  assert.equal(other, join(parent, add.name))
  await assert.rejects(workspace(path, add, parent), /already exists/)
  assert.equal(await workspace(path, { type: 'switch', name: add.name }), other)
  assert.deepEqual(current(await refresh(other)).parents, [base])
  await workspace(other, { type: 'rename', name: 'preview' })
  const items = (await workspaces(path)).items
  assert.ok(items.some(row => row.name === 'preview' && row.path === other && !row.current))
  await assert.rejects(workspace(other, { type: 'forget', name: 'preview' }), /another workspace/)
  await run(path, { type: 'describe', revision: base, message: 'Updated base' })
  await workspace(other, { type: 'update' })
  assert.ok((await refresh(other)).revisions.some(row => row.description === 'Updated base'))
  await workspace(path, { type: 'forget', name: 'preview' })
  assert.equal((await workspaces(path)).items.length, 1)
  assert.equal(await readFile(join(other, 'a.txt'), 'utf8'), 'first\n')
})

test('sparse checkout only materializes included paths and resets without changing history', async t => {
  const { path } = await setup(t)
  const initial = current(await refresh(path))
  await assert.rejects(workspace(path, { type: 'sparse', patterns: [] }), /pattern/)
  await workspace(path, { type: 'sparse', patterns: ['a.txt'] })
  assert.deepEqual((await workspaces(path)).patterns, ['a.txt'])
  assert.equal(existsSync(join(path, 'a.txt')), true)
  assert.equal(existsSync(join(path, 'b.txt')), false)
  await workspace(path, { type: 'reset' })
  assert.deepEqual((await workspaces(path)).patterns, ['.'])
  assert.equal(await readFile(join(path, 'b.txt'), 'utf8'), 'second\n')
  assert.equal(current(await refresh(path)).commitId, initial.commitId)
})

test('sign and unsign a revision with an isolated signing key', { skip: process.platform === 'win32' }, async t => {
  const {path, parent, base} = await setup(t)
  const key = join(parent, 'signing-test')
  const {execFileSync} = await import('node:child_process')
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key])
  await jj(['config', 'set', '--repo', 'signing.backend', 'ssh'], path)
  const signed = (await run(path, {type:'sign', revision:base, key})).revisions.find(r => r.signed)
  assert.ok(signed)
  assert.equal(signed.description, 'Base')
  const undone = await run(path, {type:'unsign', revision:signed.commitId})
  assert.ok(!undone.revisions.some(r => r.signed))
})

test('a workspace stale on disk can be opened and explicitly updated', async t => {
  const {path, parent} = await setup(t)
  const wc = current(await refresh(path))
  const root = await workspace(path, {type:'add', parent, name:'second', revision:wc.commitId}, parent)
  await writeFile(join(path,'later'), 'added')
  await refresh(path)
  const recorded = await open(root, false)
  assert.equal(recorded.stale,true)
  assert.equal(existsSync(join(root,'later')),false)
  await workspace(root,{type:'update'})
  assert.ok(!(await refresh(root)).stale)
  assert.equal(await readFile(join(root,'later'),'utf8'),'added')
})

test('restore from an explicit sibling revision and reject an outdated source', async t => {
  const {path, branch} = await setup(t)
  const first = await branch('First')
  const second = await branch('Second')
  const op = {type:'restore', revision:second.commitId, from:first.commitId} as const
  await run(path, op)
  assert.equal(await readFile(join(path, 'First.txt'), 'utf8'),'First\n')
  assert.ok(!existsSync(join(path,'Second.txt')))
  await run(path, {type:'undo'})
  await run(path, {type:'describe',revision:first.commitId,message:'Rewrite first'})
  await assert.rejects(run(path, op),/refresh/)
})

test('branch rebase moves the selected branch relative to the destination ancestors', async t => {
  const {path, branch} = await setup(t)
  const bottom = await branch('Bottom')
  const top = await branch('Top',bottom.commitId)
  const destination = await branch('Other')
  const result = await run(path,{type:'rebase', scope:'branch', revision:top.commitId, destination:destination.commitId})
  const moved = result.revisions.find(r => r.changeId === bottom.changeId)!
  assert.deepEqual(moved.parents,[destination.commitId])
  assert.deepEqual(result.revisions.find(r => r.changeId === top.changeId)!.parents,[moved.commitId])
})
