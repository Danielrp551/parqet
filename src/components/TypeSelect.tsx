import { useEffect, useRef, useState } from 'react'
import type { TargetType } from '../domain/types'
import type { ColumnProfile } from '../domain/inference'
import type { RawCell } from '../domain/raw-table'
import { previewColumn, type CastPreview } from '../domain/cast'
import { DEFAULT_CONFIG } from '../domain/config'
import { DEFAULT_DECIMAL } from '../domain/schema-draft'
import { useI18n } from '../i18n/useI18n'
import { CATEGORY_ORDER, PILL_CLASS, TYPE_META, typeCategory, typeLabel } from '../lib/types-ui'

interface Props {
  value: TargetType
  profile: ColumnProfile
  cells: RawCell[]
  onChange: (type: TargetType) => void
}

export function TypeSelect({ value, profile, cells, onChange }: Props) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<TargetType>(value)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const preview: CastPreview | null = open
    ? previewColumn(
        cells,
        {
          name: profile.name,
          type: hover,
          nullable: true,
          decimal: hover === 'decimal' ? profile.decimal ?? DEFAULT_DECIMAL : undefined,
        },
        DEFAULT_CONFIG,
      )
    : null

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          setHover(value)
          setOpen((o) => !o)
        }}
        className={`inline-flex w-40 items-center justify-between gap-1 rounded-md border px-2 py-1 text-xs font-medium ${PILL_CLASS[typeCategory(value)]}`}
      >
        <span className="truncate">{typeLabel(value, locale)}</span>
        <CaretIcon />
      </button>

      {open && (
        <div className="absolute left-0 z-20 mt-1 w-64 rounded-lg border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <div className="max-h-72 overflow-y-auto">
            {CATEGORY_ORDER.map((cat) => (
              <div key={cat.category}>
                <div className="px-2 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  {locale === 'es' ? cat.es : cat.en}
                </div>
                {TYPE_META.filter((m) => m.category === cat.category).map((m) => {
                  const isDetected = m.type === profile.suggestedType
                  const isCurrent = m.type === value
                  return (
                    <button
                      key={m.type}
                      type="button"
                      onMouseEnter={() => setHover(m.type)}
                      onFocus={() => setHover(m.type)}
                      onClick={() => {
                        onChange(m.type)
                        setOpen(false)
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition ${
                        hover === m.type ? 'bg-zinc-100 dark:bg-zinc-800' : ''
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${PILL_CLASS[m.category].split(' ')[0]}`}
                        />
                        <span className={isCurrent ? 'font-semibold' : ''}>{typeLabel(m.type, locale)}</span>
                      </span>
                      {isDetected && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          {t('detected')} · {Math.round(profile.confidence * 100)}%
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>

          {preview && (
            <div className="mt-1 border-t border-zinc-200 px-2 py-1.5 font-mono text-[11px] text-zinc-500 dark:border-zinc-700">
              {typeLabel(hover, locale)}: {preview.convert} {t('previewConvert')} · {preview.toNull}{' '}
              {t('previewToNull')}
              {preview.error > 0 && (
                <span className="text-red-500"> · {preview.error} {t('previewError')} ⚠</span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function CaretIcon() {
  return (
    <svg className="h-3 w-3 shrink-0 opacity-60" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}
