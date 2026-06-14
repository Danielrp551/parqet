import { useState } from 'react'
import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'
import { formatBytes } from '../lib/format'
import { SOFT_WARN_BYTES } from '../domain/thresholds'

const ACCEPT = '.xlsx,.xls,.csv,.tsv'

function isXlsx(name: string): boolean {
  const n = name.toLowerCase()
  return n.endsWith('.xlsx') || n.endsWith('.xls')
}

export function Dropzone() {
  const { t, locale } = useI18n()
  const file = useApp((s) => s.file)
  const setFile = useApp((s) => s.setFile)
  const [dragging, setDragging] = useState(false)

  const onPick = (f: File | null) => setFile(f)

  return (
    <div className="w-full">
      <label
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          const f = e.dataTransfer.files?.[0]
          if (f) onPick(f)
        }}
        className={[
          'flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-14 text-center transition',
          dragging
            ? 'border-brand-500 bg-brand-50 dark:bg-brand-600/10'
            : 'border-zinc-300 hover:border-brand-400 hover:bg-zinc-100/60 dark:border-zinc-700 dark:hover:bg-zinc-900',
        ].join(' ')}
      >
        <input
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(e) => onPick(e.target.files?.[0] ?? null)}
        />
        <UploadIcon className="h-9 w-9 text-brand-500" />
        <div>
          <p className="text-lg font-medium text-zinc-900 dark:text-zinc-100">{t('dropTitle')}</p>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('dropSubtitle')}</p>
        </div>
        <p className="font-mono text-xs text-zinc-400">{t('dropFormats')}</p>
      </label>

      <p className="mt-3 text-center text-xs text-zinc-500 dark:text-zinc-400">🔒 {t('dropPrivacy')}</p>

      {file && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="min-w-0">
            <p className="truncate font-mono text-sm text-zinc-800 dark:text-zinc-200">{file.name}</p>
            <p className="text-xs text-zinc-500">
              {t('selectedFile')} · {formatBytes(file.size, locale)}
            </p>
          </div>
        </div>
      )}

      {file && file.size > SOFT_WARN_BYTES && (
        <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          ⚠ {t('largeFileWarn')} {isXlsx(file.name) ? t('xlsxLargeWarn') : t('recommendChromium')}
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
