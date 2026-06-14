import { useMemo } from 'react'
import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { TypeSelect } from './TypeSelect'
import type { RawCell } from '../domain/raw-table'
import type { SheetValidation, ColumnStatus } from '../domain/validate'
import type { OnErrorPolicy } from '../domain/schema-draft'

const STATUS_BADGE: Record<ColumnStatus, string> = {
  ok: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  warn: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  error: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
}

const POLICIES: OnErrorPolicy[] = ['coerceNull', 'keepString', 'abort']

export function SchemaGrid({ sheetIndex, validation }: { sheetIndex: number; validation: SheetValidation }) {
  const { t } = useI18n()
  const analysis = useApp((s) => s.analysis)
  const draft = useApp((s) => s.drafts[sheetIndex])
  const setColumnType = useApp((s) => s.setColumnType)
  const setColumnNullable = useApp((s) => s.setColumnNullable)
  const setColumnOnError = useApp((s) => s.setColumnOnError)
  const toggleColumnIncluded = useApp((s) => s.toggleColumnIncluded)

  const sheet = analysis?.sheets[sheetIndex]
  const columnCells = useMemo<RawCell[][]>(() => {
    if (!sheet) return []
    return sheet.profiles.map((_, c) => sheet.table.rows.map((r) => r[c] ?? { kind: 'empty', value: null }))
  }, [sheet])

  if (!analysis || !draft || !sheet) return null

  const policyLabel: Record<OnErrorPolicy, string> = {
    coerceNull: t('remNull'),
    keepString: t('remString'),
    abort: t('remAbort'),
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs uppercase tracking-wide text-zinc-400 dark:border-zinc-800">
            <th className="px-2 py-2 text-center" title={t('colInclude')}>✓</th>
            <th className="px-2 py-2">{t('colName')}</th>
            <th className="px-2 py-2">{t('colType')}</th>
            <th className="px-2 py-2 text-center">{t('colNullable')}</th>
            <th className="px-2 py-2">{t('colSample')}</th>
            <th className="px-2 py-2 text-right">{t('colNullPct')}</th>
            <th className="px-2 py-2">{t('colState')}</th>
          </tr>
        </thead>
        <tbody>
          {draft.columns.map((col, c) => {
            const profile = sheet.profiles[c]
            const val = validation.columns[c]
            const denom = profile.nullCount + profile.nonNullCount
            const nullPct = denom > 0 ? Math.round((profile.nullCount / denom) * 100) : 0
            const dim = col.included ? '' : 'opacity-40'
            const hasErrors = col.included && val && val.errorCount > 0
            return (
              <tr key={c} className="border-b border-zinc-100 align-top dark:border-zinc-800/60">
                <td className="px-2 py-2 text-center">
                  <input
                    type="checkbox"
                    checked={col.included}
                    onChange={() => toggleColumnIncluded(sheetIndex, c)}
                    className="h-4 w-4 accent-brand-600"
                    aria-label={`${t('colInclude')} ${col.name}`}
                  />
                </td>
                <td className={`px-2 py-2 font-mono text-xs text-zinc-800 dark:text-zinc-200 ${dim}`} title={col.name}>
                  <span className="block max-w-[12rem] truncate">{col.name}</span>
                </td>
                <td className={`px-2 py-2 ${dim}`}>
                  <TypeSelect
                    value={col.type}
                    profile={profile}
                    cells={columnCells[c]}
                    onChange={(type) => setColumnType(sheetIndex, c, type)}
                  />
                </td>
                <td className={`px-2 py-2 text-center ${dim}`}>
                  <input
                    type="checkbox"
                    checked={col.nullable}
                    onChange={(e) => setColumnNullable(sheetIndex, c, e.target.checked)}
                    className="h-4 w-4 accent-brand-600"
                    aria-label={`${t('colNullable')} ${col.name}`}
                  />
                </td>
                <td className={`px-2 py-2 font-mono text-xs text-zinc-500 ${dim}`}>
                  <span className="block max-w-[10rem] truncate">{profile.sample[0] ?? '—'}</span>
                </td>
                <td className={`px-2 py-2 text-right font-mono text-xs text-zinc-500 ${dim}`}>{nullPct}%</td>
                <td className={`px-2 py-2 ${dim}`}>
                  <div className="flex flex-col gap-1.5">
                    <span className={`inline-flex w-fit items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[val?.status ?? 'ok']}`}>
                      {val?.status === 'ok' && '✓'}
                      {val?.status === 'warn' && `⚠ ${val.errorCount}`}
                      {val?.status === 'error' && `✖ ${val.errorCount}`}
                    </span>
                    {hasErrors && (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-zinc-400">{t('onErrorLabel')}:</span>
                        <div className="flex overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-700">
                          {POLICIES.map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setColumnOnError(sheetIndex, c, p)}
                              className={`px-1.5 py-0.5 text-[10px] transition ${
                                col.onError === p
                                  ? 'bg-brand-600 text-white'
                                  : 'bg-white text-zinc-600 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                              }`}
                            >
                              {policyLabel[p]}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
