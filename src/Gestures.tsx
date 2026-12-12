import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type HTMLAttributes } from 'react'
import { Bookmark, File, GitCommitHorizontal, GripVertical, TextSelect } from 'lucide-react'
import type { Revision } from './types'
import { planDrop, zoneAt, type Cargo, type DropOperation, type Plan, type Zone } from './drop'
import { basename, subject } from './ui'

type Pickup = (source?: Cargo) => HTMLAttributes<HTMLElement>
const Context = createContext<Pickup>(() => ({}))
export const usePickup = () => useContext(Context)

type Point = { x: number; y: number }
type Preview = { source: Cargo; plan: Plan; keyboard: boolean }
const guidance: Plan = { label: 'Choose a change' }
function caption(source: Cargo) {
  if (source.kind === 'bookmark') return source.name
  if (source.kind === 'change') return subject(source.rev)
  return source.paths.length > 1 ? source.paths.length + ' files' : basename(source.paths[0])
}

// Use a single in-window pointer session. No patch, path or commit data is
// exported to the OS clipboard or accepted from another app's drag session.
export function Gestures({ children, revisions, disabled, drop }: {
  children: ReactNode
  revisions?: Revision[]
  disabled: boolean
  drop: (op: DropOperation) => void
}) {
  const [preview, setPreview] = useState<Preview>()
  const floating = useRef<HTMLDivElement>(null)
  const cancel = useRef<() => void>(undefined)
  useEffect(() => () => cancel.current?.(), [disabled, revisions])

  function begin(source: Cargo, origin: HTMLElement, pointer?: { id: number } & Point) {
    if (disabled || !revisions || cancel.current) return
    const keyboard = !pointer
    const commits = new Map(revisions.map(r => [r.commitId, r]))
    let active = false
    let point = pointer ? { x: pointer.x, y: pointer.y } : { x: 0, y: 0 }
    let target: HTMLElement | undefined
    let plan = guidance
    let zone: Zone = 'center'
    let mode: 'normal' | 'stack' | 'merge' = 'normal'
    let raf = 0
    function place() {
      const el = floating.current
      if (!el) return
      let x = point.x + 16, y = point.y + 15
      if (x + el.offsetWidth > innerWidth - 10) x = point.x - el.offsetWidth - 12
      if (y + el.offsetHeight > innerHeight - 10) y = point.y - el.offsetHeight - 12
      el.style.visibility = 'visible'
      el.style.transform = 'translate(' + Math.max(8, x) + 'px,' + Math.max(8, y) + 'px)'
    }
    function highlight(item?: HTMLElement, position: Zone = 'center', force = false) {
      if (!force && target === item && zone === position) return
      if (target) {
        delete target.dataset.hover
      }
      target = item
      zone = position
      const key = item?.dataset.drop
      const to = key === 'split' ? key : commits.get(key || '')
      plan = to ? planDrop(source, to, position, item?.dataset.onto === 'true', mode) : guidance
      if (item) {
        item.dataset.hover = plan.operation ? position : 'blocked'
      }
      setPreview({ source, plan, keyboard })
    }
    function modifiers(e: PointerEvent | KeyboardEvent) {
      if (source.kind !== 'change') return
      const next = e.shiftKey ? 'merge' : e.altKey ? 'stack' : 'normal'
      if (next === mode) return
      mode = next
      highlight(target, zone, true)
    }
    function hit() {
      const item = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-drop]') || undefined
      if (!item) return highlight()
      const box = item.getBoundingClientRect()
      const edge = source.kind === 'change' && item.classList.contains('log-row')
      highlight(item, edge ? zoneAt((point.y - box.top) / box.height) : 'center')
    }
    function frame() {
      place()
      if (!keyboard) {
        const el = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-pan]')
        if (el) {
          const { top, bottom } = el.getBoundingClientRect()
          const above = point.y - top - (el.querySelector('.column-head') ? 36 : 0)
          const below = bottom - point.y
          const delta = above < 29 ? -Math.min(12, (29 - above) / 2) : below < 29 ? (29 - below) / 2 : 0
          if (delta) {
            el.scrollTop += delta
            hit()
          }
        }
      }
      raf = requestAnimationFrame(frame)
    }
    function lift() {
      active = true
      origin.dataset.lifted = 'true'
      document.body.dataset.drag = source.kind === 'files' && source.hunk ? 'hunk' : source.kind
      setPreview({ source, plan, keyboard })
      raf = requestAnimationFrame(frame)
    }
    function move(e: PointerEvent) {
      if (!pointer || pointer.id !== e.pointerId) return
      if (!active) {
        if (Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < 5) return
        origin.setPointerCapture(pointer.id)
        lift()
      }
      point = { x: e.clientX, y: e.clientY }
      modifiers(e)
      hit()
    }
    function finish() {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', finish, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keyup', modifiers, true)
      window.removeEventListener('blur', finish)
      if (pointer && origin.hasPointerCapture(pointer.id)) origin.releasePointerCapture(pointer.id)
      delete origin.dataset.lifted
      delete document.body.dataset.drag
      highlight()
      setPreview(undefined)
      cancel.current = undefined
      if (active && pointer) {
        // Pointer capture sends Chromium's synthetic click back to the source.
        function swallow(e: MouseEvent) { e.preventDefault(); e.stopImmediatePropagation() }
        window.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', swallow, true), 0)
      }
    }
    function release() {
      const operation = plan.operation
      finish()
      if (operation) drop(operation)
    }
    function up(e: PointerEvent) {
      if (keyboard) return finish()
      if (pointer?.id !== e.pointerId) return
      if (!active) return finish()
      point = { x: e.clientX, y: e.clientY }
      modifiers(e)
      hit()
      release()
    }
    const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.log-row[data-drop]'))
    function indicate(el: HTMLElement | undefined, nextZone: Zone = 'center') {
      if (!el) return
      el.scrollIntoView({ block: 'nearest' })
      const box = el.getBoundingClientRect()
      point = { x: box.right - 4, y: box.top + box.height / 2 }
      highlight(el, nextZone)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Shift' || e.key === 'Alt') { modifiers(e); return }
      if (!active) return finish()
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') return finish()
      if (!keyboard) return
      if (e.key === 'Enter') return release()
      if (e.key === 's' && source.kind === 'files') {
        return indicate(document.querySelector<HTMLElement>('[data-drop="split"]') || undefined)
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (source.kind !== 'change') return
        const zones: Zone[] = ['above', 'center', 'below']
        indicate(target, zones[(zones.indexOf(zone) + (e.key === 'ArrowLeft' ? 2 : 1)) % 3])
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const list = cards()
        const i = target ? list.indexOf(target) : -1
        indicate(list[(i + (e.key === 'ArrowUp' ? list.length - 1 : 1)) % list.length])
      }
    }
    cancel.current = finish
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', finish, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', modifiers, true)
    window.addEventListener('blur', finish)
    if (keyboard) {
      lift()
      indicate(cards().find(card => card.dataset.drop !== source.rev.commitId))
    }
  }

  const pickup = useMemo<Pickup>(() => source => {
    if (!source || disabled || (source.kind !== 'bookmark' && source.rev.immutable)) return {}
    function splitHunk() {
      if (source?.kind !== 'files' || !source.hunk) return
      const { operation } = planDrop(source, 'split', 'center')
      if (operation) drop(operation)
    }
    return {
      ...(source.kind === 'files' && source.hunk ? {onClick: splitHunk} : {}),
      'data-pick': source.kind,
      'aria-keyshortcuts': 'Space',
      onPointerDown(e) {
        if (e.button !== 0 || !e.isPrimary) return
        e.stopPropagation()
        begin(source, e.currentTarget, { id: e.pointerId, x: e.clientX, y: e.clientY })
      },
      onKeyDown(e) {
        if (e.key === 'Enter' && !e.repeat && source.kind === 'files' && source.hunk) {
          e.preventDefault()
          splitHunk()
          return
        }
        if (e.key !== ' ' || e.repeat) return
        e.preventDefault()
        e.stopPropagation()
        begin(source, e.currentTarget)
      },
    } as HTMLAttributes<HTMLElement>
  }, [revisions, disabled, drop])
  const Icon = preview?.source.kind === 'bookmark' ? Bookmark : preview?.source.kind === 'change' ? GitCommitHorizontal
    : preview?.source.hunk ? TextSelect : File
  return <Context.Provider value={pickup}>
    {children}
    {preview && <div ref={floating} className="drag-preview" role="status">
      <div><GripVertical size={14}/><Icon/><b className="ellipsis">{caption(preview.source)}</b></div>
      <span className={preview.plan.operation ? 'permitted' : ''}>{preview.plan.label}</span>
      {preview.source.kind === 'change' && <small>Shift · Merge　 Alt · Rebase stack</small>}
      {preview.keyboard && <small>↑ ↓ Target · Enter Drop · Esc Cancel</small>}
    </div>}
  </Context.Provider>
}
