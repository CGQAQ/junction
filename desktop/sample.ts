import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { devNull } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

// Build in a sibling directory so an interrupted first run never leaves a
// half-populated workspace. Subsequent launches preserve all local edits.
export async function createSample(parentDir: string, binary: string): Promise<string> {
  const path = join(parentDir, 'orbit-web')
  if (existsSync(join(path, '.jj'))) return path
  if (existsSync(path)) throw new Error(`A folder already exists at ${path}.`)

  await mkdir(parentDir, { recursive: true })
  const cwd = await mkdtemp(join(parentDir, '.orbit-'))
  try {
    await populate(cwd, binary)
    await rename(cwd, path)
    return path
  } catch (error) {
    await rm(cwd, { recursive: true, force: true })
    throw error
  }
}

async function populate(cwd: string, binary: string) {
  const now = Date.now()
  const maya = 'Maya Chen', noah = 'Noah Park', emma = 'Emma Davis', alex = 'Alex Morgan'
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP, TMP: process.env.TMP,
    HOME: cwd, XDG_CONFIG_HOME: join(cwd, '.jj', 'config'),
    JJ_CONFIG: '', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
  }
  function author(name: string, minutesAgo: number) {
    env.JJ_USER = name
    env.JJ_EMAIL = name.split(' ')[0].toLowerCase() + '@example.com'
    env.JJ_TIMESTAMP = new Date(now - minutesAgo * 60_000).toISOString()
  }
  const jj = (...args: string[]) => execute(binary, args, { cwd, env, windowsHide: true, timeout: 15_000 })
  async function write(file: string, content: string) {
    const path = join(cwd, file)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content.trim() + '\n')
  }
  async function change(minutes: number, name: string, title: string, file: string, content: string, ...parents: string[]) {
    author(name, minutes)
    await jj('new', '-m', title, ...parents)
    await write(file, content)
    await jj('status') // Snapshot before switching authors and timestamps.
  }

  author(alex, 8600)
  await jj('git', 'init', '--no-colocate')
  await write('README.md', '# Orbit\n\nA workspace for projects, notes and team activity.')
  await jj('describe', '-m', 'Initialize Orbit workspace')

  await change(7240, emma, 'Define the project model', 'src/projects.ts', `
export type Project = { id: number; name: string }

export const projects: Project[] = [
  { id: 1, name: 'Orbit' },
  { id: 2, name: 'Orbit Mobile' },
  { id: 3, name: 'Design System' },
]`)
  await change(6020, alex, 'Format activity timestamps', 'src/lib/time.ts', `
export const formatTime = (date: Date) =>
  new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(date)`)
  await change(4520, noah, 'Style the workspace sidebar', 'src/styles/sidebar.css', sidebar)
  await change(3150, maya, 'Add project search field', 'src/components/SearchBar.tsx', searchBar)
  await change(2420, emma, 'Polish search input styles', 'src/styles/search.css', styles)
  await change(1540, alex, 'Create the command menu', 'src/components/CommandMenu.tsx', `
export function CommandMenu({ items }: { items: string[] }) {
  return <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
}`)

  // Two independent changes off the command menu, then a merge.
  await change(790, noah, 'Add shortcut to open the command menu', 'src/lib/shortcuts.ts', shortcuts)
  await change(460, noah, 'Add keyboard navigation to command menu', 'src/lib/shortcuts.ts', `${shortcuts}
export function nextItem(key: string, index: number, count: number) {
  if (key === 'ArrowDown') return Math.min(index + 1, count - 1)
  if (key === 'ArrowUp') return Math.max(index - 1, 0)
  return index
}`)
  await change(320, emma, 'Cache recently opened projects', 'src/lib/recent.ts', `
export function rememberProject(id: number) {
  const recent: number[] = JSON.parse(localStorage.recent || '[]')
  const ids = [id, ...recent.filter(item => item !== id)].slice(0, 8)
  localStorage.recent = JSON.stringify(ids)
}`, '@--')
  await change(185, alex, 'Merge command menu shortcuts', 'docs/shortcuts.md',
    '# Command menu\n\nPress Ctrl+K or ⌘K, then use ↑ and ↓ to select a command.', '@', 'heads(all()) ~ @')
  await jj('bookmark', 'create', 'main')

  await change(84, maya, 'Build a search index for projects', 'src/lib/search.ts', search)
  await change(46, emma, 'Prevent sidebar labels from wrapping', 'src/styles/sidebar.css', `${sidebar}
.sidebar-label {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}`, 'main- ~ first_parent(main)')
  await jj('bookmark', 'create', 'fix/sidebar')
  await change(22, maya, 'Rank exact matches before partial results', 'src/lib/search.ts', ranked, 'heads(all()) ~ @')
  await jj('bookmark', 'create', 'feat/search')

  author(maya, 12)
  await jj('new')
  await write('src/components/SearchBar.tsx', searchBar
    .replace('const MAX_RESULTS = 5', 'const MAX_RESULTS = 8\nconst MIN_QUERY_LENGTH = 2')
    .replace('const results = searchProjects(query)', `const term = query.trim()
  const results = term.length >= MIN_QUERY_LENGTH
    ? searchProjects(term)
    : []`)
    .replace('placeholder="Search"', 'placeholder="Search projects…"\n        aria-label="Search projects"'))
  await write('src/hooks/useRecentSearches.ts', `
import { useState } from 'react'

export function useRecentSearches() {
  const [recent, setRecent] = useState<string[]>([])
  function remember(term: string) {
    setRecent(items => [term, ...items.filter(s => s !== term)].slice(0, 5))
  }
  return { recent, remember }
}`)
  await write('src/lib/search.ts', ranked.replace('query.toLowerCase()', 'query.trim().toLowerCase()\n  if (!term) return []'))
  await write('src/styles/search.css', `${styles}
.search:focus-within {
  outline: 2px solid #087c70;
  outline-offset: 2px;
}`)
  await write('tests/search.test.ts', `
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { searchProjects } from '../src/lib/search'

test('ignores extra whitespace', () => {
  assert.equal(searchProjects('  orbit ')[0].name, 'Orbit')
  assert.deepEqual(searchProjects('  '), [])
})`)
  await jj('status')
}

const sidebar = `
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
`
const styles = `
.search {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid #d9ded8;
  border-radius: 6px;
}
`
const shortcuts = `
export function opensMenu(event: KeyboardEvent) {
  return (event.metaKey || event.ctrlKey) && event.key === 'k'
}
`
const searchBar = `
import { useState } from 'react'
import { searchProjects } from '../lib/search'

const MAX_RESULTS = 5

export function SearchBar() {
  const [query, setQuery] = useState('')
  const results = searchProjects(query)

  const visible = results.slice(0, MAX_RESULTS)
  const hasResults = visible.length > 0

  return (
    <div className="search">
      <input
        value={query}
        placeholder="Search"
        onChange={event => setQuery(event.target.value)}
      />
      <ul hidden={!hasResults}>
        {visible.map(project => (
          <li key={project.id}>{project.name}</li>
        ))}
      </ul>
    </div>
  )
}`
const search = `
import { projects } from '../projects'

const index = projects.map(project => ({
  ...project,
  key: project.name.toLowerCase(),
}))

export function searchProjects(query: string) {
  const term = query.toLowerCase()
  return index.filter(project => project.key.includes(term))
}`
const ranked = search.replace('index.filter(project => project.key.includes(term))', `index
    .filter(project => project.key.includes(term))
    .sort((a, b) => Number(b.key === term) - Number(a.key === term))`)
