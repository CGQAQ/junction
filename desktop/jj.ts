import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { dirname, join } from 'node:path'
import type { ChangedFile, Identity, Operation, Repository, Revision } from '../src/types.ts'
import { hunkTool } from './hunks.ts'

// Optional override for commands launched by this app. Leave jj config untouched.
let identity: NodeJS.ProcessEnv = {}
export function setIdentity({ name, email }: Identity) {
  if (typeof name !== 'string' || typeof email !== 'string' || !!name !== !!email
    || /[\0\r\n]/.test(name + email)) throw new Error('Enter both the author name and email, or clear both.')
  identity = name ? { JJ_USER: name, JJ_EMAIL: email } : {}
}

type Command = string[] | { args: string[]; env: NodeJS.ProcessEnv }

// Use --repository instead of starting the process inside the selected directory.
// In particular, Windows mustn't search the checkout for an executable named jj.
export function jj(command: Command, path?: string, verbose = false): Promise<string> {
  const { args, env } = Array.isArray(command) ? { args: command, env: {} } : command
  const flags = ['--no-pager', '--color=never', ...(verbose ? [] : ['--quiet'])]
  if (path) flags.push('--repository', path)
  return new Promise((resolve, reject) => {
    const child = execFile(process.env.JJ_BINARY || 'jj', [...flags, ...args], {
      env: { ...process.env, ...identity, ...env },
      windowsHide: true,
      timeout: args[0] === 'git' && ['fetch', 'push', 'clone'].includes(args[1]) ? 600_000 : 90_000,
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8',
    }, (error, stdout, stderr) => {
      if (!error) return resolve(verbose ? stdout + stderr : stdout)
      if (error.code === 'ENOENT') return reject(new Error('Could not find jj. Install Jujutsu or set JJ_BINARY and restart.'))
      if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(new Error('The jj output exceeds the 16 MiB display limit.'))
      if (error.killed) return reject(new Error('jj took too long. Refresh to check the repository state.'))
      reject(new Error(stderr.trim() || error.message))
    })
    child.stdin?.end()
  })
}

export function commandEnv() { return { ...process.env, ...identity } }

export async function version(): Promise<string | null> {
  try {
    return (await jj(['--version'])).match(/^jj (\d+\.\d+\.\d+)/)?.[1] ?? null
  } catch {
    return null
  }
}

export async function open(path: string, init: boolean): Promise<Repository> {
  let root = await realpath(path)
  if (init) {
    await jj(['git', 'init', '--colocate', '--', root])
  } else {
    // --repository expects the workspace root, even when a subfolder was chosen.
    while (!existsSync(join(root, '.jj'))) {
      if (root === dirname(root)) throw new Error('No jj workspace found. Open a Jujutsu repository or initialize one first.')
      root = dirname(root)
    }
  }
  return refresh(root)
}

// Bound history traversal without dropping the working copy or old bookmarks.
// One JSON record per commit keeps metadata and the file count in one snapshot.
export const pageSize = 150
const revisionTemplate = String.raw`json({
  "changePrefix" => change_id.shortest(8).prefix(),
  "changeId" => change_id, "commitId" => commit_id,
  "parents" => parents.map(|p| p.commit_id()), "description" => description,
  "author" => author.name(), "email" => author.email(), "timestamp" => author.timestamp(),
  "bookmarks" => local_bookmarks.map(|b| b.name()), "tags" => local_tags.map(|t| t.name()),
  "signed" => if(signature, true, false),
  "conflicted" => local_bookmarks.filter(|b| b.conflict()).map(|b| b.name()),
  "workingCopy" => current_working_copy, "immutable" => immutable,
  "conflict" => conflict, "empty" => empty,
  "changedFiles" => if(current_working_copy, diff.files().len(), 0)
}) ++ "\n"`

export function records<T>(output: string): T[] {
  try {
    return output.split('\n').filter(Boolean).map(line => JSON.parse(line))
  } catch {
    throw new Error('Could not read jj output. Check that your version of Jujutsu supports JSON templates.')
  }
}

