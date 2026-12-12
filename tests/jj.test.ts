import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { diff, files, open, refresh, run, version } from '../desktop/jj.ts'
import type { Repository } from '../src/types.ts'

const tool = fileURLToPath(new URL(process.platform === 'win32' ? '../.tools/jj.exe' : '../.tools/jj', import.meta.url))
if (existsSync(tool)) process.env.JJ_BINARY ||= tool

async function workspace(t: TestContext) {
  const temp = await mkdtemp(join(tmpdir(), 'junction tests '))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const dir = join(temp, 'repo')
  await mkdir(dir)
  Object.assign(process.env, {
    XDG_CONFIG_HOME: join(temp, 'config'),
    JJ_CONFIG: join(temp, 'no-user-config.toml'),
    JJ_USER: 'Test User',
    JJ_EMAIL: 'test@example.org',
    GIT_CONFIG_GLOBAL: join(temp, 'no-global-git-config'),
    GIT_CONFIG_NOSYSTEM: '1',
  })
  return realpath(dir)
}

function working(repo: Repository) {
  const revision = repo.revisions.find(rev => rev.workingCopy)
  assert.ok(revision)
  return revision
}

async function assertUndo(before: Repository) {
  const after = await run(before.path, { type: 'undo' })
  // Compare stored identities. Git rounds in-memory author timestamps to seconds.
  assert.deepEqual(after.revisions.map(r => r.commitId), before.revisions.map(r => r.commitId))
  assert.equal(working(after).commitId, working(before).commitId)
  assert.deepEqual(after.bookmarks, before.bookmarks)
  assert.equal(after.changedFiles, before.changedFiles)
}

test('initialize, open a subdirectory, and read the workspace graph', async t => {
  const path = await workspace(t)
  assert.ok(await version(), 'Run npm run setup or set JJ_BINARY to a jj executable.')
  await assert.rejects(open(path, false), /No jj workspace/)
  const repo = await open(path, true)
  assert.ok(existsSync(join(path, '.git')))
  assert.equal(repo.changedFiles, 0)
  assert.equal(working(repo).author, 'Test User')
  assert.equal(working(repo).email, 'test@example.org')
  assert.ok(Date.parse(working(repo).timestamp))
  const root = repo.revisions.find(rev => !rev.parents.length)!
  assert.ok(root.immutable)
  assert.deepEqual(working(repo).parents, [root.commitId])
  const sub = join(path, 'nested')
  await mkdir(sub)
  assert.deepEqual(await open(sub, false), repo)
})

test('list and diff literal file paths, snapshot changes, commit, and detect renames', async t => {
  const path = await workspace(t)
  await open(path, true)
  const name = process.platform === 'win32' ? '-[test] β.txt' : '-[test] "β"\n.txt'
  await writeFile(join(path, name), 'first\n')
  await writeFile(join(path, 'other.txt'), 'private\n')
  const repo = await refresh(path)
  const revision = working(repo).commitId
  assert.equal(repo.changedFiles, 2)
  const changes = await files(path, revision)
  const selected = changes.find(f => f.path === name)!
  assert.deepEqual(selected, { status: 'A', path: name })
  const patch = await diff(path, revision, selected)
  assert.match(patch, /\+first/)
  assert.doesNotMatch(patch, /private/)

  const committed = await run(path, { type: 'commit', revision, message: 'Initial files' })
  assert.equal(committed.changedFiles, 0)
  assert.ok(working(committed).empty)
  assert.equal(committed.revisions.find(r => r.description === 'Initial files')?.changeId, working(repo).changeId)
  await rename(join(path, name), join(path, 'renamed.txt'))
  await writeFile(join(path, 'other.txt'), 'updated\n')
  const updated = working(await refresh(path)).commitId
  const entries = await files(path, updated)
  assert.deepEqual(entries.find(f => f.path === 'renamed.txt'), { status: 'R', path: 'renamed.txt', previousPath: name })
  const modified = entries.find(f => f.path === 'other.txt')!
  assert.equal(modified.status, 'M')
  assert.match(await diff(path, updated, modified), /-private\n\+updated/)
})

