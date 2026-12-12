// jj runs this self-contained function in its temporary diff editor directories.
// Use the application's own Node runtime, including when bundled into an asar.
function selectHunk() {
  const fs = process.getBuiltinModule('fs')
  const { join } = process.getBuiltinModule('path')
  const { isUtf8 } = process.getBuiltinModule('buffer')
  const [left, right] = process.argv.slice(1)
  const { parts, before, after, mask } = JSON.parse(process.env.JUNCTION_HUNK!)

  function open(root: string, writable: boolean) {
    let path = root
    for (const part of parts) {
      if (!fs.lstatSync(path).isDirectory()) throw new Error('Expected a plain directory.')
      path = join(path, part)
    }
    const file = fs.lstatSync(path)
    if (!file.isFile() || file.nlink !== 1 || file.size > 16 * 1024 * 1024) {
      throw new Error('Hunks require a regular text file up to 16 MiB.')
    }
    const flags = writable ? fs.constants.O_RDWR : fs.constants.O_RDONLY
    const fd = fs.openSync(path, flags | fs.constants.O_NOFOLLOW)
    const stat = fs.fstatSync(fd)
    if (file.ino !== stat.ino || file.dev !== stat.dev) throw new Error('File changed during selection.')
    const bytes = fs.readFileSync(fd)
    if (!isUtf8(bytes) || bytes.includes(0)) throw new Error('Hunks require UTF-8 text.')
    return { fd, bytes, executable: stat.mode & 0o111 }
  }

  // Locate byte boundaries, preserving CRLF, a UTF-8 BOM and a missing final LF.
  function range(bytes: Buffer, [skip, count]: number[]) {
    let offset = 0
    function advance(lines: number) {
      for (let i = 0; i < lines; i++) {
        if (offset >= bytes.length) throw new Error('Hunk exceeds file length.')
        const lf = bytes.indexOf(10, offset)
        offset = lf < 0 ? bytes.length : lf + 1
      }
      return offset
    }
    return [advance(skip), advance(count)]
  }

  try {
    const original = open(left, false)
    const edited = open(right, true)
    if (original.executable !== edited.executable) throw new Error('File mode changed. Move the whole file.')
    const [a, b] = range(original.bytes, before)
    const [c, d] = range(edited.bytes, after)
    function partial() {
      const pieces: Buffer[] = []
      let i = a, j = c
      function take(bytes: Buffer, offset: number, end: number, keep: boolean) {
        if (offset >= end) throw new Error('Line selection exceeds hunk.')
        const lf = bytes.indexOf(10, offset)
        const next = lf < 0 ? end : lf + 1
        if (keep) pieces.push(bytes.subarray(offset, next))
        return next
      }
      for (const op of mask) {
        if ('=-d'.includes(op)) i = take(original.bytes, i, b, op !== '-')
        if ('=+a'.includes(op)) j = take(edited.bytes, j, d, op === '+')
      }
      if (i !== b || j !== d) throw new Error('Line selection no longer matches the hunk.')
      return Buffer.concat(pieces)
    }
    const selected = Buffer.concat([
      original.bytes.subarray(0, a), mask ? partial() : edited.bytes.subarray(c, d), original.bytes.subarray(b),
    ])
    if (selected.equals(original.bytes)) throw new Error('The selected hunk has no changes.')
    if (fs.writeSync(edited.fd, selected, 0, selected.length, 0) !== selected.length) {
      throw new Error('Could not write the entire hunk.')
    }
    fs.ftruncateSync(edited.fd, selected.length)
    fs.closeSync(edited.fd)
    fs.closeSync(original.fd)
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}

// Caller verifies that this exact header is present in the source file's diff.
export function hunkTool(path: string, header: string, mask?: string): { args: string[]; env: NodeJS.ProcessEnv } {
  if (typeof path !== 'string' || /[\\:\0]/.test(path) || path.split('/').some(p => !p || p === '.' || p === '..')) {
    throw new Error('Invalid hunk path.')
  }
  const match = typeof header === 'string' && /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: [^\r\n]*)?$/.exec(header)
  if (!match) throw new Error('Invalid hunk header.')
  function span(first: string, length = '1') {
    const count = Number(length)
    // Nonempty ranges are 1-based. Empty ranges specify the preceding line.
    const skip = Number(first) - (count ? 1 : 0)
    if (skip < 0 || !Number.isSafeInteger(skip + count)) throw new Error('Invalid hunk range.')
    return [skip, count]
  }
  const before = span(match[1], match[2])
  const after = span(match[3], match[4])
  const editor = ['-e', '(' + selectHunk.toString() + ')()', '$left', '$right']
  return {
    args: [
      '--tool', 'junction',
      '--config', 'merge-tools.junction.program=' + JSON.stringify(process.execPath),
      '--config', 'merge-tools.junction.edit-invocation-mode="dir"',
      '--config', 'merge-tools.junction.edit-args=' + JSON.stringify(editor),
    ],
    env: {
      ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1', NODE_OPTIONS: '',
      JUNCTION_HUNK: JSON.stringify({ parts: path.split('/'), before, after, mask }),
    },
  }
}
