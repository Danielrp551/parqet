import { useEffect, useMemo } from 'react'
import { Header } from './components/Header'
import { Dropzone } from './components/Dropzone'
import { SheetReview } from './components/SheetReview'
import { BatchPanel } from './components/BatchPanel'
import { useI18n } from './i18n/useI18n'
import { useApp } from './state/store'
import { getConversionWorker } from './services/workerClient'
import { detectCapabilities } from './services/capabilities'

function App() {
  const { t } = useI18n()
  const caps = useMemo(() => detectCapabilities(), [])
  const file = useApp((s) => s.file)
  const batchFiles = useApp((s) => s.batchFiles)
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

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-8 px-5 py-10 sm:py-14">
        {!file && !batchFiles && (
          <section className="rise max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-siena-600 dark:text-siena-400">
              {t('heroEyebrow')}
            </p>
            <h1 className="font-display mt-3 text-[2.6rem] leading-[1.02] text-stone-900 sm:text-6xl dark:text-stone-50">
              {t('heroHeadline')}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-stone-600 dark:text-stone-300">
              {t('tagline')}
            </p>
          </section>
        )}

        {!caps.workers && (
          <div className="border-l-2 border-brick bg-brick/8 px-4 py-3 text-sm text-brick dark:text-brick-soft">
            {t('capNoWorkers')}
          </div>
        )}

        <Dropzone />

        {batchFiles ? (
          <BatchPanel />
        ) : (
          <>
            {stage === 'analyzing' && (
              <div className="flex items-center justify-center gap-3 py-8 text-sm text-stone-500">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-stone-300 border-t-siena-600" />
                {t('analyzing')}
              </div>
            )}

            {stage === 'error' && (
              <div className="border-l-2 border-brick bg-brick/8 px-4 py-3 text-sm text-brick dark:text-brick-soft">
                {t('analyzeError')}
              </div>
            )}

            {stage === 'review' && <SheetReview />}
          </>
        )}
      </main>

      <footer className="border-t border-stone-200 py-5 text-center text-xs text-stone-400 dark:border-stone-800">
        {t('footer')}
      </footer>
    </div>
  )
}

export default App
