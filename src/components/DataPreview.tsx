import { cellText, type RawCellKind, type RawTable } from '../domain/raw-table'
import type { ColumnStatus } from '../domain/validate'

const PREVIEW_ROWS = 8

const KIND_COLOR: Record<RawCellKind, string> = {
  number: 'text-steel dark:text-steel-soft',
  date: 'text-pine dark:text-pine-soft',
  boolean: 'text-ochre dark:text-ochre-soft',
  string: 'text-stone-700 dark:text-stone-300',
  error: 'text-brick dark:text-brick-soft',
  empty: 'text-stone-300 dark:text-stone-600',
}

const MARK_BG: Record<ColumnStatus, string> = {
  ok: '',
  warn: 'bg-ochre/12 dark:bg-ochre/15',
  error: 'bg-brick/12 dark:bg-brick/18',
}

export function DataPreview({
  table,
  cellMarks,
}: {
  table: RawTable
  cellMarks?: Map<string, ColumnStatus>
}) {
  if (table.rowCount === 0) return null
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-stone-200 dark:border-stone-800">
            <th className="px-2 py-1 text-right font-mono text-stone-300 dark:text-stone-600">#</th>
            {table.header.map((h, i) => (
              <th key={i} className="px-2 py-1 font-medium text-stone-600 dark:text-stone-300" title={h}>
                <span className="block max-w-[10rem] truncate">{h}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
            <tr key={r} className="border-b border-stone-100 dark:border-stone-800/60">
              <td className="px-2 py-1 text-right font-mono text-stone-300 dark:text-stone-600">{r + 1}</td>
              {row.map((cell, c) => {
                const mark = cellMarks?.get(`${r}:${c}`)
                return (
                  <td key={c} className={`px-2 py-1 font-mono ${KIND_COLOR[cell.kind]} ${mark ? MARK_BG[mark] : ''}`}>
                    <span className="block max-w-[12rem] truncate">{truncate(cellText(cell))}</span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function truncate(text: string, max = 28): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}
