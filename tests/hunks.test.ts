import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { hunkTool } from '../desktop/hunks.ts'

const binary = process.env.JJ_BINARY || fileURLToPath(
  new URL(process.platform === 'win32' ? '../.tools/jj.exe' : '../.tools/jj', import.meta.url),
)

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'junction hunks '))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, 'repo')
  await mkdir(join(cwd, 'src'), { recursive: true })
  const env = {
    ...process.env, JJ_USER: 'Test', JJ_EMAIL: 'test@example.org', JJ_CONFIG: '',
    XDG_CONFIG_HOME: root, GIT_CONFIG_GLOBAL: join(root, 'no-git-config'), GIT_CONFIG_NOSYSTEM: '1',
  }
  function jj(args: string[], extra: NodeJS.ProcessEnv = {}) {
    return execFileSync(binary, ['--quiet', '--no-pager', '--color=never', ...args], {
      cwd, encoding: 'utf8', stdio: 'pipe', env: { ...env, ...extra },
    })
  }
  jj(['git', 'init', '--no-colocate'])
  const path = 'src/β [1] $right.txt'
  const file = join(cwd, path)
  function move(header: string) {
    const tool = hunkTool(path, header)
    jj(['squash', '--from', '@', '--into', '@-', '--keep-emptied', '--use-destination-message',
      ...tool.args, '--', 'root-file:"' + path + '"'], tool.env)
  }
  const parent = () => jj(['file', 'show', '-r', '@-', '--', 'root-file:"' + path + '"'])
  return { root, file, cwd, jj, move, parent }
}

test('move only the selected hunk across unequal offsets and undo without changing the checkout', async t => {
  const { file, cwd, jj, move, parent } = await fixture(t)
  const base = '\uFEFF' + Array.from({ length: 50 }, (_, i) => 'line ' + i).join('\r\n')
  await writeFile(file, base)
  jj(['commit', '-m', 'Base'])
  const middle = base.replace('line 24', 'edited β')
  const edited = middle.replace('line 2\r', 'line 2\r\nextra\r').replace('\r\nline 49', '')
  await writeFile(file, edited)
  await writeFile(join(cwd, 'other.txt'), 'separate file')
  const initial = jj(['diff', '--git'])
  const headers = initial.split(/\r?\n/).filter(line => line.startsWith('@@'))
  assert.equal(headers.length, 4)
  move(headers[2])
  assert.equal(parent(), middle)
  assert.equal(await readFile(file, 'utf8'), edited)
  assert.match(jj(['diff', '--git']), /separate file/)
  jj(['undo'])
  assert.equal(jj(['diff', '--git']), initial)
  assert.equal(parent(), base)
  move(headers[3])
  assert.equal(parent(), base.replace('\r\nline 49', ''))
})

test('empty files support zero-length unified ranges in either direction', async t => {
  const { file, jj, move, parent } = await fixture(t)
  await writeFile(file, '')
  jj(['commit', '-m', 'Empty'])
  for (const text of ['hello', '']) {
    await writeFile(file, text)
    const header = jj(['diff', '--git']).split(/\r?\n/).find(line => line.startsWith('@@'))
    assert.ok(header)
    move(header)
    assert.equal(parent(), text)
  }
})

test('reject invalid paths, hunk headers and out-of-bounds ranges', async t => {
  for (const path of ['/tmp/a', '../a', 'dir/../a', './a', 'a\\b', 'C:/a', 'x\0a', 'a//b']) {
    assert.throws(() => hunkTool(path, '@@ -1 +1 @@'), /path/)
  }
  for (const header of ['@@ -0 +0 @@', 'invalid', '@@ -1 +1 @@\nnew', '@@ -1 +1000000000000000000 @@']) {
    assert.throws(() => hunkTool('a', header), /hunk/)
  }
  const { file, jj, move, parent } = await fixture(t)
  await writeFile(file, 'base')
  jj(['commit', '-m', 'Base'])
  await writeFile(file, 'edited')
  assert.throws(() => move('@@ -1,2 +1 @@'), /exceeds file length/)
  for (const input of [Buffer.from([0xff]), Buffer.from('a\0b')]) {
    await writeFile(file, input)
    assert.throws(() => move('@@ -1 +1 @@'), /UTF-8 text/)
    assert.deepEqual(await readFile(file), input)
  }
  assert.equal(parent(), 'base')
})

test('never follow an edited symlink', { skip: process.platform === 'win32' }, async t => {
  const { file, root, jj, move } = await fixture(t)
  const outside = join(root, 'outside.txt')
  await writeFile(outside, 'untouched')
  await writeFile(file, 'before')
  jj(['commit', '-m', 'Base'])
  await rm(file)
  await symlink(outside, file)
  assert.throws(() => move('@@ -1 +1 @@'), /regular text file/)
  assert.equal(await readFile(outside, 'utf8'), 'untouched')
})
