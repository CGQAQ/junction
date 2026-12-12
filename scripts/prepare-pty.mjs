import { chmod, access } from 'node:fs/promises'
import { join } from 'node:path'

// The npm tarball can lose the spawn helper's executable bit.
if (process.platform === 'darwin') {
  for (const dir of ['build/Release', 'prebuilds/darwin-' + process.arch]) {
    const file = join('node_modules/node-pty', dir, 'spawn-helper')
    if (await access(file).then(() => true, () => false)) await chmod(file, 0o755)
  }
}