test('describe, start a change, edit, and undo', async t => {
  const path = await workspace(t)
  const initial = working(await open(path, true))
  const message = '--literal "title"\n\nBody $() | @'
  const first = working(await run(path, { type: 'describe', revision: initial.commitId, message }))
  assert.equal(first.description, message)
  assert.equal(first.changeId, initial.changeId)
  const second = working(await run(path, { type: 'new', revision: first.commitId, message: 'Second' }))
  assert.equal(second.description, 'Second')
  assert.deepEqual(second.parents, [first.commitId])
  const editing = working(await run(path, { type: 'edit', revision: first.commitId }))
  assert.equal(editing.changeId, first.changeId)
  const undone = working(await run(path, { type: 'undo' }))
  assert.equal(undone.changeId, second.changeId)
})

test('bookmark mutations use exact names, even when a name contains glob characters', async t => {
  const path = await workspace(t)
  const repo = await open(path, true)
  const revision = working(repo).commitId
  const name = 'feature/one'
  await run(path, { type: 'bookmark', name, revision })
  const both = await run(path, { type: 'bookmark', name: 'feature/*', revision })
  assert.equal(both.bookmarks.length, 2)
  const after = await run(path, { type: 'deleteBookmark', name: 'feature/*' })
  assert.deepEqual(after.bookmarks, [{ name, target: revision }])
  assert.deepEqual(working(after).bookmarks, [name])
  const child = working(await run(path, { type: 'new', revision, message: '' }))
  const moved = await run(path, { type: 'bookmark', name, revision: child.commitId })
  assert.deepEqual(moved.bookmarks, [{ name, target: child.commitId }])
  const back = await run(path, { type: 'bookmark', name, revision })
  assert.deepEqual(back.bookmarks, [{ name, target: revision }])
})

test('reject stale, non-working-copy, and malformed revision targets', async t => {
  const path = await workspace(t)
  const initial = working(await open(path, true))
  await writeFile(join(path, 'external.txt'), 'modified externally\n')
  const revision = initial.commitId
  await assert.rejects(run(path, { type: 'commit', revision, message: 'stale' }), /refresh/)
  await assert.rejects(run(path, { type: 'describe', revision, message: 'stale' }), /refresh/)
  await assert.rejects(run(path, { type: 'commit', revision: initial.parents[0], message: 'wrong' }), /refresh/)
  await assert.rejects(run(path, { type: 'new', revision: 'all()', message: 'wrong' }), /commit ID/)
  await assert.rejects(files(path, '--help'), /commit ID/)
  assert.equal(working(await refresh(path)).description, '')
})

async function stack(t: TestContext) {
  const path = await workspace(t)
  await open(path, true)
  await writeFile(join(path, 'first.txt'), 'first\n')
  const initial = working(await refresh(path))
  await run(path, { type: 'commit', revision: initial.commitId, message: 'First' })
  await writeFile(join(path, 'second.txt'), 'second\n')
  const second = working(await refresh(path))
  const repo = await run(path, { type: 'commit', revision: second.commitId, message: 'Second' })
  const first = repo.revisions.find(r => r.changeId === initial.changeId)!
  const middle = repo.revisions.find(r => r.changeId === second.changeId)!
  await writeFile(join(path, 'third.txt'), 'third\n')
  const last = working(await refresh(path))
  return { path, first, middle, last }
}

test('squash the whole change into its parent and supply a combined description', async t => {
  const { path, first, middle, last } = await stack(t)
  const message = 'Combined\n\nBoth edits'
  const repo = await run(path, { type: 'squash', revision: middle.commitId, message })
  assert.ok(!repo.revisions.some(r => r.changeId === middle.changeId))
  const combined = repo.revisions.find(r => r.changeId === first.changeId)!
  assert.equal(combined.description, message)
  assert.deepEqual((await files(path, combined.commitId)).map(f => f.path), ['first.txt', 'second.txt'])
  assert.equal(working(repo).changeId, last.changeId)
  assert.deepEqual(working(repo).parents, [combined.commitId])
})

