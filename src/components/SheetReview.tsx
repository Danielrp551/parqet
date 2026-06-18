import { useMemo } from 'react'
import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { SchemaGrid } from './SchemaGrid'
import { DataPreview } from './DataPreview'
import { ExportPanel } from './ExportPanel'
import { useAllValidations } from '../hooks/useValidation'
import type { SheetValidation } from '../domain/validate'
import { matchTemplate, type SchemaMatch } from '../domain/schema-draft'
import type { ColumnProfile } from '../domain/inference'

export function SheetReview() {
  const { t } = useI18n()
  const analysis = useApp((s) => s.analysis)
  const drafts = useApp((s) => s.drafts)
  const activeSheet = useApp((s) => s.activeSheet)
  const setActiveSheet = useApp((s) => s.setActiveSheet)
  const toggleSheetIncluded = useApp((s) => s.toggleSheetIncluded)
  const validations = useAllValidations()

  if (!analysis) return null
  const sheet = analysis.sheets[activeSheet] ?? analysis.sheets[0]
  const validation = validations[activeSheet]
  if (!sheet || !validation) return null

  return (
    <section className="rise space-y-6">
      <h2 className="font-display text-2xl text-stone-900 dark:text-stone-50">{t('reviewTitle')}</h2>

      {/* Pestañas de hoja: subrayado editorial, no píldoras con borde. */}
      {analysis.sheets.length > 1 && (
        <div className="flex flex-wrap gap-x-5 gap-y-2 border-b border-stone-200 dark:border-stone-800">
          {analysis.sheets.map((s, i) => {
            const included = drafts[i]?.included ?? true
            const active = i === activeSheet
            return (
              <div key={s.table.sheetName + i} className={`flex items-center gap-2 pb-2 ${included ? '' : 'opacity-45'}`}>
                <input
                  type="checkbox"
                  checked={included}
                  onChange={() => toggleSheetIncluded(i)}
                  className="h-3.5 w-3.5 accent-siena-600"
                  title={t('includeSheetTitle')}
                  aria-label={`${t('colInclude')} ${s.table.sheetName}`}
                />
                <button
                  type="button"
                  onClick={() => setActiveSheet(i)}
                  className={`relative flex items-center gap-1.5 text-sm transition-colors ${
                    active ? 'text-stone-900 dark:text-stone-50' : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                  }`}
                >
                  <StatusDot validation={validations[i]} />
                  <span className={active ? 'font-medium' : ''}>{s.table.sheetName}</span>
                  <span className="font-mono text-xs text-stone-400">{s.table.columnCount}</span>
                  {active && <span className="absolute -bottom-2 left-0 right-0 h-px bg-siena-600" />}
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* Cabecera de la hoja activa */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-display text-xl text-stone-900 dark:text-stone-100">{sheet.table.sheetName}</h3>
        {!sheet.table.unreadable && (
          <>
            <span className="font-mono text-xs text-stone-500">
              {sheet.table.columnCount} {t('columns')} · {sheet.table.rowCount}
              {sheet.table.truncated ? '+' : ''} {t('rows')}
            </span>
            <span className="text-xs text-stone-400">
              {sheet.table.headerRowIndex >= 0
                ? `${t('headerRow')} ${sheet.table.headerRowIndex + 1}`
                : t('headerSynthetic')}
            </span>
            <span className="ml-auto">
              <ReadySummary validation={validation} />
            </span>
          </>
        )}
      </div>

      {sheet.table.unreadable ? (
        <div className="border-l-2 border-brick bg-brick/8 px-4 py-3 text-sm text-brick dark:text-brick-soft">
          {t('sheetUnreadable')}
        </div>
      ) : (
        <>
          <SchemaBar profiles={sheet.profiles} />

          {sheet.table.warnings.length > 0 && (
            <ul className="space-y-1 border-l-2 border-ochre py-1 pl-4 text-xs text-ochre dark:text-ochre-soft">
              {sheet.table.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}

          <SchemaGrid sheetIndex={activeSheet} validation={validation} />

          {/* Vista previa de datos, separada por una regla y una etiqueta. */}
          <div>
            <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-stone-400">
              {t('dataPreviewTitle')}
            </p>
            <DataPreview table={sheet.table} cellMarks={validation.cellMarks} />
          </div>

          <p className="text-xs text-stone-400">
            {sheet.table.truncated ? t('truncatedNote') : t('sampleNote')}
          </p>
        </>
      )}

      <div className="border-t border-stone-200 pt-6 dark:border-stone-800">
        <ExportPanel />
      </div>
    </section>
  )
}

function ReadySummary({ validation }: { validation: SheetValidation }) {
  const { t } = useI18n()
  if (validation.blockingColumns > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brick/12 px-2.5 py-0.5 text-xs font-medium text-brick dark:bg-brick/15 dark:text-brick-soft">
        ✖ {validation.blockingColumns} {t('sheetBlocking')}
      </span>
    )
  }
  if (validation.totalCoercedToNull > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-ochre/12 px-2.5 py-0.5 text-xs font-medium text-ochre dark:bg-ochre/15 dark:text-ochre-soft">
        ⚠ {validation.totalCoercedToNull} {t('sheetCoerced')}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-pine/12 px-2.5 py-0.5 text-xs font-medium text-pine dark:bg-pine/15 dark:text-pine-soft">
      ✓ {t('sheetReady')}
    </span>
  )
}

function StatusDot({ validation }: { validation?: SheetValidation }) {
  const color = !validation
    ? 'bg-pine'
    : validation.blockingColumns > 0
      ? 'bg-brick'
      : validation.warnColumns > 0
        ? 'bg-ochre'
        : 'bg-pine'
  return <span className={`inline-block h-1.5 w-1.5 rounded-full ${color}`} />
}

/**
 * Fijar/quitar el esquema y, si hay uno fijado, cotejarlo con la hoja actual.
 * El botón "Fijar este esquema" captura la configuración de la hoja activa (ya
 * editada) para reaplicarla por nombre a los siguientes archivos.
 */
function SchemaBar({ profiles }: { profiles: ColumnProfile[] }) {
  const { t } = useI18n()
  const schemaTemplate = useApp((s) => s.schemaTemplate)
  const pinSchema = useApp((s) => s.pinSchema)
  const clearSchema = useApp((s) => s.clearSchema)
  const match = useMemo(
    () => (schemaTemplate ? matchTemplate(profiles, schemaTemplate) : null),
    [schemaTemplate, profiles],
  )

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={pinSchema}
          title={t('schemaPinHint')}
          className="press inline-flex items-center gap-1.5 rounded-md border border-stone-300 px-2.5 py-1 text-xs text-stone-600 transition-colors hover:border-siena-400 hover:text-siena-700 dark:border-stone-700 dark:text-stone-300 dark:hover:border-siena-500 dark:hover:text-siena-300"
        >
          ⊙ {t('schemaPin')}
        </button>
        {schemaTemplate && (
          <span className="inline-flex items-center gap-2 rounded-full bg-siena-600/12 px-3 py-1 text-xs font-medium text-siena-700 dark:bg-siena-500/15 dark:text-siena-300">
            {t('schemaPinned')} · {schemaTemplate.columns.length} {t('columns')}
            <button
              type="button"
              onClick={clearSchema}
              className="underline-offset-2 hover:underline"
              title={schemaTemplate.sourceFileName}
            >
              {t('schemaClear')}
            </button>
          </span>
        )}
      </div>
      {match && <SchemaMatchBanner match={match} />}
    </div>
  )
}

/** Resumen de coincidencias/desajustes entre la plantilla fijada y la hoja. */
function SchemaMatchBanner({ match }: { match: SchemaMatch }) {
  const { t } = useI18n()

  // La plantilla no comparte ninguna columna con este archivo: no es un "éxito".
  if (match.matched.length === 0) {
    return (
      <p className="border-l-2 border-ochre py-1 pl-3 text-xs text-ochre dark:text-ochre-soft">
        ⚠ {t('schemaNoMatch')}
      </p>
    )
  }

  const warnings: string[] = []
  if (match.missing.length) warnings.push(`${match.missing.length} ${t('schemaMissing')}: ${match.missing.join(', ')}`)
  if (match.extra.length) warnings.push(`${match.extra.length} ${t('schemaExtra')}: ${match.extra.join(', ')}`)
  if (!match.sameOrder) warnings.push(t('schemaOrderWarn'))
  if (match.lossy.length) warnings.push(`${match.lossy.join(', ')} — ${t('schemaLossy')}`)

  if (warnings.length === 0) {
    return (
      <p className="border-l-2 border-pine py-1 pl-3 text-xs text-pine dark:text-pine-soft">
        ✓ {t('schemaApplied')} · {match.matched.length} {t('schemaMatched')}
      </p>
    )
  }
  return (
    <div className="border-l-2 border-ochre py-1 pl-3 text-xs text-ochre dark:text-ochre-soft">
      <p className="font-medium">
        {t('schemaApplied')} · {match.matched.length} {t('schemaMatched')}
      </p>
      <ul className="mt-0.5 space-y-0.5">
        {warnings.map((w, i) => (
          <li key={i}>· {w}</li>
        ))}
      </ul>
    </div>
  )
}
