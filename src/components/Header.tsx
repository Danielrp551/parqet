import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'

export function Header() {
  const { t } = useI18n()
  const theme = useApp((s) => s.theme)
  const toggleTheme = useApp((s) => s.toggleTheme)
  const toggleLocale = useApp((s) => s.toggleLocale)

  return (
    <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-stone-100/85 backdrop-blur dark:border-stone-800/80 dark:bg-stone-950/85">
      <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-3.5">
        {/* Wordmark tipográfico (Fraunces) — sin tile de ícono. */}
        <a href="/" className="group flex items-baseline gap-2 no-underline">
          <span className="font-display text-2xl leading-none text-stone-900 dark:text-stone-50">
            Parqet
          </span>
          <span className="hidden font-mono text-[10px] uppercase tracking-[0.18em] text-siena-600 sm:inline dark:text-siena-400">
            CSV · XLSX → Parquet
          </span>
        </a>

        <span
          title={t('privacyTooltip')}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-pine/30 bg-pine/8 px-2.5 py-1 text-xs font-medium text-pine dark:border-pine-soft/30 dark:bg-pine-soft/10 dark:text-pine-soft"
        >
          <LockIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t('privacyBadge')}</span>
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleLocale}
            className="press rounded-md px-2.5 py-1.5 font-mono text-xs uppercase tracking-wider text-stone-600 transition hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-stone-800/70"
          >
            {t('toggleLang')}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={t('toggleTheme')}
            title={t('toggleTheme')}
            className="press grid h-8 w-8 place-items-center rounded-md text-stone-600 transition hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-stone-800/70"
          >
            {theme === 'dark' ? <SunIcon className="h-4 w-4" /> : <MoonIcon className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  )
}

function LockIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}

function SunIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  )
}

function MoonIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  )
}