export async function refresh(path: string, limit = pageSize, expression?: string): Promise<Repository> {
  if (!Number.isSafeInteger(limit) || limit < 1 || (expression !== undefined &&
    (typeof expression !== 'string' || !expression.trim() || expression.length > 8192))) {
    throw new Error('Invalid revision query.')
  }
  const history = `@ | bookmarks() | latest(ancestors(visible_heads(), ${limit}), ${limit})`
  const args = ['log', '--no-graph', ...(expression
    ? ['--ignore-working-copy', '--revision=' + expression, '--limit=' + (limit + 1)]
    : ['-r', history]), '-T', revisionTemplate]
  let log: string
  let stale = false
  try {
    log = await jj(args, path)
  } catch (error) {
    // Another workspace may have rewritten an ancestor. Show the recorded
    // tree first, so opening this workspace never implicitly replaces files.
    if (expression || !(error instanceof Error) || !/working copy is stale/i.test(error.message)) throw error
    stale = true
    log = await jj([...args, '--ignore-working-copy'], path)
  }
  const rows = records<Revision & { conflicted: string[]; changedFiles: number }>(log)
  const more = rows.length > limit
  if (expression && more) rows.pop()
  const targets = new Map<string, string | null>()
  let changedFiles = 0
  const revisions = rows.map(({ conflicted, changedFiles: count, ...revision }) => {
    if (revision.workingCopy) changedFiles = count
    for (const name of revision.bookmarks) {
      targets.set(name, conflicted.includes(name) ? null : revision.commitId)
    }
    revision.description = revision.description.replace(/\r?\n$/, '')
    return revision
  })
  const bookmarks = [...targets].map(([name, target]) => ({ name, target }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const loaded = new Set(revisions.map(r => r.commitId))
  const hasMore = expression ? more : revisions.some(r => r.parents.some(id => !loaded.has(id))) || revisions.length >= limit
  return { path, revisions, bookmarks, changedFiles, hasMore, ...(stale && { stale }) }
}

export function commit(id: string): string {
  if (typeof id !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)) {
    throw new Error('Expected a full commit ID.')
  }
  return `commit_id(${id})`
}

// Quote jj literals, including paths containing fileset operators or glob chars.
export function quote(value: string): string {
  if (typeof value !== 'string' || !value || value.includes('\0')) throw new Error('Invalid path or bookmark name.')
  return '"' + value.replace(/["\\]/g, '\\$&') + '"'
}

const fileTemplate = String.raw`json({"status" => status_char, "path" => path, "previousPath" => source.path()}) ++ "\n"`

export async function files(path: string, commitId: string): Promise<ChangedFile[]> {
  const output = await jj(['diff', '--ignore-working-copy', '-r', commit(commitId), '-T', fileTemplate], path)
  return records<ChangedFile>(output).map(file => {
    if (file.previousPath === file.path) delete file.previousPath
    return file
  })
}

export function diff(path: string, commitId: string, file: ChangedFile): Promise<string> {
  return jj(['diff', '--ignore-working-copy', '--git', '-r', commit(commitId), '--', 'root-file:' + quote(file.path)], path)
}

// The renderer sends displayed target paths. Resolve them against the exact
// source revision, including both ends of a rename but only the target of a copy.
async function selectedFiles(path: string, revision: string, paths: string[]) {
  if (!Array.isArray(paths) || !paths.length || new Set(paths).size !== paths.length) {
    throw new Error('Select one or more distinct changed files.')
  }
  const entries = await files(path, revision)
  const requested = new Set(paths)
  const selected = entries.filter(file => requested.has(file.path))
  if (selected.length !== paths.length || new Set(selected.map(file => file.path)).size !== paths.length) {
    throw new Error('The file selection no longer matches the changed files. Please refresh and try again.')
  }
  const affected = (file: ChangedFile) =>
    file.status === 'R' && file.previousPath ? [file.previousPath, file.path] : [file.path]
  const expanded = new Set(selected.flatMap(affected))
  if (entries.some(file => !requested.has(file.path) && affected(file).some(name => expanded.has(name)))) {
    throw new Error('The selection overlaps another file change. Select the related files together.')
  }
  return { selected, filesets: [...expanded].map(name => 'root-file:' + quote(name)) }
}

function message(value: string): string {
  if (typeof value !== 'string' || value.includes('\0')) throw new Error('Invalid description.')
  return '--message=' + value
}

const guardTemplate = String.raw`json({
  "commitId" => commit_id, "workingCopy" => current_working_copy,
  "bookmarks" => local_bookmarks.filter(|b| !b.conflict()).map(|b| b.name()),
  "conflict" => conflict, "immutable" => immutable, "immutableParents" => parents.map(|p| p.immutable())
}) ++ "\n"`

export function visible(id: string) {
  return `(${commit(id)} & ::visible_heads())`
}

type Guard = Pick<Revision, 'commitId' | 'workingCopy' | 'immutable' | 'bookmarks' | 'conflict'> & { immutableParents: boolean[] }

// Select additions and deletions by their offset in the exact displayed hunk.
// Copy bytes from jj's temporary files to preserve line endings and encoding.
function hunkMask(patch: string, header: string, lines: number[]) {
  if (!Array.isArray(lines) || !lines.length) throw new Error('Choose lines to include.')
  const raw = patch.split(/\r?\n/)
  const remaining = new Set(lines)
  let mask = ''
  for (const line of raw.slice(raw.indexOf(header) + 1)) {
    if (line.startsWith('@@') || line.startsWith('diff --git ')) break
    if (line.startsWith(' ')) mask += '='
    if (/^[+-]/.test(line)) mask += remaining.delete(mask.length) ? line[0] : line[0] === '+' ? 'a' : 'd'
  }
  if (remaining.size || mask.length > 12000) throw new Error('Invalid or oversized line selection.')
  return mask
}

async function operationArgs(path: string, op: Operation): Promise<Command> {
  if (op.type === 'undo' || op.type === 'redo') return [op.type]
  if (op.type === 'deleteTag') return ['tag', 'delete', '--', 'exact:' + quote(op.name)]
  if (op.type === 'deleteBookmark') return ['bookmark', 'delete', '--', 'exact:' + quote(op.name)]

  // Snapshot external edits before mutating. Hidden commit IDs remain resolvable
  // after rewrites, and jj commit always acts on @ regardless of the selection.
  const hasDestination = 'destination' in op
  const target = visible(op.revision)
  const destination = hasDestination ? visible(op.destination) : ''
  const expected = op.type === 'bookmark' && op.expectedTarget !== undefined ? visible(op.expectedTarget) : ''
  const extras = op.type === 'merge' && op.others ? op.others.map(visible) : []
  const from = op.type === 'restore' && op.from !== undefined ? visible(op.from) : ''
  const selection = [target, destination, expected, from, ...extras].filter(Boolean).join(' | ')
  const log = await jj(['log', '-G', '-r', selection, '-T', guardTemplate], path)
  const checks = records<Guard>(log)
  const source = checks.find(row => row.commitId === op.revision)
  const other = hasDestination ? checks.find(row => row.commitId === op.destination) : undefined
  if (!source || (from && checks.length !== 2) || (op.type === 'commit' && !source.workingCopy) || (hasDestination && !other)) {
    throw new Error('That revision has changed. Please refresh and try again.')
  }
  if (source === other && op.type !== 'revert' && op.type !== 'duplicate') throw new Error('Choose a different destination revision.')
  if ((op.type === 'combine' || op.type === 'moveFiles') && other?.immutable) {
    throw new Error('Cannot move changes into an immutable revision.')
  }
  switch (op.type) {
    case 'describe': return ['describe', target, message(op.message)]
    case 'merge': {
      if (checks.length !== 2 + extras.length) throw new Error('Choose distinct, visible parents.')
      return ['new', target, destination, ...extras, message(op.message)]
    }
    case 'duplicate': return ['duplicate', target, '--onto', destination]
    case 'revert': return ['revert', '-r', target, '--onto', destination]
    case 'tag': return ['tag', 'set', '-r', target, ...(op.move ? ['--allow-move'] : []), '--', quote(op.name)]
    case 'unsign': return ['unsign', '-r', target]
    case 'sign': return ['sign', '-r', target, ...(op.key ? ['--key=' + op.key] : [])]
    case 'absorb':
    case 'restore': {
      const spec = op.paths ? (await selectedFiles(path, op.revision, op.paths)).filesets : []
      if (from) return ['restore', '--from', from, '--into', target, '--', ...spec]
      return [op.type, op.type === 'absorb' ? '--from' : '--changes-in', target, '--', ...spec]
    }
    case 'new': return ['new', target, message(op.message)]
    case 'edit': return ['edit', target]
    case 'bookmark':
      if (!expected) return ['bookmark', 'set', '--allow-backwards', '-r', target, '--', quote(op.name)]
      if (!checks.some(row => row.commitId === op.expectedTarget && row.bookmarks.includes(op.name))) {
        throw new Error('That bookmark has changed. Please refresh and try again.')
      }
      return ['bookmark', 'move', '--allow-backwards', '--from', expected, '--to', target, '--', 'exact:' + quote(op.name)]
    case 'abandon': return ['abandon', target]
    case 'rebase': return ['rebase', op.scope === 'subtree' ? '-s' : op.scope === 'branch' ? '-b' : '-r', target, '--onto', destination]
    case 'reorder':
      if (op.position !== 'before' && op.position !== 'after') throw new Error('Invalid insertion position.')
      return ['rebase', '-r', target, '--insert-' + op.position, destination]
    case 'splitFiles':
    case 'commit':
    case 'moveFiles': {
      // Inserting before the source keeps its ID, bookmarks and @ on the remainder.
      const base = op.type === 'moveFiles'
        ? ['squash', '--from', target, '--into', destination, '--keep-emptied', '--use-destination-message']
        : op.type === 'commit' ? ['commit', message(op.message)]
          : ['split', '-r', target, '--insert-before', target, message(op.message)]
      if (op.type === 'commit' && !op.paths && !op.hunk) return base
      if (!op.paths) throw new Error('Select a file.')
      const { selected, filesets } = await selectedFiles(path, op.revision, op.paths)
      if (op.hunk === undefined) return [...base, '--', ...filesets]
      const [file] = selected
      if (selected.length !== 1 || file.status !== 'M' || source.conflict) {
        throw new Error('Select a hunk from a single modified file in a conflict-free revision.')
      }
      const patch = await diff(path, op.revision, file)
      if (typeof op.hunk !== 'string' || !/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(op.hunk)
        || patch.split(/\r?\n/).filter(line => line === op.hunk).length !== 1) {
        throw new Error('That hunk has changed. Please refresh and try again.')
      }
      const lines = 'lines' in op ? op.lines : undefined
      const tool = hunkTool(file.path, op.hunk, lines ? hunkMask(patch, op.hunk, lines) : undefined)
      return { args: [...base, ...tool.args, '--', ...filesets], env: tool.env }
    }
    case 'combine': return ['squash', '--from', target, '--into', destination, message(op.message)]
    case 'squash':
      if (source.immutableParents.length !== 1) throw new Error('Squashing requires exactly one parent.')
      if (source.immutable || source.immutableParents[0]) throw new Error('Cannot squash an immutable revision or squash into one.')
      return ['squash', '-r', target, message(op.message)]
    default: throw new Error('Unknown operation.')
  }
}

export async function run(path: string, operation: Operation, limit = pageSize): Promise<Repository> {
  const command = await operationArgs(path, operation)
  try {
    await jj(command, path)
  } catch (error) {
    // An immediate undo and repeat can produce the same Git object within one
    // timestamp second. Revalidate both ends before a single retry of this error.
    if (!('destination' in operation) || !(error instanceof Error)
      || !/Newly-created commit [0-9a-f]{40,64} already exists/.test(error.message)) throw error
    await delay(1050)
    await jj(await operationArgs(path, operation), path)
  }
  return refresh(path, limit)
}
