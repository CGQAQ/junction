import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { open, refresh, run } from '../desktop/jj.ts'
import { network } from '../desktop/network.ts'

const binary = fileURLToPath(new URL(process.platform === 'win32' ? '../.tools/jj.exe' : '../.tools/jj', import.meta.url))
if (existsSync(binary)) process.env.JJ_BINARY ||= binary
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'junction remote '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  Object.assign(process.env, {
    XDG_CONFIG_HOME: join(dir, 'config'), JJ_CONFIG: join(dir, 'jj.toml'),
    JJ_USER: 'Network Test', JJ_EMAIL: 'network@example.org',
    GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  })
  const url = join(dir, 'origin repo.git')
  git(dir, 'init', '--bare', '--initial-branch=main', url)
  const path = join(dir, 'local repo')
  await mkdir(path)
  await open(path, true)
  await writeFile(join(path, 'test.txt'), 'initial')
  const current = (await refresh(path)).revisions.find(r => r.workingCopy)!
  const repo = await run(path, { type: 'commit', revision: current.commitId, message: 'Initial commit' })
  const revision = repo.revisions.find(r => r.workingCopy)!.parents[0]
  await run(path, { type: 'bookmark', name: 'main', revision })
  await network(path, { type: 'add', remote: 'origin', url })
  return { dir, path, url, revision }
}

const selection = { remote: 'origin', refs: [{ kind: 'bookmark' as const, name: 'main' }] }

test('remote add, rename, separate push and fetch URLs, remove', async t => {
  const { path, dir, url } = await fixture(t)
  await network(path, { type: 'rename', remote: 'origin', name: 'upstream' })
  const remote = 'upstream'
  const other = join(dir, 'different.git')
  await network(path, { type: 'edit', remote, url: other, pushUrl: url })
  const info = (await network(path, { type: 'list' })).remotes![0]
  assert.equal(info.name, remote)
  assert.ok(info.url.endsWith('different.git'))
  assert.ok(info.pushUrl?.endsWith('origin repo.git'))
  await network(path, { type: 'rename', remote, name: 'renamed' })
  const renamed = (await network(path, { type: 'list' })).remotes![0]
  assert.equal(renamed.pushUrl, info.pushUrl)
  await network(path, { type: 'remove', remote: 'renamed' })
  assert.deepEqual((await network(path, { type: 'list' })).remotes, [])
})

test('push to a local bare repository only after preview, clone, fetch and track exact bookmarks', async t => {
  const { path, dir, url, revision } = await fixture(t)
  const preview = await network(path, { type: 'preview', ...selection })
  assert.ok(preview.confirmation)
  assert.match(preview.output!, /main/)
  assert.equal(git(url, 'branch', '--list'), '')
  const push = { type: 'push' as const, ...selection, confirmation: preview.confirmation }
  await network(path, push)
  assert.equal(git(url, 'rev-parse', 'main'), revision)
  await assert.rejects(network(path, push), /Preview and confirm/)
  assert.equal((await network(path, { type: 'preview', ...selection })).confirmation, undefined)

  const destination = join(dir, 'clone')
  await mkdir(destination)
  const clone = { type: 'clone' as const, destination, url, branch: 'main' }
  await assert.rejects(network(undefined, clone, dir), /destination/)
  await network(undefined, clone, destination)
  assert.equal(await readFile(join(destination, 'test.txt'), 'utf8'), 'initial')
  await assert.rejects(network(undefined, clone, destination), /empty folder/)
  git(dir, '--git-dir=' + url, 'branch', 'topic/one', 'main')
  const remote = 'origin'
  const ref = { kind: 'bookmark', name: 'topic/one' } as const
  await network(destination, { type: 'fetch', remote, scope: 'all' })
  const tracked = async () => (await network(destination, { type: 'list' })).refs!
    .find(item => item.remote === remote && item.kind === ref.kind && item.name === ref.name)?.tracked
  assert.equal(await tracked(), false)
  await network(destination, { type: 'track', remote, ref })
  assert.equal(await tracked(), true)
  await network(destination, { type: 'untrack', remote, ref })
  assert.equal(await tracked(), false)
})

test('publish and track a tag independently from a bookmark with the same name', async t => {
  const { path, url, revision } = await fixture(t)
  const remote = 'origin'
  const ref = { kind: 'tag', name: 'main' } as const
  execFileSync(process.env.JJ_BINARY || 'jj', ['--repository', path, '--quiet', 'tag', 'set', '-r', revision, ref.name])
  const { confirmation, output } = await network(path, { type: 'preview', remote, refs: [ref] })
  assert.ok(confirmation)
  assert.match(output!, /tag: main/)
  await network(path, { type: 'push', remote, refs: [ref], confirmation })
  assert.equal(git(url, 'rev-parse', 'refs/tags/main'), revision)
  assert.equal(git(url, 'branch', '--list'), '')
  for (const type of ['untrack', 'track'] as const) {
    await network(path, { type, remote, ref })
    const refs = (await network(path, { type: 'list' })).refs!
    assert.equal(refs.find(item => item.kind === 'tag' && item.remote === remote)?.tracked, type === 'track')
  }
})

test('reject stale previews, ambiguous push destinations and unsupported protocols', async t => {
  const { path, url, dir, revision } = await fixture(t)
  const { confirmation } = await network(path, { type: 'preview', ...selection })
  assert.ok(confirmation)
  await run(path, { type: 'describe', revision, message: 'Changed after preview' })
  await assert.rejects(network(path, { type: 'push', ...selection, confirmation }), /changed/)
  assert.equal(git(url, 'branch', '--list'), '')
  git(path, 'remote', 'set-url', '--add', '--push', 'origin', url)
  git(path, 'remote', 'set-url', '--add', '--push', 'origin', join(dir, 'other.git'))
  await assert.rejects(network(path, { type: 'preview', ...selection }), /Multiple/)
  for (const input of ['--upload-pack=foo', 'ext::helper', 'custom::value', 'https://token@example.org/repo.git']) {
    await assert.rejects(network(path, { type: 'add', remote: 'unsafe', url: input }), /credential helper/)
  }
  await assert.rejects(network(path, { type: 'fetch', remote: '*' }), /remote name/)
})
