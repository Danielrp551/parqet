import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { getConversionWorker } from '../services/workerClient'
import { saveParquet } from '../services/download'

type Status = 'idle' | 'running' | 'saved' | 'downloaded' | 'canceled' | 'error'

const DEMO_ROWS = 5000

export function EngineCheck() {
  const { t } = useI18n()
  const [status, setStatus] = useState<Status>('idle')

  async function run() {
    setStatus('running')
    try {
      const worker = getConversionWorker()
      const buffer = await worker.convertDemo(DEMO_ROWS)
      const result = await saveParquet('parquet-studio-demo.parquet', buffer)
      setStatus(result)
    } catch (err) {
      console.error('[EngineCheck] fallo:', err)
      setStatus('error')
    }
  }

  const message: Record<Status, string | null> = {
    idle: null,
    running: t('engineRunning'),
    saved: t('engineDoneSaved'),
    downloaded: t('engineDoneDownloaded'),
    canceled: t('engineCanceled'),
    error: t('engineError'),
  }

  const tone =
    status === 'error'
      ? 'text-red-600 dark:text-red-400'
      : status === 'saved' || status === 'downloaded'
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-zinc-500'

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('engineTitle')}</h2>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{t('engineDesc')}</p>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={run}
          disabled={status === 'running'}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status === 'running' ? t('engineRunning') : t('engineRun')}
        </button>
        <span className="font-mono text-xs text-zinc-400">
          {DEMO_ROWS.toLocaleString()} {t('rows')}
        </span>
        {message[status] && status !== 'running' && (
          <span className={`text-sm ${tone}`} role="status">
            {message[status]}
          </span>
        )}
      </div>
    </section>
  )
}
