import type { TimelineEntry, TimelineRequest, TimelineResult } from '../src/timelineTypes.ts'
import { commit, jj, records, visible } from './jj.ts'

const operationTemplate = String.raw`json({
  "id" => id, "description" => description, "time" => time.end(),
  "user" => user, "workspace" => workspace_name, "parents" => parents.len()
}) ++ "\n"`

// Imported commits and the root may have no corresponding operation.
const evolutionTemplate = String.raw`json({
  "id" => commit.commit_id(), "description" => commit.description(),
  "time" => commit.committer().timestamp(), "user" => commit.committer().name(),
  "parents" => predecessors.len(), "operation" => if(operation, operation.id(), ""),
  "action" => if(operation, operation.description(), "")
}) ++ "\n"`

function operation(id: string) {
  if (typeof id !== 'string' || !/^[0-9a-f]{128}$/.test(id)) throw new Error('Expected a full operation ID.')
  return id
}

const log = ['op', 'log', '-G', '-n']

export async function timeline(path: string, request: TimelineRequest): Promise<TimelineResult> {
  if (request.type === 'list') {
    const { limit, revision } = request
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid history limit.')
    const count = String(limit + 1)
    const ops = records<TimelineEntry>(await jj([...log, revision ? '1' : count, '-T', operationTemplate, '--ignore-working-copy'], path))
    const head = ops[0].id
    const entries = revision === undefined ? ops : records<TimelineEntry>(await jj([
      'evolog', '-G', '-r', visible(revision), '-n', count, '-T', evolutionTemplate, '--at-op', head,
    ], path))
    if (!entries.length) throw new Error('That change has moved. Refresh the repository and try again.')
    return { entries: entries.slice(0, limit), head, hasMore: entries.length > limit }
  }

  if (request.type === 'inspect') {
    const { id, from, evolution, summary } = request
    const args = evolution
      ? from
        ? ['interdiff', '--from', commit(from), '--to', commit(id)]
        : ['evolog', '-G', '-r', commit(id), '-n', '1', '-T', '""']
      : from
        ? ['op', 'diff', '-G', '--from', operation(from), '--to', operation(id)]
        : ['op', 'show', operation(id), '-G', '-T', '""']
    return { text: (await jj([...args, summary ? '--summary' : '--git', '--ignore-working-copy'], path)).trimEnd() }
  }

  const { type, head, id } = request
  // jj --no-integrate-operation prints a 12-digit prefix.
  const target = type === 'recover' ? commit(id)
    : type === 'integrate' && typeof id === 'string' && /^[0-9a-f]{12,128}$/.test(id) ? id : operation(id)
  if (/^0+$/.test(id)) throw new Error('The root cannot be used for recovery.')
  // Snapshot pending edits before a destructive action. If this creates a new
  // operation the user's preview is out of date, so require another review.
  if (operation(head) !== await jj([...log, '1', '-T', 'id'], path)) {
    throw new Error('The repository has changed. Reload the log before continuing.')
  }
  switch (type) {
    case 'recover':
      await jj(['duplicate', target], path)
      break
    case 'restore':
    case 'revert':
      // Restoring past workspace creation would leave the user without @.
      await jj(['log', '-G', '-r', '@', '-T', 'commit_id', '--at-op', id + (type === 'revert' ? '-' : '')], path)
      await jj(['op', type, id, ...(request.tracking ? [] : ['--what', 'repo'])], path)
      break
    case 'abandon':
      if (id === head || request.confirmation !== id.slice(0, 12)) {
        throw new Error('Confirm an earlier operation by entering its short ID.')
      }
      await jj(['op', 'abandon', id], path)
      break
    case 'integrate':
      await jj(['op', 'integrate', id], path)
      break
    default:
      throw new Error('Unknown recovery action.')
  }
  return { text: '' }
}
