import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { SchemaGrid } from './SchemaGrid'
import { DataPreview } from './DataPreview'
import type { AnalyzedSheet } from '../domain/analysis'

export function SheetReview() {
  const { t } = useI18n()
  const analysis = useApp((s) => s.analysis)
  const drafts = useApp((s) => s.drafts)
  const activeSheet = useApp((s) => s.activeSheet)
  const setActiveSheet = useApp((s) => s.setActiveSheet)
  const toggleSheetIncluded = useApp((s) => s.toggleSheetIncluded)

  if (!analysis) return null
  const sheet = analysis.sheets[activeSheet] ?? analysis.sheets[0]
  if (!sheet) return null

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('reviewTitle')}</h2>

      {/* Pestañas por hoja con casilla de inclusión */}
      {analysis.sheets.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {analysis.sheets.map((s, i) => {
            const included = drafts[i]?.included ?? true
            const active = i === activeSheet
            return (
              <div
                key={s.table.sheetName + i}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm transition ${
                  active
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-600/10'
                    : 'border-zinc-200 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800'
                }`}
              >
                <input
                  type="checkbox"
                  checked={included}
                  onChange={() => toggleSheetIncluded(i)}
                  className="h-3.5 w-3.5 accent-brand-600"
                  title={t('includeSheetTitle')}
                  aria-label={`${t('colInclude')} ${s.table.sheetName}`}
                />
                <button type="button" onClick={() => setActiveSheet(i)} className="flex items-center gap-1.5">
                  <StatusDot sheet={s} />
                  <span className={active ? 'font-medium' : ''}>{s.table.sheetName}</span>
                  <span className="font-mono text-xs text-zinc-400">{s.table.columnCount}</span>
                </button>
              </div>
            )
          })}
        </div>
      )}

      <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-medium text-zinc-900 dark:text-zinc-100">{sheet.table.sheetName}</span>
          <span className="font-mono text-xs text-zinc-500">
            {sheet.table.columnCount} {t('columns')} · {sheet.table.rowCount}
            {sheet.table.truncated ? '+' : ''} {t('rows')}
          </span>
          <span className="text-xs text-zinc-400">
            {sheet.table.headerRowIndex >= 0
              ? `${t('headerRow')} ${sheet.table.headerRowIndex + 1}`
              : t('headerSynthetic')}
          </span>
        </div>

        {sheet.table.warnings.length > 0 && (
          <ul className="mb-3 list-disc rounded-md bg-amber-50 px-6 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            {sheet.table.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}

        <SchemaGrid sheetIndex={activeSheet} />

        <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">{t('dataPreviewTitle')}</p>
          <DataPreview table={sheet.table} />
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span>{sheet.table.truncated ? t('truncatedNote') : t('sampleNote')}</span>
        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
          {t('exportComingSoon')}
        </span>
      </div>
    </section>
  )
}

function StatusDot({ sheet }: { sheet: AnalyzedSheet }) {
  const hasUndetected = sheet.profiles.some((p) => p.state === 'undetected')
  const hasWarn = sheet.profiles.some((p) => p.state === 'mixed' || p.state === 'ambiguous')
  const color = hasUndetected
    ? 'bg-red-500'
    : hasWarn
      ? 'bg-amber-500'
      : 'bg-emerald-500'
  return <span className={`inline-block h-2 w-2 rounded-full ${color}`} />
}
