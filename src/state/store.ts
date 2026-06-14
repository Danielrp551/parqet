import { create } from 'zustand'
import type { Locale } from '../i18n/strings'
import type { ParsedWorkbook } from '../domain/raw-table'

export type Theme = 'light' | 'dark'

/** Etapas del flujo (crecerá en fases siguientes). */
export type Stage = 'idle' | 'analyzing' | 'review' | 'error'

interface AppState {
  locale: Locale
  theme: Theme
  stage: Stage
  /** Archivo seleccionado (referencia perezosa, no se copian bytes). */
  file: File | null
  /** Workbook parseado (muestra por hoja). */
  workbook: ParsedWorkbook | null
  /** Índice de la hoja activa en el preview. */
  activeSheet: number
  /** Mensaje de error de análisis, si lo hubo. */
  error: string | null

  setLocale: (locale: Locale) => void
  toggleLocale: () => void
  setTheme: (theme: Theme) => void
  toggleTheme: () => void

  setFile: (file: File | null) => void
  startAnalyzing: () => void
  setWorkbook: (workbook: ParsedWorkbook) => void
  setActiveSheet: (index: number) => void
  setError: (message: string) => void
  reset: () => void
}

function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

function applyLocale(locale: Locale): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = locale
}

export const useApp = create<AppState>((set, get) => ({
  locale: 'es',
  theme: 'dark',
  stage: 'idle',
  file: null,
  workbook: null,
  activeSheet: 0,
  error: null,

  setLocale: (locale) => {
    applyLocale(locale)
    set({ locale })
  },
  toggleLocale: () => get().setLocale(get().locale === 'es' ? 'en' : 'es'),

  setTheme: (theme) => {
    applyTheme(theme)
    set({ theme })
  },
  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),

  setFile: (file) =>
    set({ file, workbook: null, error: null, activeSheet: 0, stage: file ? 'analyzing' : 'idle' }),
  startAnalyzing: () => set({ stage: 'analyzing', error: null }),
  setWorkbook: (workbook) => set({ workbook, stage: 'review', activeSheet: 0, error: null }),
  setActiveSheet: (index) => set({ activeSheet: index }),
  setError: (message) => set({ error: message, stage: 'error' }),
  reset: () => set({ file: null, workbook: null, error: null, activeSheet: 0, stage: 'idle' }),
}))
