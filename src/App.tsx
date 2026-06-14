import { useEffect, useMemo } from 'react'
import { Header } from './components/Header'
import { Dropzone } from './components/Dropzone'
import { SheetReview } from './components/SheetReview'
import { useI18n } from './i18n/useI18n'
import { useApp } from './state/store'
import { getConversionWorker } from './services/workerClient'
import { detectCapabilities } from './services/capabilities'

function App() {
  const { t } = useI18n()
  const caps = useMemo(() => detectCapabilities(), [])
  const file = useApp((s) => s.file)
  const stage = useApp((s) => s.stage)
  const setAnalysis = useApp((s) => s.setAnalysis)
  const setError = useApp((s) => s.setError)

  // Al elegir un archivo, lo analizamos en el worker (fuera del hilo UI).
  useEffect(() => {
    if (!file) return
    let cancelled = false
    getConversionWorker()
      .analyze(file)
      .then((result) => {
        if (!cancelled) setAnalysis(result)
      })
      .catch((err) => {
        console.error('[analyze] fallo:', err)
        if (!cancelled) setError(t('analyzeError'))
      })
    return () => {
      cancelled = true
    }
  }, [file, setAnalysis, setError, t])

  return (
    <div className="flex min-h-full flex-col">
      <Header />

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-8 px-4 py-10">
        <div className="text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {t('appName')}
          </h1>
          <p className="mt-2 text-zinc-500 dark:text-zinc-400">{t('tagline')}</p>
        </div>

        {!caps.workers && (
          <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {t('capNoWorkers')}
          </div>
        )}

        <Dropzone />

        {stage === 'analyzing' && (
          <div className="flex items-center justify-center gap-3 py-8 text-sm text-zinc-500">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-brand-600" />
            {t('analyzing')}
          </div>
        )}

        {stage === 'error' && (
          <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {t('analyzeError')}
          </div>
        )}

        {stage === 'review' && <SheetReview />}
      </main>

      <footer className="border-t border-zinc-200 py-5 text-center text-xs text-zinc-400 dark:border-zinc-800">
        🔒 {t('footer')}
      </footer>
    </div>
  )
}

export default App
