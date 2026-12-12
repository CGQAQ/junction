import { jj } from './jj.ts'
import type { CommandEntry } from '../src/commands.ts'

export function helpFor(command: string) {
  if (typeof command !== 'string' || !/^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*){0,4}$/.test(command)) {
    throw new Error('Invalid help topic.')
  }
  return jj(['help', '--', ...command.split(' ')])
}

// jj emits one second-level heading per documented command, including
// nested commands. Read the index in one process without running each command.
export async function catalog() {
  const help = await jj(['util', 'markdown-help'])
  const entries: CommandEntry[] = []
  for (const match of help.matchAll(/^## `jj ([a-z0-9 -]+)`\r?\n\r?\n([^\r\n]+)/gm)) {
    entries.push({ name: match[1], summary: match[2].replace(/ \[.*$/, '').replaceAll('`', '') })
  }
  if (!entries.length) throw new Error('Could not read the jj command index. Type a command to run it directly.')
  return entries
}
