import { useMemo, useState } from 'react'
import * as Comlink from 'comlink'
import { zipSync } from 'fflate'
import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { useAllValidations } from '../hooks/useValidation'
import { getConversionWorker } from '../services/workerClient'
import { saveParquet, saveZip } from '../services/download'
import { formatBytes } from '../lib/format'
import { sheetFileName, type ExportPlan, type SheetExportPlan, type SheetExportResult } from '../domain/export'
import { forcedSpec } from '../domain/stream-export'
import type { CompressionCodec } from '../domain/parquet-encode'

type Phase = 'idle' | 'busy' | 'done' | 'error'
type Mode = 'zip' | 'files'

interface DoneFile {
  fileName: string
  sheetName: string
  bytes: ArrayBuffer
  size: number
  rowCount: number
}

export function ExportPanel() {
  const { t, locale } = useI18n()
  const file = useApp((s) => s.file)
  const analysis = useApp((s) => s.analysis)
  const drafts = useApp((s) => s.drafts)
  const reset = useApp((s) => s.reset)
  const schemaTemplate = useApp((s) => s.schemaTemplate)
  const validations = useAllValidations()

  const [codec, setCodec] = useState<CompressionCodec>('ZSTD')
  const [zstdLevel, setZstdLevel] = useState<number>(3)
  const [mode, setMode] = useState<Mode>('zip')
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState<{ rows: number; phase: 'reading' | 'writing' }>({
    rows: 0,
    phase: 'writing',
  })
  const [files, setFiles] = useState<DoneFile[]>([])

  // Hojas exportables: incluidas y con al menos una columna incluida.
  const qualifying = useMemo(
    () =>
      drafts
        .map((d, i) => ({ d, i }))
        .filter(({ d }) => d.included && d.columns.some((c) => c.included)),
    [drafts],
  )

  const hasBlocking = qualifying.some(({ i }) => (validations[i]?.blockingColumns ?? 0) > 0)
  const ready = !!file && !!analysis && qualifying.length > 0 && !hasBlocking
  const effectiveMode: Mode = qualifying.length > 1 ? mode : 'files'

  async function runConvert() {
    if (!file || !analysis || !ready) return
    setPhase('busy')
    setProgress({ rows: 0, phase: 'writing' })
    try {
      const used = new Set<string>()
      const sheets: SheetExportPlan[] = qualifying.map(({ d, i }) => {
        const table = analysis.sheets[i].table
        return {
          sheetIndex: i,
          sheetName: table.sheetName,
          fileName: sheetFileName(table.sheetName, used),
          columns: d.columns,
          skipRows: table.headerRowIndex >= 0 ? table.headerRowIndex + 1 : 0,
          // Con plantilla fijada: esquema forzado (idéntico entre archivos).
          ...(schemaTemplate ? { forceSpecs: d.columns.filter((c) => c.included).map(forcedSpec) } : {}),
        }
      })
      const plan: ExportPlan = { sheets, codec, zstdLevel }

      const onProgress = Comlink.proxy((info: { sheet: string; rows: number; phase?: 'reading' | 'writing' }) =>
        setProgress({ rows: info.rows, phase: info.phase ?? 'writing' }),
      )
      const results: SheetExportResult[] = await getConversionWorker().convert(file, plan, onProgress)
      const done: DoneFile[] = results.map((r) => ({
        fileName: r.fileName,
        sheetName: r.sheetName,
        bytes: r.bytes,
        size: r.bytes.byteLength,
        rowCount: r.rowCount,
      }))
      setFiles(done)
      setPhase('done')

      // Descarga automática SIN picker: tras varios segundos de conversión la
      // activación del clic ya expiró y showSaveFilePicker fallaría. La descarga
      // directa (blob → carpeta de Descargas) es fiable. Los botones manuales del
      // panel de éxito sí usan el picker (clic fresco).
      const baseName = analysis.fileName.replace(/\.[^.]+$/, '') || 'parqet'
      if (effectiveMode === 'zip') {
        const entries: Record<string, Uint8Array> = {}
        for (const f of done) entries[f.fileName] = new Uint8Array(f.bytes)
        await saveZip(`${baseName}.zip`, zipSync(entries), false)
      } else {
        for (const f of done) await saveParquet(f.fileName, f.bytes, false)
      }
    } catch (err) {
      console.error('[convert] fallo:', err)
      setPhase('error')
    }
  }

  if (phase === 'done') {
    return (
      <section className="border-l-2 border-pine bg-pine/8 px-5 py-4 dark:bg-pine/10">
        <p className="mb-3 font-display text-lg text-pine dark:text-pine-soft">✓ {t('exportDone')}</p>
        <ul className="space-y-1.5">
          {files.map((f) => (
            <li
              key={f.fileName}
              className="flex items-center justify-between gap-3 border-b border-stone-200/70 py-2 text-sm last:border-0 dark:border-stone-800/70"
            >
              <span className="truncate font-mono text-xs text-stone-700 dark:text-stone-300">{f.fileName}</span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="font-mono text-xs text-stone-400">{formatBytes(f.size, locale)}</span>
                <button
                  type="button"
                  onClick={() => saveParquet(f.fileName, f.bytes)}
                  className="press rounded-md bg-siena-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-siena-700"
                >
                  {t('download')}
                </button>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex items-center gap-2">
          {files.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const entries: Record<string, Uint8Array> = {}
                for (const f of files) entries[f.fileName] = new Uint8Array(f.bytes)
                void saveZip('parqet.zip', zipSync(entries))
              }}
              className="press rounded-md border border-pine/40 px-3 py-1.5 text-xs text-pine hover:bg-pine/10 dark:text-pine-soft"
            >
              {t('downloadAllZip')}
            </button>
          )}
          <button
            type="button"
            onClick={reset}
            className="press rounded-md border border-stone-300 px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            {t('convertAnother')}
          </button>
        </div>
      </section>
    )
  }

  return (
    <section>
      <h2 className="font-display text-xl text-stone-900 dark:text-stone-100">{t('exportTitle')}</h2>

      <div className="mt-4 flex flex-wrap items-end gap-4">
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

        {qualifying.length > 1 && (
          <label className="flex flex-col gap-1 text-xs text-stone-500">
            {t('outputMode')}
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as Mode)}
              className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-800"
            >
              <option value="zip">{t('outputZip')}</option>
              <option value="files">{t('outputFiles')}</option>
            </select>
          </label>
        )}

        <button
          type="button"
          onClick={runConvert}
          disabled={!ready || phase === 'busy'}
          className="press ml-auto inline-flex items-center gap-2 rounded-lg bg-siena-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-siena-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {phase === 'busy' && (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          )}
          {phase === 'busy'
            ? progress.phase === 'reading'
              ? t('readingExcel')
              : progress.rows > 0
                ? `${t('converting')} ${progress.rows.toLocaleString(locale)} ${t('rows')}`
                : t('converting')
            : t('convertBtn')}
        </button>
      </div>

      <p className="mt-3 text-xs text-stone-400">{t('privacyExport')}</p>

      {!ready && phase !== 'busy' && (
        <p className="mt-2 text-xs text-ochre dark:text-ochre-soft">
          {qualifying.length === 0 ? t('exportNoSheets') : hasBlocking ? t('exportBlocked') : ''}
        </p>
      )}
      {phase === 'error' && (
        <p className="mt-2 text-xs text-brick dark:text-brick-soft">{t('exportError')}</p>
      )}
    </section>
  )
}
