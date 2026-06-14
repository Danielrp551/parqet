import { useMemo } from 'react'
import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { TypeSelect } from './TypeSelect'
import { STATE_CLASS } from '../lib/types-ui'
import type { RawCell } from '../domain/raw-table'
import type { ColumnState } from '../domain/inference'
import type { StringKey } from '../i18n/strings'

const STATE_KEY: Record<ColumnState, StringKey> = {
  confident: 'stateConfident',
  ambiguous: 'stateAmbiguous',
  mixed: 'stateMixed',
  undetected: 'stateUndetected',
  empty: 'stateEmpty',
}

export function SchemaGrid({ sheetIndex }: { sheetIndex: number }) {
  const { t } = useI18n()
  const analysis = useApp((s) => s.analysis)
  const draft = useApp((s) => s.drafts[sheetIndex])
  const setColumnType = useApp((s) => s.setColumnType)
  const setColumnNullable = useApp((s) => s.setColumnNullable)
  const toggleColumnIncluded = useApp((s) => s.toggleColumnIncluded)

  const sheet = analysis?.sheets[sheetIndex]
  const columnCells = useMemo<RawCell[][]>(() => {
    if (!sheet) return []
    return sheet.profiles.map((_, c) => sheet.table.rows.map((r) => r[c] ?? { kind: 'empty', value: null }))
  }, [sheet])

  if (!analysis || !draft || !sheet) return null

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs uppercase tracking-wide text-zinc-400 dark:border-zinc-800">
            <th className="px-2 py-2 text-center" title={t('colInclude')}>
              ✓
            </th>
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
            const denom = profile.nullCount + profile.nonNullCount
            const nullPct = denom > 0 ? Math.round((profile.nullCount / denom) * 100) : 0
            const dim = col.included ? '' : 'opacity-40'
            return (
              <tr key={c} className="border-b border-zinc-100 dark:border-zinc-800/60">
                <td className="px-2 py-1.5 text-center">
                  <input
                    type="checkbox"
                    checked={col.included}
                    onChange={() => toggleColumnIncluded(sheetIndex, c)}
                    className="h-4 w-4 accent-brand-600"
                    aria-label={`${t('colInclude')} ${col.name}`}
                  />
                </td>
                <td className={`px-2 py-1.5 font-mono text-xs text-zinc-800 dark:text-zinc-200 ${dim}`} title={col.name}>
                  <span className="block max-w-[12rem] truncate">{col.name}</span>
                </td>
                <td className={`px-2 py-1.5 ${dim}`}>
                  <TypeSelect
                    value={col.type}
                    profile={profile}
                    cells={columnCells[c]}
                    onChange={(type) => setColumnType(sheetIndex, c, type)}
                  />
                </td>
                <td className={`px-2 py-1.5 text-center ${dim}`}>
                  <input
                    type="checkbox"
                    checked={col.nullable}
                    onChange={(e) => setColumnNullable(sheetIndex, c, e.target.checked)}
                    className="h-4 w-4 accent-brand-600"
                    aria-label={`${t('colNullable')} ${col.name}`}
                  />
                </td>
                <td className={`px-2 py-1.5 font-mono text-xs text-zinc-500 ${dim}`}>
                  <span className="block max-w-[10rem] truncate">{profile.sample[0] ?? '—'}</span>
                </td>
                <td className={`px-2 py-1.5 text-right font-mono text-xs text-zinc-500 ${dim}`}>{nullPct}%</td>
                <td className={`px-2 py-1.5 ${dim}`}>
                  <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATE_CLASS[profile.state]}`}>
                    {t(STATE_KEY[profile.state])}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
