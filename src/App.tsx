import { Header } from './components/Header'
import { Dropzone } from './components/Dropzone'
import { EngineCheck } from './components/EngineCheck'
import { useI18n } from './i18n/useI18n'

function App() {
  const { t } = useI18n()

  return (
    <div className="flex min-h-full flex-col">
      <Header />

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {t('appName')}
          </h1>
          <p className="mt-2 text-zinc-500 dark:text-zinc-400">{t('tagline')}</p>
        </div>

        <Dropzone />

        <div className="mt-8">
          <EngineCheck />
        </div>
      </main>

      <footer className="border-t border-zinc-200 py-5 text-center text-xs text-zinc-400 dark:border-zinc-800">
        🔒 {t('footer')}
      </footer>
    </div>
  )
}

export default App
