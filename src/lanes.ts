import type { Revision } from './types.ts'

export interface Edge {
  from: number
  to: number
  colorLane: number
}

export interface GraphRow {
  lane: number
  workingCopy: boolean
  above: Edge[]
  below: Edge[]
}

export const laneX = (lane: number) => 20 + lane * 19

// Process children before their parents. A reservation keeps a line open
// across intervening rows until the corresponding parent is encountered.
export function layout(revisions: Pick<Revision, 'commitId' | 'parents' | 'workingCopy'>[]) {
  const future = new Set(revisions.map(r => r.commitId))
  let active = new Map<string, number>()
  let above: Edge[] = []
  let width = 82

  const rows: GraphRow[] = revisions.map(({ commitId, parents, workingCopy }) => {
    future.delete(commitId)
    const occupied = new Set(active.values())
    let cursor = 0
    function reserve() {
      while (occupied.has(cursor)) cursor++
      occupied.add(cursor)
      width = Math.max(width, laneX(cursor) + 20)
      return cursor++
    }
    const lane = active.get(commitId) ?? reserve()
    active.delete(commitId)
    const next = new Map(active)
    const below: Edge[] = []

    // Keep the leftmost line through a join. Secondary parents get their
    // own colors, even when another head has already opened that path.
    const visible = [...new Set(parents)].filter(id => future.has(id))
    visible.forEach((id, index) => {
      const existing = active.get(id)
      const to = index === 0 ? Math.min(lane, existing ?? lane) : existing ?? reserve()
      next.set(id, to)
      below.push({ from: lane, to, colorLane: index === 0 ? lane : to })
    })
    for (const [id, from] of active) {
      below.push({ from, to: next.get(id)!, colorLane: from })
    }

    const row = { lane, workingCopy, above, below }
    above = below
    active = next
    return row
  })
  return { width, rows }
}
