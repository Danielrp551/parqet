import { create } from 'zustand'
import type { Locale } from '../i18n/strings'

export type Theme = 'light' | 'dark'

/** Etapas del flujo (crecerá en fases siguientes). */
export type Stage = 'idle' | 'fileSelected'

interface AppState {
  locale: Locale
  theme: Theme
  stage: Stage
  /** Archivo seleccionado por el usuario (referencia perezosa, no se copian bytes). */
  file: File | null

  setLocale: (locale: Locale) => void
  toggleLocale: () => void
  setTheme: (theme: Theme) => void
  toggleTheme: () => void
  setFile: (file: File | null) => void
}

function initialTheme(): Theme {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark'
  }
  return 'dark'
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
  theme: initialTheme(),
  stage: 'idle',
  file: null,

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

  setFile: (file) => set({ file, stage: file ? 'fileSelected' : 'idle' }),
}))
