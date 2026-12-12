import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { NetworkRef, NetworkRequest, NetworkResult, Remote } from '../src/networkTypes.ts'
import { jj, quote, records } from './jj.ts'

const exec = promisify(execFile)
const env = { LC_ALL: 'C', GIT_ALLOW_PROTOCOL: 'file:https:http:ssh:git', GIT_TERMINAL_PROMPT: '0' }
const exact = (name: string) => 'exact:' + quote(name)
const refTemplate = String.raw`if(present, json({
  "name" => name, "remote" => remote, "tracked" => tracked,
  "id" => if(normal_target, normal_target.commit_id().short(12), "")
}) ++ "\n")`

function remoteName(name: string) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(name) || name === 'git') {
    throw new Error('Use a remote name such as origin or upstream.')
  }
  return name
}

// Neither external Git remote helpers nor command-line options are URL inputs.
function endpoint(raw: string): string {
  if (typeof raw === 'string' && raw && !/[\x00-\x1f\x7f]/.test(raw)) {
    if (isAbsolute(raw)) return raw
    if (raw.startsWith('file://')) return endpoint(fileURLToPath(raw))
    if (/^https?:\/\//.test(raw)) {
      const url = new URL(raw)
      if (!url.username && !url.password && !url.search && !url.hash && !/\s/.test(raw)) return raw
    }
    const ssh = /^(?:(?:ssh|git):\/\/(?:[\w.][\w.-]*@)?[\w][\w.-]*(?::\d+)?\/|[\w.][\w.-]*@[\w][\w.-]*:)[\w./~+][\w./~+-]*$/
    if (ssh.test(raw)) return raw
  }
  throw new Error('Enter an HTTPS or SSH URL, or an absolute local path. Use a credential helper for authentication.')
}

