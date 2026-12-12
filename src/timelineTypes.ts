export type TimelineEntry = {
  id: string
  description: string
  time: string
  user: string
  parents: number
  workspace?: string
  operation?: string
  action?: string
}

export type Recovery = 'restore' | 'revert' | 'recover' | 'abandon' | 'integrate'

export type TimelineRequest =
  | { type: 'list'; revision?: string; limit: number }
  | { type: 'inspect'; id: string; evolution: boolean; from?: string; summary?: boolean }
  | { type: Recovery; id: string; head: string; tracking?: boolean; confirmation?: string }

export type TimelinePage = { entries: TimelineEntry[]; head: string; hasMore: boolean }
export type TimelineResult = TimelinePage | { text: string }
