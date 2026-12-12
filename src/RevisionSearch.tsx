import { useEffect, useMemo, useState, type RefObject } from 'react'
import { CodeXml, Search, X } from 'lucide-react'
import type { Repository } from './types'
import { api, errorText, IconButton, mod } from './ui'

export function useRevset(repo: Repository | undefined, text: string, refreshKey: number) {
  const [page, setPage] = useState({ text, limit: 150 })
  const limit = text === page.text ? page.limit : 150
  const [result, setResult] = useState<{ path: string; text: string; repo?: Repository; error?: string }>()
  useEffect(() => {
    if (!repo || !text) return
    let current = true
    const path = repo.path
    const timer = setTimeout(() => {
      api.query(text, limit).then(data => {
        if (current) setResult({ text, path, repo: data })
      }).catch(error => {
        if (current) setResult({ text, path, error: errorText(error) })
      })
    }, 180)
    return () => { current = false; clearTimeout(timer) }
  }, [repo, text, limit, refreshKey])
  return {
    ...(text && result?.path === repo?.path && result?.text === text ? result : {}),
    more: () => setPage({ text, limit: limit + 150 }),
  }
}

const expressions = [
  'mutable()', 'conflicts()', 'bookmarks()', 'tags()', 'mine()', '::@', '@-', 'all()', 'visible_heads()', 'merges()',
  'subject("")', 'description(substring:"")', 'author(substring:"")', 'files(root:"")', 'files(root-glob:"")', 'diff_lines("")', 'author_date(after:"1 week ago")', 'empty()', 'root()',
  'remote_bookmarks()', 'tracked_remote_bookmarks()', 'untracked_remote_bookmarks()', 'working_copies()', 'signed()',
  'divergent()', 'immutable()', 'latest(all(), 10)', 'ancestors(@)', 'descendants(@)', 'parents(@)', 'children(@)',
  'roots(mutable())', 'heads(mutable())', 'forks()', 'trunk()', 'trunk()..@', 'present(@)', 'none()', 'connected(@)',
]

export function RevisionSearch({ repo, field, text, mode, change }: {
  repo?: Repository; field: RefObject<HTMLInputElement | null>; text: string; mode: boolean
  change: (text: string, mode: boolean) => void
}) {
  const [focus, setFocus] = useState(false)
  const [index, setIndex] = useState(-1)
  const prefix = text.match(/[a-z0-9_./-]+$/i)?.[0] || ''
  const choices = useMemo(() => {
    if (!mode || !focus || (text && !prefix && !/[|( &~:]$/.test(text))) return []
    return [...expressions, ...(repo?.bookmarks || []).map(b => JSON.stringify(b.name))]
      .filter(value => value.includes(prefix)).slice(0, 8)
  }, [mode, focus, text, prefix, repo])
  function complete(value: string) {
    const next = text.slice(0, text.length - prefix.length) + value
    change(next, true)
    setIndex(-1)
    field.current?.focus()
    requestAnimationFrame(() => {
      const at = next.endsWith('"")') ? next.length - 2 : next.length
      field.current?.setSelectionRange(at, at)
    })
  }
  return <div className={'search' + (mode ? ' revset' : '')}>
    <IconButton title={mode ? 'Search text' : 'Search with revsets'} aria-pressed={mode}
      onClick={() => { change('', !mode); field.current?.focus() }}>{mode ? <CodeXml/> : <Search size={16}/>}</IconButton>
    <input type="search" ref={field} disabled={!repo} value={text} aria-label={mode ? 'Revset' : 'Search history'}
      placeholder={mode ? 'Revset  ·  mutable() & mine()' : 'Search changes…'} spellCheck={false}
      onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); setIndex(-1) }}
      onChange={e => { setFocus(true); setIndex(-1); change(e.target.value, mode) }}
      onKeyDown={e => {
        if (e.key === 'Enter' && index < 0) { setFocus(false); e.currentTarget.blur(); return }
        if (!choices.length) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          setIndex((index + (e.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length)
        } else if (e.key === 'Tab' || e.key === 'Enter') {
          e.preventDefault()
          complete(choices[index] || choices[0])
        }
      }}/>
    {text || mode ? <IconButton title="Clear search" onClick={() => change('', false)}><X/></IconButton> : <kbd>{mod}K</kbd>}
    {choices.length > 0 && <div className="suggestions">
      <div className="caption">Revsets <kbd>Tab to complete</kbd></div>
      {choices.map((value, i) => <button type="button" key={value} aria-pressed={i === index} tabIndex={-1}
        onMouseDown={e => { e.preventDefault(); complete(value) }}>{value}</button>)}
    </div>}
  </div>
}