function clean(text: string) {
  return text.replace(/(https?:\/\/)[^/\s]+@/gi, '$1').replace(/(https?:\/\/[^\s?#]+)[?#]\S+/gi, '$1')
}

async function command(args: string[], path?: string) {
  try {
    return clean(await jj({ args, env }, path, true)).trim()
  } catch (error) {
    throw new Error(clean((error as Error).message))
  }
}

async function git(path: string, ...args: string[]) {
  const gitDir = (await jj(['git', 'root', '--ignore-working-copy'], path)).replace(/\r?\n$/, '')
  const { stdout } = await exec('git', ['--no-pager', '--git-dir=' + gitDir, ...args], {
    env: { ...process.env, ...env }, windowsHide: true, timeout: 10_000,
  })
  return stdout
}

// Read Git's effective URLs, including insteadOf, pushInsteadOf and pushurl.
// Refuse to push to an ambiguous remote with multiple destinations.
async function remotes(path: string): Promise<Remote[]> {
  const stdout = await git(path, 'remote', '--verbose')
  const endpoints = new Map<string, { fetch: string[]; push: string[] }>()
  for (const line of stdout.split(/\r?\n/).filter(Boolean)) {
    const row = /^([^\t]+)\t(.*) \((fetch|push)\)$/.exec(line)
    if (!row) throw new Error('Could not read the Git remote URLs.')
    const [, name, url, direction] = row
    const entry = endpoints.get(name) ?? { fetch: [], push: [] }
    entry[direction as 'fetch' | 'push'].push(url)
    endpoints.set(name, entry)
  }
  return [...endpoints].map(([name, { fetch, push }]) => {
    const [url] = fetch
    const [pushUrl] = push
    try {
      if (fetch.length !== 1 || push.length !== 1) throw new Error('Multiple remote URLs. Configure one fetch and one push destination in Git.')
      remoteName(name)
      endpoint(url)
      endpoint(pushUrl)
      return { name, url, pushUrl: pushUrl === url ? undefined : pushUrl }
    } catch (error) {
      return { name, url: '', warning: (error as Error).message }
    }
  })
}

async function changeName(path: string, name: string, replacement?: string) {
  const args = replacement ? ['rename', '--', name, replacement] : ['remove', '--', name]
  const run = () => command(['git', 'remote', ...args], path)
  try {
    return await run()
  } catch (error) {
    // jj 0.48 rejects even its own --push-url setting on rename and remove.
    // Keep jj responsible for updating tracking state, bookmarks and trunk().
    if (!String(error).includes('nonstandard configuration')) throw error
    const key = 'remote.' + name + '.pushurl'
    const urls = await git(path, 'config', '--local', '--null', '--get-all', key).catch(() => '')
    const [push, end, ...extra] = urls.split('\0')
    if (!push || end !== '' || extra.length) throw error
    endpoint(push)
    await git(path, 'config', '--local', '--fixed-value', '--unset', key, push)
    let restore: string | undefined = name
    try {
      const output = await run()
      restore = replacement
      return output
    } finally {
      if (restore) await git(path, 'config', '--local', '--add', 'remote.' + restore + '.pushurl', push)
    }
  }
}

async function list(path: string): Promise<NetworkResult> {
  async function refs(kind: NetworkRef['kind']) {
    const result = await jj([kind, 'list', '--all-remotes', '--ignore-working-copy', '-T', refTemplate], path)
    return records<Omit<NetworkRef, 'kind'>>(result).filter(ref => ref.remote !== 'git').map(ref => ({ ...ref, kind }))
  }
  const [destinations, bookmarks, tags] = await Promise.all([remotes(path), refs('bookmark'), refs('tag')])
  return { remotes: destinations, refs: [...bookmarks, ...tags] }
}

function refKind(kind: string) {
  if (kind !== 'bookmark' && kind !== 'tag') throw new Error('Choose a bookmark or tag.')
  return kind
}

// A confirmation is single-use, local to this app, and bound to the exact
// repository operation, push endpoint, bookmark selection and dry-run output.
let preview: { confirmation: string; plan: string } | undefined

export async function network(path: string | undefined, request: NetworkRequest, picked?: string): Promise<NetworkResult> {
  if (request.type === 'clone') {
    if (!picked || request.destination !== picked || !isAbsolute(picked)) throw new Error('Choose the destination folder first.')
    if ((await readdir(picked)).length) throw new Error('Choose an empty folder for this clone.')
    const args = ['git', 'clone', '--colocate']
    if (request.branch) args.push('--branch', exact(request.branch))
    if (request.depth !== undefined) {
      if (!Number.isSafeInteger(request.depth) || request.depth < 1) throw new Error('Enter a positive clone depth.')
      args.push('--depth', String(request.depth))
    }
    return { output: await command([...args, '--', endpoint(request.url), picked]) }
  }
  if (!path) throw new Error('Open a repository first.')
  if (request.type === 'list') return list(path)
  const name = remoteName(request.remote)
  const invoke = async (...args: string[]) => ({ output: await command(args, path) })
  if (request.type === 'add' || request.type === 'edit') {
    const url = endpoint(request.url)
    const push = request.pushUrl ? endpoint(request.pushUrl) : undefined
    if (request.type === 'add') return invoke('git', 'remote', 'add', ...push ? ['--push-url', push] : [], '--', name, url)
    return invoke('git', 'remote', 'set-url', '--fetch', url, '--push', push || url, '--', name)
  }
  if (request.type === 'rename') return { output: await changeName(path, name, remoteName(request.name)) }
  if (request.type === 'remove') return { output: await changeName(path, name) }

  const remote = (await remotes(path)).find(item => item.name === name)
  if (!remote) throw new Error('This remote no longer exists.')
  if (request.type === 'track' || request.type === 'untrack') {
    return invoke(refKind(request.ref.kind), request.type, '--remote', exact(name), '--', exact(request.ref.name))
  }
  if (remote.warning) throw new Error(remote.warning)
  if (request.type === 'fetch') {
    const scope = request.scope === 'all' ? ['--branch', '*', '--tag', '*'] : request.scope === 'tracked' ? ['--tracked'] : []
    return invoke('git', 'fetch', '--remote', exact(name), ...scope)
  }
  if (request.type !== 'preview' && request.type !== 'push') throw new Error('Unknown remote action.')
  if (!Array.isArray(request.refs) || !request.refs.length) throw new Error('Choose a bookmark or tag to push.')

  const pending = preview
  preview = undefined
  if (request.type === 'push' && (!pending || pending.confirmation !== request.confirmation)) {
    throw new Error('Preview and confirm this push first.')
  }
  const args = ['git', 'push', '--remote', exact(name)]
  for (const ref of request.refs) args.push('--' + refKind(ref.kind), exact(ref.name))
  const output = await command([...args, '--dry-run'], path)
  const operation = await jj(['op', 'log', '--ignore-working-copy', '-n1', '-G', '-T', 'id'], path)
  const url = remote.pushUrl || remote.url
  const plan = JSON.stringify([path, url, operation, args, output])
  if (request.type === 'preview') {
    if (!output.includes('Changes to push to ')) return { output, endpoint: url }
    preview = { confirmation: randomUUID(), plan }
    return { output, endpoint: url, confirmation: preview.confirmation }
  }
  if (plan !== pending?.plan) throw new Error('The push has changed. Review a fresh preview before pushing.')
  return invoke(...args, '--ignore-working-copy')
}
