import { useState } from 'react'
import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { formatBytes } from '../lib/format'
import { SOFT_WARN_BYTES } from '../domain/thresholds'

const ACCEPT = '.xlsx,.xlsb,.xls,.csv,.tsv'
/** XLSX avisa antes que CSV: hay que cargarlo entero en memoria para leerlo. */
const XLSX_WARN_BYTES = 50 * 1024 * 1024

function isXlsx(name: string): boolean {
  const n = name.toLowerCase()
  return n.endsWith('.xlsx') || n.endsWith('.xlsb') || n.endsWith('.xls')
}

export function Dropzone() {
  const { t, locale } = useI18n()
  const file = useApp((s) => s.file)
  const setFile = useApp((s) => s.setFile)
  const setBatchFiles = useApp((s) => s.setBatchFiles)
  const [dragging, setDragging] = useState(false)

  // 1 archivo → flujo normal (revisar/ajustar). Varios → modo lote.
  const onPick = (files: FileList | null) => {
    const arr = files ? Array.from(files) : []
    if (arr.length > 1) setBatchFiles(arr)
    else setFile(arr[0] ?? null)
  }

  return (
    <div className="rise w-full" style={{ animationDelay: '80ms' }}>
      <label
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          onPick(e.dataTransfer.files)
        }}
        className={[
          'group relative flex cursor-pointer items-center gap-5 overflow-hidden rounded-xl border px-6 py-8 transition-colors',
          dragging
            ? 'border-siena-500 bg-siena-50 dark:border-siena-500 dark:bg-siena-600/10'
            : 'border-stone-300 bg-stone-50 hover:border-siena-400 dark:border-stone-800 dark:bg-stone-900',
        ].join(' ')}
      >
        {/* Textura de parquetería como acento de marca, sin robar protagonismo. */}
        <span
          aria-hidden
          className="herringbone pointer-events-none absolute inset-y-0 right-0 w-1/3 opacity-60 [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <input
          type="file"
          accept={ACCEPT}
          multiple
          className="sr-only"
          onChange={(e) => onPick(e.target.files)}
        />
        <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-siena-200 bg-siena-50 text-siena-600 transition-colors group-hover:bg-siena-100 dark:border-siena-800/60 dark:bg-siena-600/10 dark:text-siena-400">
          <UploadIcon className="h-5 w-5" />
        </span>
        <div className="relative min-w-0">
          <p className="font-display text-xl text-stone-900 dark:text-stone-100">{t('dropTitle')}</p>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            {t('dropSubtitle')} · <span className="font-mono text-xs">{t('dropFormats')}</span>
          </p>
        </div>
      </label>

      <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">{t('dropPrivacy')}</p>

      {file && (
        <div className="mt-4 flex items-center gap-3 border-l-2 border-siena-500 bg-stone-50 px-4 py-3 dark:bg-stone-900">
          <FileIcon className="h-4 w-4 shrink-0 text-siena-600 dark:text-siena-400" />
          <div className="min-w-0">
            <p className="truncate font-mono text-sm text-stone-800 dark:text-stone-200">{file.name}</p>
            <p className="text-xs text-stone-500">
              {t('selectedFile')} · {formatBytes(file.size, locale)}
            </p>
          </div>
        </div>
      )}

      {file && (isXlsx(file.name) ? file.size > XLSX_WARN_BYTES : file.size > SOFT_WARN_BYTES) && (
        <p className="mt-2 border-l-2 border-ochre px-3 py-2 text-xs text-ochre dark:text-ochre-soft">
          ⚠ {isXlsx(file.name) ? t('xlsxLargeWarn') : `${t('largeFileWarn')} ${t('recommendChromium')}`}
        </p>
      )}
    </div>
  )
}

function UploadIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M7 9l5-5 5 5M12 4v12" />
    </svg>
  )
}

function FileIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
    </svg>
  )
}
