import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, X } from 'lucide-react'
import type { Desktop, Revision } from './types'

declare global {
  interface Window { junction: Desktop }
}

export const api = window.junction
export const mac = api.platform === 'darwin'
export const mod = mac ? '⌘' : 'Ctrl+'
export const basename = (path: string) => path.split(/[\\/]/).pop() || path
export const errorText = (e: unknown) => String(e).replace(/^Error: (Error invoking remote method '[^']+': Error: )?/, '')
export const shortId = (rev: Revision) => rev.changeId.slice(0, 8)
export const authorName = (rev: Revision) => rev.author || rev.email || (rev.parents.length ? 'Unknown' : 'Root')
export const subject = (rev: Revision) => rev.description.split('\n')[0] || (rev.workingCopy ? 'Working copy' : !rev.parents.length ? 'Root' : '(no description)')

export function relativeTime(timestamp: string) {
  const minutes = Math.floor((Date.now() - Date.parse(timestamp)) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + 'm ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago'
  if (minutes < 43200) return Math.floor(minutes / 1440) + 'd ago'
  return new Date(timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' })
}

export function Avatar({ rev }: { rev: Revision }) {
  const name = authorName(rev)
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase()
  const color = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6
  return <span className={'avatar tone' + color} aria-hidden>{initials}</span>
}

type TriggerProps = ButtonHTMLAttributes<HTMLButtonElement> & { title: string }
export function IconButton({ title, className = '', ...rest }: TriggerProps) {
  return <button type="button" title={title} aria-label={title} className={'icon-btn ' + className} {...rest}/>
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return <IconButton title={copied ? 'Copied' : label} onClick={async () => {
    await api.copy(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1300)
  }}>{copied ? <Check size={14}/> : <Copy size={14}/>}</IconButton>
}

export function Dropdown({ label, children, direction = 'right', wide = false, ...props }: TriggerProps & {
  label: ReactNode
  direction?: 'left' | 'right'
  wide?: boolean
}) {
  const [visible, show] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!visible) return
    const target = trigger.current!.getBoundingClientRect()
    const items = menu.current!
    const left = direction === 'left' ? target.left : target.right - items.offsetWidth
    const top = target.bottom + 6 + items.offsetHeight < innerHeight
      ? target.bottom + 6 : target.top - items.offsetHeight - 5
    items.style.left = Math.max(8, Math.min(innerWidth - items.offsetWidth - 8, left)) + 'px'
    items.style.top = Math.max(8, top) + 'px'
    items.querySelector('button:not(:disabled)')?.scrollIntoView({ block: 'nearest' })
    items.focus({ preventScroll: true })
    function close() { show(false) }
    function outside(e: Event) {
      if (!items.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', close)
    document.addEventListener('scroll', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('scroll', outside, true)
    }
  }, [visible, direction])
  return <>
    <button type="button" ref={trigger} aria-label={props.title} aria-expanded={visible} aria-haspopup="true"
      {...props} onClick={() => show(!visible)}>{label}</button>
    {visible && createPortal(
      <div ref={menu} className={'menu' + (wide ? ' wide' : '')} tabIndex={-1}
        onKeyDown={event => {
          if (event.key === 'Escape') { show(false); trigger.current?.focus() }
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            const items = Array.from(menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
            const current = items.indexOf(document.activeElement as HTMLButtonElement)
            const next = event.key === 'ArrowUp' ? (current <= 0 ? items.length - 1 : current - 1) : (current + 1) % items.length
            items[next]?.focus()
          }
        }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) show(false) }}
        onClick={e => { if ((e.target as Element).closest('button')) show(false) }}>
        {children}
      </div>, document.body)}
  </>
}

export function Modal({ title, subtitle, children, close }: {
  title: string; subtitle?: ReactNode; children: ReactNode; close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('textarea, input:not([type=checkbox])')?.focus()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); close() }} aria-label={title}
    onClick={event => { if (event.target === ref.current) close() }}>
    <section>
      <header><h2>{title}</h2><IconButton title="Close" onClick={close}><X/></IconButton></header>
      {subtitle && <p>{subtitle}</p>}
      {children}
    </section>
  </dialog>
}

export function useAsync<T>(load: () => Promise<T>, key: string): { result?: T; error?: string } {
  const [data, set] = useState<{key: string; result?: T; error?: string}>()
  useEffect(() => {
    let current = true
    load().then(result => { if (current) set({ key, result }) })
      .catch(error => { if (current) set({ key, error: errorText(error) }) })
    return () => { current = false }
  }, [key])
  return data?.key === key ? data : {}
}
