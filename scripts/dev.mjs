import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import electron from 'electron'
import './desktop.mjs'

const server = await createServer({ server: { host: '127.0.0.1' } })
await server.listen()
const url = server.resolvedUrls.local[0]
server.printUrls()
const child = spawn(electron, ['.'], {
  env: { ...process.env, JUNCTION_DEV_URL: url },
  stdio: 'inherit',
})
child.on('exit', async code => {
  await server.close()
  process.exitCode = code ?? 0
})
