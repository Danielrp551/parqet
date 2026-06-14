import { cellText, type RawCellKind, type RawTable } from '../domain/raw-table'

const PREVIEW_ROWS = 8

const KIND_COLOR: Record<RawCellKind, string> = {
  number: 'text-sky-600 dark:text-sky-400',
  date: 'text-violet-600 dark:text-violet-400',
  boolean: 'text-emerald-600 dark:text-emerald-400',
  string: 'text-zinc-700 dark:text-zinc-300',
  error: 'text-red-600 dark:text-red-400',
  empty: 'text-zinc-300 dark:text-zinc-600',
}

export function DataPreview({ table }: { table: RawTable }) {
  if (table.rowCount === 0) return null
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-zinc-200 dark:border-zinc-800">
            <th className="px-2 py-1 text-right font-mono text-zinc-300 dark:text-zinc-600">#</th>
            {table.header.map((h, i) => (
              <th key={i} className="px-2 py-1 font-medium text-zinc-600 dark:text-zinc-300" title={h}>
                <span className="block max-w-[10rem] truncate">{h}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
            <tr key={r} className="border-b border-zinc-100 dark:border-zinc-800/60">
              <td className="px-2 py-1 text-right font-mono text-zinc-300 dark:text-zinc-600">{r + 1}</td>
              {row.map((cell, c) => (
                <td key={c} className={`px-2 py-1 font-mono ${KIND_COLOR[cell.kind]}`}>
                  <span className="block max-w-[12rem] truncate">{truncate(cellText(cell))}</span>
                </td>
              ))}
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
