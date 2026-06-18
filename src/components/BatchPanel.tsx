import { useEffect, useState } from 'react'
import * as Comlink from 'comlink'
import { zip } from 'fflate'
import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { getConversionWorker } from '../services/workerClient'
import { saveZip } from '../services/download'
import { formatBytes } from '../lib/format'
import { buildSheetPlans, baseFileName, type ExportPlan, type SheetExportResult } from '../domain/export'
import { applyTemplate, draftsFromAnalysis, matchTemplate, type SchemaTemplate } from '../domain/schema-draft'
import type { AnalyzedWorkbook } from '../domain/analysis'
import type { CompressionCodec } from '../domain/parquet-encode'

type Phase = 'idle' | 'busy' | 'zipping' | 'done'

interface FileResult {
  name: string
  status: 'ok' | 'failed'
  outputs: { fileName: string; size: number; rowCount: number }[]
  error?: string
  /** Aviso no bloqueante (p. ej. las columnas no calzan del todo con la plantilla). */
  warn?: string
}

/** Empaqueta entradas en un ZIP (async, sin congelar el hilo; nivel 0 = ya están comprimidas). */
function zipAsync(entries: Record<string, Uint8Array>): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zip(entries, { level: 0 }, (err, data) => (err ? reject(err) : resolve(data)))
  })
}

/** Libera el proxy de Comlink (evita fugas de MessageChannel por cada archivo). */
function releaseProxy(p: unknown): void {
  const fn = (p as { [Comlink.releaseProxy]?: () => void })[Comlink.releaseProxy]
  if (fn) fn.call(p)
}

/** ¿Las columnas del archivo difieren de la plantilla (faltan/sobran/orden)? */
function differsFromTemplate(analysis: AnalyzedWorkbook, tpl: SchemaTemplate): boolean {
  return analysis.sheets.some((s) => {
    const m = matchTemplate(s.profiles, tpl)
    return m.missing.length > 0 || m.extra.length > 0 || !m.sameOrder
  })
}

