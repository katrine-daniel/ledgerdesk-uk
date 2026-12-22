import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp } from 'lucide-react'

export interface Column<T> {
  key: string
  header: string
  width?: number
  align?: 'left' | 'right' | 'center'
  value: (row: T) => string | number | boolean | null
  render?: (row: T) => ReactNode
}

export interface ContextAction<T> {
  label: string
  onSelect: (row: T) => void
  disabled?: (row: T) => boolean
  danger?: boolean
}

/** Dense, sortable table with resizable columns, keyboard selection and a right-click menu. */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onOpen,
  actions = [],
  emptyText = 'No records',
  selectedKey,
  onSelect
}: {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  onOpen?: (row: T) => void
  actions?: ContextAction<T>[]
  emptyText?: string
  selectedKey?: string | null
  onSelect?: (row: T) => void
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const [widths, setWidths] = useState<Record<string, number>>(() => Object.fromEntries(columns.map((c) => [c.key, c.width ?? 140])))
  const [menu, setMenu] = useState<{ x: number; y: number; row: T } | null>(null)
  const [internalSel, setInternalSel] = useState<string | null>(null)
  const selected = selectedKey !== undefined ? selectedKey : internalSel
  const bodyRef = useRef<HTMLTableSectionElement>(null)

  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.key === sort.key)
    if (!col) return rows
    return [...rows].sort((a, b) => {
      const av = col.value(a)
      const bv = col.value(b)
      if (av === bv) return 0
      if (av === null) return 1
      if (bv === null) return -1
      return (av > bv ? 1 : -1) * sort.dir
    })
  }, [rows, columns, sort])

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', close)
    }
  }, [menu])

  const select = (row: T) => {
    setInternalSel(rowKey(row))
    onSelect?.(row)
  }

  const startResize = (key: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const start = widths[key]
    const move = (ev: MouseEvent) => setWidths((w) => ({ ...w, [key]: Math.max(50, start + ev.clientX - startX) }))
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!sorted.length) return
    const i = sorted.findIndex((r) => rowKey(r) === selected)
    if (e.key === 'ArrowDown') select(sorted[Math.min(sorted.length - 1, i + 1)])
    else if (e.key === 'ArrowUp') select(sorted[Math.max(0, i - 1)])
    else if (e.key === 'Enter' && i >= 0) onOpen?.(sorted[i])
    else return
    e.preventDefault()
  }

  return (
    <div className="h-full overflow-auto outline-none" tabIndex={0} onKeyDown={onKeyDown}>
      <table className="table-fixed border-collapse text-[12.5px]" style={{ width: Object.values(widths).reduce((a, b) => a + b, 0) }}>
        <thead className="sticky top-0 z-10 bg-slate-200">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                style={{ width: widths[c.key] }}
                className={`relative h-7 cursor-pointer border-r border-b border-slate-300 px-2 font-semibold text-slate-700 hover:bg-slate-300 text-${c.align ?? 'left'}`}
                onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}
              >
                <span className="inline-flex items-center gap-1 truncate">
                  {c.header}
                  {sort?.key === c.key && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                </span>
                <span className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-accent-500" onMouseDown={(e) => startResize(c.key, e)} onClick={(e) => e.stopPropagation()} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          {sorted.map((row, i) => {
            const k = rowKey(row)
            const isSel = k === selected
            return (
              <tr
                key={k}
                className={`h-[26px] cursor-default ${isSel ? 'bg-accent-100' : i % 2 ? 'bg-slate-50' : 'bg-white'} hover:bg-accent-50`}
                onClick={() => select(row)}
                onDoubleClick={() => onOpen?.(row)}
                onContextMenu={(e) => {
                  if (!actions.length) return
                  e.preventDefault()
                  select(row)
                  setMenu({ x: e.clientX, y: e.clientY, row })
                }}
              >
                {columns.map((c) => (
                  <td key={c.key} className={`truncate border-r border-b border-slate-200 px-2 text-${c.align ?? 'left'} ${c.align === 'right' ? 'num' : ''}`}>
                    {c.render ? c.render(row) : String(c.value(row) ?? '')}
                  </td>
                ))}
              </tr>
            )
          })}
          {!sorted.length && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center text-slate-500">
                {emptyText}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {menu &&
        createPortal(
          <div className="fixed z-[95] min-w-44 border border-slate-300 bg-white py-1 shadow-xl" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
            {actions.map((a) => {
              const disabled = a.disabled?.(menu.row)
              return (
                <button
                  key={a.label}
                  disabled={disabled}
                  className={`block w-full px-3 py-1 text-left text-[12.5px] hover:bg-accent-50 disabled:text-slate-400 disabled:hover:bg-white ${a.danger ? 'text-red-700' : ''}`}
                  onClick={() => {
                    setMenu(null)
                    a.onSelect(menu.row)
                  }}
                >
                  {a.label}
                </button>
              )
            })}
          </div>,
          document.body
        )}
    </div>
  )
}
