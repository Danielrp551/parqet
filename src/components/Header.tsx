import { useApp } from '../state/store'
import { useI18n } from '../i18n/useI18n'

export function Header() {
  const { t } = useI18n()
  const theme = useApp((s) => s.theme)
  const toggleTheme = useApp((s) => s.toggleTheme)
  const toggleLocale = useApp((s) => s.toggleLocale)
  const schemaTemplate = useApp((s) => s.schemaTemplate)
  const clearSchema = useApp((s) => s.clearSchema)

  return (
    <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-stone-100/85 backdrop-blur dark:border-stone-800/80 dark:bg-stone-950/85">
      <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-3.5">
        {/* Wordmark tipográfico — header minimal, sin badges genéricos. */}
        <a href="/" className="flex items-baseline no-underline">
          <span className="font-display text-2xl leading-none text-stone-900 dark:text-stone-50">
            Parqet
          </span>
          <span className="font-display text-2xl leading-none text-siena-600 dark:text-siena-500">.</span>
        </a>

        <div className="ml-auto flex items-center gap-1">
          {schemaTemplate && (
            <span
              className="mr-1 inline-flex items-center gap-2 rounded-full bg-siena-600/12 px-2.5 py-1 text-xs font-medium text-siena-700 dark:bg-siena-500/15 dark:text-siena-300"
              title={schemaTemplate.sourceFileName}
            >
              ⊙ {t('schemaPinned')}
              <button type="button" onClick={clearSchema} className="underline-offset-2 hover:underline">
                {t('schemaClear')}
              </button>
            </span>
          )}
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