test('abandon removes the selected change and its bookmark, retaining descendants', async t => {
  const { path, middle, last } = await stack(t)
  await run(path, { type: 'bookmark', revision: middle.commitId, name: 'topic' })
  const repo = await run(path, { type: 'abandon', revision: middle.commitId })
  assert.ok(!repo.revisions.some(r => r.changeId === middle.changeId))
  assert.deepEqual(repo.bookmarks, [])
  assert.equal(working(repo).changeId, last.changeId)
  assert.deepEqual(working(repo).parents, middle.parents)
  assert.ok(!existsSync(join(path, 'second.txt')))
  assert.ok(existsSync(join(path, 'third.txt')))
  await assert.rejects(run(path, { type: 'abandon', revision: middle.commitId }), /refresh/)
})

test('rebase moves just the selected change and validates both ends', async t => {
  const { path, middle, last } = await stack(t)
  const revision = middle.commitId
  await assert.rejects(run(path, { type: 'rebase', revision, destination: 'all()' }), /commit ID/)
  const repo = await run(path, { type: 'rebase', revision, destination: last.commitId })
  const moved = repo.revisions.find(r => r.changeId === middle.changeId)!
  assert.equal(working(repo).changeId, last.changeId)
  assert.deepEqual(working(repo).parents, middle.parents)
  assert.deepEqual(moved.parents, [working(repo).commitId])
  assert.deepEqual(await files(path, moved.commitId), [{ status: 'A', path: 'second.txt' }])
  await assert.rejects(run(path, { type: 'rebase', revision, destination: working(repo).commitId }), /refresh/)
  await assert.rejects(run(path, { type: 'rebase', revision: moved.commitId, destination: last.commitId }), /refresh/)
})

test('respect immutable history and reject squashing a merge', async t => {
  const path = await workspace(t)
  const initial = working(await open(path, true))
  const revision = initial.parents[0]
  await assert.rejects(run(path, { type: 'abandon', revision }), /immutable/)
  await assert.rejects(run(path, { type: 'rebase', revision, destination: initial.commitId }), /immutable/)
  await assert.rejects(run(path, { type: 'squash', revision: initial.commitId, message: '' }), /immutable/)
  await run(path, { type: 'new', revision: initial.commitId, message: 'Second' })
  execFileSync(process.env.JJ_BINARY || 'jj', ['--repository', path, '--quiet', 'new', '@', '@-'])
  const merge = working(await refresh(path))
  assert.equal(merge.parents.length, 2)
  await assert.rejects(run(path, { type: 'squash', revision: merge.commitId, message: '' }), /one parent/)
  assert.equal(working(await refresh(path)).commitId, merge.commitId)
})

test('extend history while keeping the working copy and old bookmark targets', async t => {
  const path = await workspace(t)
  const first = working(await open(path, true))
  await run(path, { type: 'bookmark', revision: first.commitId, name: 'base' })
  const second = working(await run(path, { type: 'new', revision: first.commitId, message: 'second' }))
  await run(path, { type: 'new', revision: second.commitId, message: 'third' })
  const partial = await refresh(path, 1)
  assert.ok(partial.hasMore)
  assert.equal(working(partial).description, 'third')
  assert.ok(partial.revisions.some(r => r.bookmarks.includes('base')))
  const full = await refresh(path, 8)
  assert.ok(!full.hasMore)
  assert.equal(full.revisions.length, 4)
})

test('move a literal rename pair, keep an emptied source and undo each move', async t => {
  const { path, middle, last } = await stack(t)
  const unusual = process.platform === 'win32' ? '--[test] β' : '--"β"\n * | glob:*'
  await rename(join(path, 'second.txt'), join(path, unusual))
  const before = await refresh(path)
  const moved = await run(path, {
    type: 'moveFiles', revision: working(before).commitId, destination: middle.commitId, paths: [unusual],
  })
  const parent = moved.revisions.find(r => r.changeId === middle.changeId)!
  assert.equal(parent.description, middle.description)
  assert.deepEqual(await files(path, parent.commitId), [{ status: 'A', path: unusual }])
  assert.deepEqual(await files(path, working(moved).commitId), [{ status: 'A', path: 'third.txt' }])
  const emptied = await run(path, {
    type: 'moveFiles', revision: working(moved).commitId, destination: parent.commitId, paths: ['third.txt'],
  })
  assert.equal(working(emptied).changeId, last.changeId)
  assert.ok(working(emptied).empty)
  assert.equal(emptied.changedFiles, 0)
  await assertUndo(moved)
  await assertUndo(before)
})

