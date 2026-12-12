import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { catalog, helpFor } from '../desktop/catalog.ts'
import { diff, jj, open, refresh, run } from '../desktop/jj.ts'
import { parseArgs } from '../src/commands.ts'

process.env.JJ_BINARY ||= resolve('.tools', process.platform === 'win32' ? 'jj.exe' : 'jj')
test('palette discovers nested subcommands and preserves literal command arguments', async () => {
  const entries = await catalog()
  const index = (await jj(['util', 'markdown-help'])).split('## `jj`')[0]
  const names = [...index.matchAll(/^\* \[\`jj ([^\`]+)\`/gm)].map(m => m[1])
  assert.deepEqual(entries.map(entry => entry.name), names)
  for (const name of ['arrange','git colocation status','util backend name','git remote set-url','workspace remove','bisect run','file annotate','config list','operation log']) {
    assert.ok(entries.some(entry => entry.name === name), name)
  }
  assert.match(await helpFor('git remote set-url'), /Usage:/)
  assert.throws(() => helpFor('--config'))
  assert.deepEqual(parseArgs(`log -r 'description("hello there")' --limit 2`), ['log', '-r', 'description("hello there")', '--limit','2'])
  assert.deepEqual(parseArgs(String.raw`describe -m "" "C:\users\abc" '*' $(id)`), ['describe','-m','',String.raw`C:\users\abc`,'*','$(id)'])
  assert.throws(() => parseArgs("log 'unfinished"))
})

test('split a hunk, split only chosen lines, or commit the selected files or lines', async t => {
  const temp = await mkdtemp(join(tmpdir(),'junction-partial-'))
  t.after(() => rm(temp, {recursive:true,force:true}))
  Object.assign(process.env,{JJ_CONFIG:'', JJ_USER:'Test', JJ_EMAIL:'test@example.org', GIT_CONFIG_GLOBAL:join(temp, 'no-global'), GIT_CONFIG_NOSYSTEM:'1'})
  const {path} = await open(temp, true)
  const base = Array.from({length:30}, (_,i) => 'line ' + i + '\r\n').join('')
  const first = base.replace('line 1\r', 'new 1\r')
  const both = first.replace('line 3\r', 'new 3\r')
  const final = both.replace('line 25', 'new 25')
  const file = join(path,'source.txt')
  await writeFile(file,base)
  await jj(['commit','-m','Base'],path)
  await writeFile(file,final)
  await writeFile(join(path,'keep'),'keep')
  const revision = (await refresh(path)).revisions.find(r => r.workingCopy)!.commitId
  const hunk = (await diff(path,revision,{path:'source.txt',status:'M'})).split(/\r?\n/).find(line => line.startsWith('@@'))!
  const shared = {revision, paths:['source.txt'], message:'Choose'}
  const read = () => jj(['file','show','-r','@-','--','root-file:"source.txt"'],path)
  for (const type of ['splitFiles','commit'] as const) {
    await assert.rejects(run(path,{type,...shared,hunk,lines:[0]}),/selection/)
    for (const pick of [ {hunk, lines:[1,2], expected:first}, {hunk, expected:both}, {expected:final} ]) {
      const result = await run(path,{type,...shared,hunk:pick.hunk,lines:pick.lines})
      assert.equal(await read(), pick.expected)
      assert.equal(await readFile(file,'utf8'), final)
      assert.equal(result.changedFiles, pick.expected === final ? 1 : 2)
      await run(path,{type:'undo'})
    }
  }
})
