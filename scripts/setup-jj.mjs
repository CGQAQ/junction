// Pin a matching, native CLI on each build host. No system-wide install needed.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const version = '0.48.0'
const digests = {
  'aarch64-apple-darwin': 'b07c08bb399066b4997322f368a2b55c0cac904e20027a2cd8ba0dbbcca65ede',
  'x86_64-apple-darwin': '1e7073ad1a591eec68cbdbe00706fcb2f1078505c5f687af3cb3b66e8a8d32f7',
  'aarch64-pc-windows-msvc': 'acfdedc29abb097c974c23e4cc964bf8d9a0467afdc2ffbe1bed88038c6a9bc4',
  'x86_64-pc-windows-msvc': 'aa752a2ec0f9c71495b7f8a2aaf26c0f5569597a2dcd42b9172089e2da4ca6c5',
  'aarch64-unknown-linux-musl': '70e76772b37f5ef6bab8f896958b9bff9c9ace880b7219f7ca22a31887603dd9',
  'x86_64-unknown-linux-musl': '8b9f6a597d9c06a6e12cc4462438ce0b19c8bf493344423f8d66a099601ffd2e',
}

const windows = process.platform === 'win32'
const os = { darwin: 'apple-darwin', win32: 'pc-windows-msvc', linux: 'unknown-linux-musl' }[process.platform]
const cpu = { x64: 'x86_64', arm64: 'aarch64' }[process.arch]
const target = cpu + '-' + os
const digest = digests[target]
if (!digest) throw new Error('Unsupported platform: ' + process.platform + ' ' + process.arch)

const tool = '.tools/' + (windows ? 'jj.exe' : 'jj')
const marker = '.tools/release'
if (existsSync(tool) && existsSync(marker) && await readFile(marker, 'utf8') === digest) process.exit(0)

const file = 'jj-v' + version + '-' + target + (windows ? '.zip' : '.tar.gz')
const source = 'https://github.com/jj-vcs/jj/releases/download/v' + version + '/' + file
console.log('Downloading', file)
const response = await fetch(source)
if (!response.ok) throw new Error(response.status + ' fetching ' + source)
const bytes = Buffer.from(await response.arrayBuffer())
if (createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('jj release checksum mismatch')
await mkdir('.tools', { recursive: true })
const archive = '.tools/' + file
await writeFile(archive, bytes)
execFileSync('tar', ['-xf', archive, '-C', '.tools'])
execFileSync(tool, ['--version'], { stdio: 'inherit' })
await writeFile(marker, digest)
await unlink(archive)