test('split selected files into a new parent, preserving @, description and bookmark on the remainder', async t => {
  const { path, last } = await stack(t)
  await run(path, { type: 'describe', revision: last.commitId, message: 'Original' })
  await rename(join(path, 'second.txt'), join(path, 'renamed [β].txt'))
  await writeFile(join(path, '--option'), 'more\n')
  const revision = working(await refresh(path)).commitId
  const before = await run(path, { type: 'bookmark', name: 'tip', revision })
  const split = await run(path, { type: 'splitFiles', revision, paths: ['renamed [β].txt', '--option'], message: 'Extracted' })
  const remainder = working(split)
  assert.equal(remainder.changeId, last.changeId)
  assert.equal(remainder.description, 'Original')
  assert.deepEqual(remainder.bookmarks, ['tip'])
  assert.deepEqual(await files(path, remainder.commitId), [{ status: 'A', path: 'third.txt' }])
  const extracted = split.revisions.find(r => r.commitId === remainder.parents[0])!
  assert.equal(extracted.description, 'Extracted')
  assert.deepEqual(extracted.parents, last.parents)
  assert.deepEqual(await files(path, extracted.commitId), [
    { status: 'A', path: '--option' },
    { status: 'R', path: 'renamed [β].txt', previousPath: 'second.txt' },
  ])
  await assertUndo(before)
})

test('move exactly one validated hunk and leave other edits on the source', async t => {
  const path = await workspace(t)
  await open(path, true)
  const rows = Array.from({ length: 40 }, (_, i) => 'line ' + i)
  const file = 'method [1].ts'
  await writeFile(join(path, file), rows.join('\n'))
  const base = working(await refresh(path))
  await run(path, { type: 'commit', revision: base.commitId, message: 'Base' })
  rows[1] = 'first edit'
  rows[35] = 'second edit'
  await writeFile(join(path, file), rows.join('\n'))
  const before = await refresh(path)
  const revision = working(before).commitId
  const destination = working(before).parents[0]
  const op = { type: 'moveFiles' as const, revision, destination, paths: [file] }
  const entry = { path: file, status: 'M' } as const
  const hunks = (await diff(path, revision, entry)).split(/\r?\n/).filter(line => line.startsWith('@@'))
  assert.equal(hunks.length, 2)
  await assert.rejects(run(path, { ...op, hunk: hunks[1] + 'stale' }), /refresh/)
  await assert.rejects(run(path, { ...op, hunk: '+first edit' }), /refresh/)
  const updated = await run(path, { ...op, hunk: hunks[1] })
  const remaining = await diff(path, working(updated).commitId, entry)
  assert.match(remaining, /\+first edit/)
  assert.doesNotMatch(remaining, /second edit/)
  assert.match(await diff(path, working(updated).parents[0], entry), /\+second edit/)
  await assertUndo(before)
})

test('reorder before and after another change, preserving @ and rewiring descendants', async t => {
  const { path, first, middle, last } = await stack(t)
  const before = await refresh(path)
  for (const position of ['before', 'after'] as const) {
    const reordered = await run(path, { type: 'reorder', revision: last.commitId, destination: first.commitId, position })
    const moved = working(reordered)
    const oldest = reordered.revisions.find(r => r.changeId === first.changeId)!
    const newest = reordered.revisions.find(r => r.changeId === middle.changeId)!
    assert.equal(working(reordered).changeId, last.changeId)
    const order = position === 'before' ? [moved, oldest, newest] : [oldest, moved, newest]
    assert.deepEqual(order[0].parents, first.parents)
    assert.deepEqual(order[1].parents, [order[0].commitId])
    assert.deepEqual(order[2].parents, [order[1].commitId])
    await assertUndo(before)
  }
})

