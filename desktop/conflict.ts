import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConflictRequest, ConflictResult } from '../src/conflictTypes.ts'
import { jj, quote, records, visible } from './jj.ts'

// A merge can have conflicts even when the revision's own diff is empty.
const template = String.raw`json(immutable) ++ "\n" ++ conflicted_files.map(|f| json({
  "path" => f.path(), "sides" => f.conflict_side_count(),
  "regular" => f.added_values().filter(|v| v && v.file_type() == "file").len(),
  "special" => f.removed_values().filter(|v| v && v.file_type() != "file").len()
}) ++ "\n").join("")`

type Entry = { path: string; sides: number; regular: number; special: number }

// Executed by jj in the app's own Node runtime. The only paths used here are
// jj's temporary merge inputs/output and our private one-use exchange file.
function mergeEditor() {
  const fs = process.getBuiltinModule('fs')
  const { isUtf8 } = process.getBuiltinModule('buffer')
  const [size, a, b, c, output] = process.argv.slice(1)
  const exchange = process.env.JUNCTION_EXCHANGE!
  const markerLength = Number(size)
  const applying = process.env.JUNCTION_APPLY === '1'
  function open(path: string, writable = false) {
    const file = fs.lstatSync(path)
    if (!file.isFile() || file.nlink !== 1 || file.size > 4 * 1024 * 1024) {
      throw new Error('The merge editor supports regular files up to 4 MiB.')
    }
    const fd = fs.openSync(path, (writable ? fs.constants.O_RDWR : fs.constants.O_RDONLY) | fs.constants.O_NOFOLLOW)
    const stat = fs.fstatSync(fd)
    if (file.ino !== stat.ino || file.dev !== stat.dev) throw new Error('The merge file changed.')
    const bytes = fs.readFileSync(fd)
    if (!isUtf8(bytes) || bytes.includes(0)) throw new Error('The merge editor requires UTF-8 text.')
    if (!writable) fs.closeSync(fd)
    return { fd, text: bytes.toString() }
  }
  try {
    if (process.env.JUNCTION_APPLY === 'empty') {
      const { fd } = open(process.argv[1], true)
      fs.ftruncateSync(fd, 0)
      fs.closeSync(fd)
      return
    }
    const left = open(a).text, base = open(b).text, right = open(c).text
    const { fd, text: merged } = open(output, applying)
    if (!applying) {
      const preview = { type: 'preview', left, base, right, merged, markerLength }
      fs.writeFileSync(exchange, JSON.stringify(preview), { flag: 'wx', mode: 0o600 })
      process.exit(1) // Explicitly cancel jj resolve without touching its output.
    }
    const text = open(exchange).text
    const markers = new RegExp('^(?:<{' + size + '}|>{' + size + '}|[|]{' + size + '})(?: |$)', 'm')
    if (!text || markers.test(text)) throw new Error('Remove conflict markers before applying the resolution.')
    const bytes = Buffer.from(text)
    if (fs.writeSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) throw new Error('Incomplete merge output.')
    fs.ftruncateSync(fd, bytes.length)
    fs.closeSync(fd)
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}

export async function conflict(path: string, request: ConflictRequest): Promise<ConflictResult> {
  const revision = visible(request.revision)
  const log = await jj(['log', '-G', '-r', revision, '-T', template], path)
  const [immutable, ...entries] = records<boolean | Entry>(log)
  if (typeof immutable !== 'boolean') throw new Error('That revision changed. Refresh and try again.')
  const files = (entries as Entry[]).map(({ path, sides, regular, special }) => ({
    path,
    problem: sides !== 2 ? 'Use jj resolve --tool :editor for conflicts with more than two sides.'
      : regular !== 2 || special ? 'Use jj resolve for conflicts involving deletions, directories or symlinks.'
      : undefined,
  }))
  if (request.type === 'list') return { type: 'list', files }
  if (request.type !== 'preview' && request.type !== 'apply') throw new Error('Unknown conflict operation.')
  if (immutable) throw new Error('This change is immutable.')
  const selected = files.find(entry => entry.path === request.file)
  if (!selected) throw new Error('This file has no conflict in the selected revision.')
  if (selected.problem) throw new Error(selected.problem)
  const apply = request.type === 'apply'
  if (apply && (typeof request.text !== 'string' || request.text.includes('\0')
    || Buffer.byteLength(request.text) > 4 * 1024 * 1024 || Buffer.from(request.text).toString() !== request.text)) {
    throw new Error('Enter a UTF-8 resolution up to 4 MiB.')
  }

  const runtime = { ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1', NODE_OPTIONS: '' }
  const program = 'merge-tools.junction.program=' + JSON.stringify(process.execPath)
  const fileset = 'root-file:' + quote(selected.path)
  const script = ['-e', '(' + mergeEditor.toString() + ')()']
  if (apply && request.text === '') {
    // jj resolve treats an empty output as cancellation. Validate the same merge
    // inputs, then truncate only the temporary right-hand file in jj diffedit.
    // Comparing with root() includes conflicts even on an otherwise empty merge.
    await conflict(path, { type: 'preview', revision: request.revision, file: request.file })
    await jj({
      args: [
        'diffedit', '--from', 'root()', '--to', revision, '--tool', 'junction',
        '--config', program,
        '--config', 'merge-tools.junction.edit-invocation-mode="file-by-file"',
        '--config', 'merge-tools.junction.edit-args=' + JSON.stringify([...script, '$right']),
        '--', fileset,
      ],
      env: { ...runtime, JUNCTION_APPLY: 'empty' },
    }, path)
    return { type: 'applied' }
  }
  const dir = await mkdtemp(join(tmpdir(), 'junction-merge-'))
  const exchange = join(dir, 'result')
  const editor = [...script, '$marker_length', '$left', '$base', '$right', '$output']
  try {
    if (apply) await writeFile(exchange, request.text, { flag: 'wx', mode: 0o600 })
    const args = [
      'resolve', '-r', revision, '--tool', 'junction',
      ...(apply ? [] : ['--ignore-working-copy', '--no-integrate-operation']),
      '--config', program,
      '--config', 'merge-tools.junction.merge-args=' + JSON.stringify(editor),
      '--config', 'merge-tools.junction.merge-tool-edits-conflict-markers=true',
      '--config', 'merge-tools.junction.conflict-marker-style="git"',
      '--config', 'merge-tools.junction.merge-conflict-exit-codes=[]',
      '--', fileset,
    ]
    const env = {
      ...runtime,
      JUNCTION_EXCHANGE: exchange, JUNCTION_APPLY: apply ? '1' : '0',
    }
    try {
      await jj({ args, env }, path)
    } catch (error) {
      if (apply) throw error
      const preview = await readFile(exchange, 'utf8').catch(() => null)
      if (!preview) throw error
      return JSON.parse(preview)
    }
    if (!apply) throw new Error('No preview was produced for that conflict.')
    return { type: 'applied' }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