export function BatchPanel() {
  const { t, locale } = useI18n()
  const batchFiles = useApp((s) => s.batchFiles)
  const schemaTemplate = useApp((s) => s.schemaTemplate)
  const reset = useApp((s) => s.reset)

  const [codec, setCodec] = useState<CompressionCodec>('ZSTD')
  const [zstdLevel, setZstdLevel] = useState<number>(3)
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState<{ index: number; name: string; rows: number }>({ index: 0, name: '', rows: 0 })
  const [results, setResults] = useState<FileResult[]>([])

  // Si llega un lote NUEVO (el usuario suelta más archivos sin pulsar "convertir
  // otro"), reinicia el estado local para no mostrar resultados del lote anterior.
  useEffect(() => {
    setPhase('idle')
    setResults([])
    setProgress({ index: 0, name: '', rows: 0 })
  }, [batchFiles])

  if (!batchFiles) return null
  const total = batchFiles.length

  async function runBatch() {
    if (!batchFiles) return
    setPhase('busy')
    setResults([])
    const entries: Record<string, Uint8Array> = {}
    const usedNames = new Set<string>()
    const fileResults: FileResult[] = []

    for (let i = 0; i < batchFiles.length; i++) {
      const file = batchFiles[i]
      setProgress({ index: i + 1, name: file.name, rows: 0 })
      try {
        const analysis = await getConversionWorker().analyze(file)
        const base = draftsFromAnalysis(analysis)
        const drafts = schemaTemplate ? applyTemplate(base, schemaTemplate) : base
        const sheets = buildSheetPlans(analysis, drafts, schemaTemplate, usedNames, file.name)
        if (sheets.length === 0) {
          fileResults.push({ name: file.name, status: 'failed', outputs: [], error: t('batchNoColumns') })
          setResults([...fileResults])
          continue
        }
        // Aviso si las columnas del archivo no calzan del todo con la plantilla
        // (su Parquet diferirá del resto): no se bloquea, pero se informa.
        const warn = schemaTemplate && differsFromTemplate(analysis, schemaTemplate) ? t('batchSchemaMismatch') : undefined

        const plan: ExportPlan = { sheets, codec, zstdLevel }
        const onProgress = Comlink.proxy((info: { rows: number }) =>
          setProgress({ index: i + 1, name: file.name, rows: info.rows }),
        )
        let out: SheetExportResult[]
        try {
          out = await getConversionWorker().convert(file, plan, onProgress)
        } finally {
          releaseProxy(onProgress)
        }
        for (const r of out) entries[r.fileName] = new Uint8Array(r.bytes)
        fileResults.push({
          name: file.name,
          status: 'ok',
          warn,
          outputs: out.map((r) => ({ fileName: r.fileName, size: r.bytes.byteLength, rowCount: r.rowCount })),
        })
      } catch (err) {
        console.error('[batch] fallo en', file.name, err)
        fileResults.push({ name: file.name, status: 'failed', outputs: [], error: String((err as Error)?.message ?? err) })
      }
      setResults([...fileResults])
    }

    const okCount = fileResults.filter((r) => r.status === 'ok').length
    if (okCount === 0) {
      setPhase('done')
      return
    }
    setPhase('zipping')
    const zipped = await zipAsync(entries)
    // ZIP nombrado por el PRIMER archivo del listado.
    await saveZip(`${baseFileName(batchFiles[0].name)}.zip`, zipped, false)
    setPhase('done')
  }

  const okCount = results.filter((r) => r.status === 'ok').length
  const failCount = results.filter((r) => r.status === 'failed').length

  return (
    <section className="rise space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-display text-2xl text-stone-900 dark:text-stone-50">{t('batchTitle')}</h2>
        <span className="font-mono text-xs text-stone-500">
          {total} {t('batchFiles')}
        </span>
      </div>

      <p
        className={`border-l-2 py-1 pl-3 text-xs ${
          schemaTemplate
            ? 'border-siena-500 text-siena-700 dark:text-siena-300'
            : 'border-ochre text-ochre dark:text-ochre-soft'
        }`}
      >
        {schemaTemplate ? t('batchWithSchema') : t('batchNoSchema')}
      </p>

      {phase === 'idle' && (
        <ul className="max-h-48 space-y-1 overflow-auto">
          {batchFiles.map((f, i) => (
            <li key={i} className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate font-mono text-xs text-stone-700 dark:text-stone-300">{f.name}</span>
              <span className="shrink-0 font-mono text-xs text-stone-400">{formatBytes(f.size, locale)}</span>
            </li>
          ))}
        </ul>
      )}

      {(phase === 'busy' || phase === 'zipping' || phase === 'done') && (
        <ul className="max-h-72 space-y-1 overflow-auto">
          {results.map((r, i) => (
            <li key={i} className="flex items-center justify-between gap-3 border-b border-stone-200/60 py-1.5 text-sm last:border-0 dark:border-stone-800/60">
              <span className="flex min-w-0 items-center gap-2">
                <span className={r.status === 'ok' ? 'text-pine' : 'text-brick'}>{r.status === 'ok' ? '✓' : '✕'}</span>
                <span className="truncate font-mono text-xs text-stone-700 dark:text-stone-300">{r.name}</span>
              </span>
              <span className="shrink-0 font-mono text-xs text-stone-400">
                {r.status === 'ok' ? (
                  <>
                    {r.warn && <span className="text-ochre dark:text-ochre-soft">⚠ {r.warn} · </span>}
                    {`${r.outputs.reduce((n, o) => n + o.rowCount, 0).toLocaleString(locale)} ${t('rows')}`}
                  </>
                ) : (
                  <span className="text-brick dark:text-brick-soft">{r.error ?? t('batchFailed')}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {phase === 'idle' && (
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs text-stone-500">
            {t('compression')}
            <select
              value={codec}
              onChange={(e) => setCodec(e.target.value as CompressionCodec)}
              className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-800"
            >
              <option value="ZSTD">{t('codecZstd')}</option>
              <option value="SNAPPY">{t('codecSnappy')}</option>
              <option value="GZIP">{t('codecGzip')}</option>
              <option value="UNCOMPRESSED">{t('codecNone')}</option>
            </select>
          </label>
          {codec === 'ZSTD' && (
            <label className="flex flex-col gap-1 text-xs text-stone-500">
              {t('zstdLevel')}
              <select
                value={zstdLevel}
                onChange={(e) => setZstdLevel(Number(e.target.value))}
                className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-800"
              >
                <option value={3}>{t('zstdFast')}</option>
                <option value={9}>{t('zstdBalanced')}</option>
                <option value={19}>{t('zstdSmallest')}</option>
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={runBatch}
            className="press ml-auto inline-flex items-center gap-2 rounded-lg bg-siena-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-siena-700"
          >
            {t('batchConvert')}
          </button>
        </div>
      )}

      {(phase === 'busy' || phase === 'zipping') && (
        <p className="flex items-center gap-2 text-sm text-stone-500">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-stone-300 border-t-siena-600" />
          {phase === 'zipping'
            ? t('batchZipping')
            : `${t('batchConverting')} ${progress.index}/${total} · ${progress.name}${
                progress.rows > 0 ? ` · ${progress.rows.toLocaleString(locale)} ${t('rows')}` : ''
              }`}
        </p>
      )}

      {phase === 'done' && (
        <div className="space-y-3">
          <p
            className={`font-display text-lg ${
              okCount > 0 ? 'text-pine dark:text-pine-soft' : 'text-brick dark:text-brick-soft'
            }`}
          >
            {okCount > 0 ? '✓' : '✕'} {okCount} {t('batchDone')}
            {failCount > 0 ? ` · ${failCount} ${t('batchFailed')}` : ''}
          </p>
          <button
            type="button"
            onClick={reset}
            className="press rounded-md border border-stone-300 px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            {t('convertAnother')}
          </button>
        </div>
      )}

      <p className="text-xs text-stone-400">{t('privacyExport')}</p>
    </section>
  )
}
