import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { cellText, type RawCell, type RawCellKind } from '../domain/raw-table'

const PREVIEW_ROWS = 12

const KIND_COLOR: Record<RawCellKind, string> = {
  number: 'text-sky-600 dark:text-sky-400',
  date: 'text-violet-600 dark:text-violet-400',
  boolean: 'text-emerald-600 dark:text-emerald-400',
  string: 'text-zinc-700 dark:text-zinc-300',
  error: 'text-red-600 dark:text-red-400',
  empty: 'text-zinc-300 dark:text-zinc-600',
}

export function SheetPreview() {
  const { t } = useI18n()
  const workbook = useApp((s) => s.workbook)
  const activeSheet = useApp((s) => s.activeSheet)
  const setActiveSheet = useApp((s) => s.setActiveSheet)

  if (!workbook) return null
  const sheet = workbook.sheets[activeSheet] ?? workbook.sheets[0]
  if (!sheet) return null

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      {/* Pestañas de hoja (CSV = una sola) */}
      {workbook.sheets.length > 1 && (
        <div className="flex flex-wrap gap-1 border-b border-zinc-200 p-2 dark:border-zinc-800">
          {workbook.sheets.map((s, i) => (
            <button
              key={s.sheetName + i}
              type="button"
              onClick={() => setActiveSheet(i)}
              className={[
                'rounded-md px-3 py-1.5 text-sm transition',
                i === activeSheet
                  ? 'bg-brand-600 text-white'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800',
              ].join(' ')}
            >
              {s.sheetName}
              <span className="ml-1.5 font-mono text-xs opacity-70">{s.columnCount}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 text-sm">
        <span className="font-medium text-zinc-900 dark:text-zinc-100">{sheet.sheetName}</span>
        <span className="font-mono text-xs text-zinc-500">
          {sheet.columnCount} {t('columns')} · {sheet.rowCount}
          {sheet.truncated ? '+' : ''} {t('rows')}
        </span>
        <span className="text-xs text-zinc-400">
          {sheet.headerRowIndex >= 0
            ? `${t('headerRow')} ${sheet.headerRowIndex + 1}`
            : t('headerSynthetic')}
        </span>
      </div>

      {sheet.warnings.length > 0 && (
        <ul className="mx-4 mt-2 list-disc rounded-md bg-amber-50 px-6 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {sheet.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      {sheet.rowCount === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-zinc-400">{t('emptySheet')}</p>
      ) : (
        <div className="mt-3 overflow-x-auto px-4 pb-2">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800">
                <th className="px-2 py-1.5 text-right font-mono text-xs text-zinc-300 dark:text-zinc-600">#</th>
                {sheet.header.map((h, i) => (
                  <th
                    key={i}
                    className="px-2 py-1.5 font-medium text-zinc-700 dark:text-zinc-200"
                    title={h}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
                <tr key={r} className="border-b border-zinc-100 dark:border-zinc-800/60">
                  <td className="px-2 py-1 text-right font-mono text-xs text-zinc-300 dark:text-zinc-600">
                    {r + 1}
                  </td>
                  {row.map((cell, c) => (
                    <td key={c} className={`px-2 py-1 font-mono text-xs ${KIND_COLOR[cell.kind]}`}>
                      {truncate(cellText(cell))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-4 py-2 text-xs text-zinc-400 dark:border-zinc-800">
        <span>
          {sheet.truncated ? t('truncatedNote') : t('sampleNote')}
        </span>
        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
          {t('nextPhaseNote')}
        </span>
      </div>
    </section>
  )
}

function truncate(text: string, max = 32): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

// Reexport para uso externo si hiciera falta.
export type { RawCell }