test('combine nonadjacent revisions and preserve the destination identity', async t => {
  const { path, first, middle, last } = await stack(t)
  const before = await refresh(path)
  const combined = await run(path, {
    type: 'combine', revision: first.commitId, destination: last.commitId, message: 'Combined',
  })
  assert.equal(working(combined).changeId, last.changeId)
  assert.equal(working(combined).description, 'Combined')
  assert.ok(!combined.revisions.some(r => r.changeId === first.changeId))
  assert.ok(combined.revisions.some(r => r.changeId === middle.changeId))
  assert.deepEqual((await files(path, working(combined).commitId)).map(f => f.path), ['first.txt', 'third.txt'])
  await assertUndo(before)
})

test('guard bookmark drags against missing, moved and conflicted targets', async t => {
  const path = await workspace(t)
  const initial = working(await open(path, true))
  const name = 'topic'
  const revision = initial.commitId
  await run(path, { type: 'bookmark', name, revision })
  const left = working(await run(path, { type: 'new', revision, message: 'Left' }))
  const right = working(await run(path, { type: 'new', revision, message: 'Right' }))
  const move = { type: 'bookmark', name, revision: left.commitId, expectedTarget: revision } as const
  await assert.rejects(run(path, { ...move, name: 'missing' }), /bookmark has changed/)
  assert.deepEqual((await run(path, move)).bookmarks, [{ name, target: left.commitId }])
  await assert.rejects(run(path, { ...move, revision: right.commitId }), /bookmark has changed/)
  assert.deepEqual((await run(path, { type: 'undo' })).bookmarks, [{ name, target: revision }])
  const external = (...args: string[]) => execFileSync(process.env.JJ_BINARY || 'jj',
    ['--repository', path, '--quiet', ...args], { encoding: 'utf8' }).trim()
  const op = external('op', 'log', '-n1', '-G', '-T', 'id')
  external('bookmark', 'set', name, '-r', left.commitId)
  external('--at-op', op, 'bookmark', 'set', name, '-r', right.commitId)
  assert.deepEqual((await refresh(path)).bookmarks, [{ name, target: null }])
  await assert.rejects(run(path, { type: 'bookmark', name, revision, expectedTarget: left.commitId }), /bookmark has changed/)
  assert.deepEqual((await refresh(path)).bookmarks, [{ name, target: null }])
})

test('reject empty, duplicate, unchanged, malformed, immutable and stale drag targets', async t => {
  const { path, first, middle, last } = await stack(t)
  const move = { type: 'moveFiles' as const, revision: last.commitId, destination: middle.commitId, paths: ['third.txt'] }
  for (const paths of [[], ['third.txt', 'third.txt'], [''], ['first.txt'], ['../first.txt'], ['glob:*']]) {
    await assert.rejects(run(path, { ...move, paths }), /files/)
  }
  await assert.rejects(run(path, { ...move, destination: move.revision }), /different/)
  await assert.rejects(run(path, { ...move, destination: 'all()' }), /commit ID/)
  await assert.rejects(run(path, { ...move, destination: first.parents[0] }), /immutable/)
  await assert.rejects(run(path, { ...move, hunk: '@@ -0,0 +1,1 @@' }), /modified file/)
  await writeFile(join(path, 'external.txt'), 'changed on disk')
  await assert.rejects(run(path, move), /refresh/)
  await assert.rejects(run(path, { type: 'splitFiles', revision: move.revision, paths: move.paths, message: '' }), /refresh/)
  await assert.rejects(run(path, { type: 'combine', revision: middle.commitId, destination: last.commitId, message: '' }), /refresh/)
  await assert.rejects(run(path, { type: 'reorder', revision: middle.commitId, destination: last.commitId, position: 'before' }), /refresh/)
  assert.equal((await refresh(path)).changedFiles, 2)
})
