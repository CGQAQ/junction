export type NetworkRequest =
  | { type: 'list' }
  | { type: 'clone'; url: string; destination: string; branch?: string; depth?: number }
  | { type: 'add' | 'edit'; remote: string; url: string; pushUrl?: string }
  | { type: 'rename'; remote: string; name: string }
  | { type: 'remove'; remote: string }
  | { type: 'fetch'; remote: string; scope?: 'all' | 'tracked' }
  | { type: 'track' | 'untrack'; remote: string; ref: RefName }
  | { type: 'preview'; remote: string; refs: RefName[] }
  | { type: 'push'; remote: string; refs: RefName[]; confirmation: string }

export type Remote = { name: string; url: string; pushUrl?: string; warning?: string }
export type RefName = { kind: 'bookmark' | 'tag'; name: string }
export type NetworkRef = RefName & { remote: string | null; tracked: boolean; id: string }
export interface NetworkResult {
  remotes?: Remote[]
  refs?: NetworkRef[]
  output?: string
  endpoint?: string
  confirmation?: string
}
