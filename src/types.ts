import type { ConflictRequest, ConflictResult } from './conflictTypes'
import type { TimelineRequest, TimelineResult } from './timelineTypes'
import type { NetworkRequest, NetworkResult } from './networkTypes'
export interface Revision {
  changeId: string
  changePrefix: string
  commitId: string
  parents: string[] // full commit ids
  description: string
  author: string
  email: string
  timestamp: string // ISO
  bookmarks: string[]
  tags?: string[]
  signed?: boolean
  workingCopy: boolean
  immutable: boolean
  conflict: boolean
  empty: boolean
}
export interface Bookmark {
  name: string
  target: string | null // full commit id, null if conflicted
}
export interface Repository {
  path: string
  revisions: Revision[]
  bookmarks: Bookmark[]
  // total number of modified, added, deleted etc. files at @
  changedFiles: number
  hasMore: boolean
  stale?: boolean
}
export interface ChangedFile {
  path: string
  status: 'M' | 'A' | 'D' | 'R' | 'C'
  previousPath?: string
}
export type Operation =
  | { type: 'describe'; revision: string; message: string }
  | { type: 'new'; revision: string; message: string }
  | { type: 'edit'; revision: string }
  | { type: 'commit'; revision: string; message: string; paths?: string[]; hunk?: string; lines?: number[] }
  | { type: 'bookmark'; revision: string; name: string; expectedTarget?: string }
  | { type: 'moveFiles'; revision: string; destination: string; paths: string[]; hunk?: string }
  | { type: 'splitFiles'; revision: string; paths: string[]; message: string; hunk?: string; lines?: number[] }
  | { type: 'reorder'; revision: string; destination: string; position: 'before' | 'after' }
  | { type: 'combine'; revision: string; destination: string; message: string }
  | { type: 'deleteBookmark'; name: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'merge'; revision: string; destination: string; others?: string[]; message: string }
  | { type: 'duplicate' | 'revert'; revision: string; destination: string }
  | { type: 'absorb'; revision: string; paths?: string[] }
  | { type: 'restore'; revision: string; paths?: string[]; from?: string }
  | { type: 'sign'; revision: string; key?: string }
  | { type: 'unsign'; revision: string }
  | { type: 'tag'; revision: string; name: string; move: boolean }
  | { type: 'deleteTag'; name: string }
  | { type: 'squash'; revision: string; message: string }
  | { type: 'abandon'; revision: string }
  | { type: 'rebase'; revision: string; destination: string; scope?: 'revision' | 'subtree' | 'branch' }

export interface Workspace {
  name: string; current: boolean; path: string | null; commitId: string; description: string
}
export type WorkspaceTask =
  | { type: 'add'; parent: string; name: string; revision: string }
  | { type: 'rename' | 'forget' | 'switch'; name: string }
  | { type: 'update' }
  | { type: 'sparse'; patterns: string[] }
  | { type: 'reset' }
export interface Identity {
  name: string
  email: string
}

export interface Desktop {
  network(request: NetworkRequest): Promise<NetworkResult>
  timeline(request: TimelineRequest): Promise<TimelineResult>
  conflict(request: ConflictRequest): Promise<ConflictResult>
  query(expression: string, limit: number): Promise<Repository>
  workspaces(): Promise<{items: Workspace[]; patterns: string[]}>
  workspace(task: WorkspaceTask): Promise<Repository>
  tags(): Promise<{ name: string; target: string[] }[]>
  catalog(): Promise<import('./commands').CommandEntry[]>
  help(name: string): Promise<string>
  terminal(args: string[], cols: number, rows: number): Promise<number | null>
  terminalInput(data: string): Promise<void>
  terminalResize(cols: number, rows: number): Promise<void>
  terminalStop(): Promise<void>
  onTerminalData(listener: (data: string) => void): () => void
  platform: string
  setIdentity(identity: Identity): Promise<void>
  start(): Promise<{ recent: string[]; version: string | null; samplePath: string }>
  sample(): Promise<Repository>
  choose(): Promise<string | null>
  open(path: string, init: boolean): Promise<Repository>
  refresh(more?: boolean): Promise<Repository>
  files(commitId: string): Promise<ChangedFile[]>
  diff(commitId: string, file: ChangedFile): Promise<string>
  run(operation: Operation): Promise<Repository>
  reveal(): Promise<void>
  copy(text: string): Promise<void>
  forget(path: string): Promise<void>
}
