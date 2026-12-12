import assert from 'node:assert/strict'
import test from 'node:test'
import { layout } from '../src/lanes.ts'

function graph(...lines: string[]) {
  return layout(lines.map(line => {
    const [commitId, ...parents] = line.split(' ')
    return { commitId, parents, workingCopy: commitId === '@' }
  }))
}

test('linear history starts at @ and stops at the last visible commit', () => {
  const { width, rows } = graph('@ a', 'a b', 'b hidden')
  assert.equal(width, 82)
  assert.deepEqual(rows.map(row => row.lane), [0, 0, 0])
  assert.equal(rows[0].workingCopy, true)
  assert.deepEqual(rows[0].above, [])
  assert.deepEqual(rows[0].below, [{ from: 0, to: 0, colorLane: 0 }])
  assert.deepEqual(rows[2].below, [])
})

test('side branches keep their color through a merge and rejoin the first-parent lane', () => {
  const { rows } = graph('@ a b', 'b base', 'a base', 'base')
  assert.deepEqual(rows.map(row => row.lane), [0, 1, 0, 0])
  assert.deepEqual(rows[0].below, [
    { from: 0, to: 0, colorLane: 0 },
    { from: 0, to: 1, colorLane: 1 },
  ])
  assert.deepEqual(rows[3].above, [
    { from: 0, to: 0, colorLane: 0 },
    { from: 1, to: 0, colorLane: 1 },
  ])
  for (let i = 1; i < rows.length; i++) {
    assert.equal(rows[i].above, rows[i - 1].below)
  }
})

test('a second head and a merge share a single lane to their common parent', () => {
  const { rows } = graph('@ merge', 'topic side', 'merge main side', 'side', 'main')
  assert.deepEqual(rows.map(row => row.lane), [0, 1, 0, 1, 0])
  assert.deepEqual(rows[2].below, [
    { from: 0, to: 0, colorLane: 0 },
    { from: 0, to: 1, colorLane: 1 },
    { from: 1, to: 1, colorLane: 1 },
  ])
})

test('filtered revisions are independent and do not consume lanes for missing parents', () => {
  const { rows } = graph('@ missing', 'unrelated missing', 'base')
  for (const row of rows) {
    assert.equal(row.lane, 0)
    assert.deepEqual(row.above, [])
    assert.deepEqual(row.below, [])
  }
  assert.deepEqual(layout([]), { width: 82, rows: [] })
})

test('the graph widens for simultaneous branches and recycles free slots', () => {
  const { rows, width } = graph('@ a b c d', 'a d', 'new', 'b', 'c', 'd')
  assert.equal(width, 97)
  assert.deepEqual(rows.map(row => row.lane), [0, 0, 3, 1, 2, 0])
})
