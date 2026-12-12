import { join } from 'node:path'
import { realpath, lstat } from 'node:fs/promises'
import { jj, records, visible } from './jj.ts'
import type { Workspace, WorkspaceTask } from '../src/types.ts'

const workspaceTemplate = String.raw`json({
  "current"=>current_workspace, "path"=>root, "name"=>name,
  "commitId"=>target.commit_id(), "description"=>target.description()
}) ++ "\n"`

export async function workspaces(path: string) {
  const items = records<Workspace>(await jj(['workspace', 'list', '--ignore-working-copy', '-T', workspaceTemplate], path))
  const patterns = (await jj(['sparse', 'list', '--ignore-working-copy'], path)).split(/\r?\n/).filter(Boolean)
  return { items, patterns }
}

export async function workspace(path: string, task: WorkspaceTask, picked?: string) {
  if ('name' in task && (typeof task.name !== 'string' || !task.name.trim() || /[\0\r\n]/.test(task.name))) {
    throw new Error('Enter a workspace name.')
  }
  switch (task.type) {
    case 'switch':
    case 'forget': {
      const entry = (await workspaces(path)).items.find(item => item.name === task.name && !item.current)
      if (!entry) throw new Error('Select another workspace.')
      if (task.type === 'switch') {
        if (!entry.path) throw new Error('Location unknown. Open this workspace from the folder picker.')
        const root = await realpath(entry.path)
        const other = (await workspaces(root)).items
        if (!other.some(item => item.current && item.name === entry.name) ||
          !other.some(item => item.path === path)) throw new Error('Workspace locations changed. Open the folder again.')
        return root
      }
      await jj(['workspace', 'forget', '--', task.name], path)
      break
    }
    case 'rename':
      await jj(['workspace', 'rename', '--', task.name], path)
      break
    case 'add': {
      if (!picked || task.parent !== picked) throw new Error('Choose a parent folder first.')
      if (/[/\\:*?"<>|]/.test(task.name) || /^\.+$|[. ]$/.test(task.name)) throw new Error('Use a single folder name.')
      const dest = join(picked, task.name)
      const exists = await lstat(dest).catch(e => { if (e.code !== 'ENOENT') throw e })
      if (exists) throw new Error('A file or directory with that name already exists.')
      await jj(['workspace', 'add', '--no-colocate', '--name=' + task.name, '-r', visible(task.revision), '--', dest], path)
      return await realpath(dest)
    }
    case 'update':
      await jj(['workspace', 'update-stale'], path)
      break
    case 'reset':
      await jj(['sparse', 'reset'], path)
      break
    case 'sparse': {
      if (!Array.isArray(task.patterns) || !task.patterns.length || task.patterns.some(p =>
        typeof p !== 'string' || !p || /[\0\r\n]/.test(p))) throw new Error('Enter one pattern per line.')
      await jj(['sparse', 'set', '--clear', ...task.patterns.map(p => '--add=' + p)], path)
      break
    }
    default: throw new Error('Unknown workspace task.')
  }
  return path
}

export async function tags(path: string) {
  const output = await jj(['tag', 'list', '--ignore-working-copy', '-T', 'if(!remote, json(self) ++ "\\n")'], path)
  return records<{name: string; target: string[]}>(output)
}
