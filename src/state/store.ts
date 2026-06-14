import { create } from 'zustand'
import type { Locale } from '../i18n/strings'
import type { TargetType, DecimalOptions } from '../domain/types'
import type { AnalyzedWorkbook } from '../domain/analysis'
import {
  draftsFromAnalysis,
  DEFAULT_DECIMAL,
  type SheetDraft,
  type OnErrorPolicy,
} from '../domain/schema-draft'

export type Theme = 'light' | 'dark'
export type Stage = 'idle' | 'analyzing' | 'review' | 'error'

interface AppState {
  locale: Locale
  theme: Theme
  stage: Stage
  file: File | null
  analysis: AnalyzedWorkbook | null
  /** Estado editable por hoja (paralelo a analysis.sheets). */
  drafts: SheetDraft[]
  activeSheet: number
  error: string | null

  setLocale: (locale: Locale) => void
  toggleLocale: () => void
  setTheme: (theme: Theme) => void
  toggleTheme: () => void

  setFile: (file: File | null) => void
  setAnalysis: (analysis: AnalyzedWorkbook) => void
  setActiveSheet: (index: number) => void
  setError: (message: string) => void
  reset: () => void

  // edición de drafts
  setColumnType: (sheet: number, col: number, type: TargetType) => void
  setColumnNullable: (sheet: number, col: number, nullable: boolean) => void
  setColumnDecimal: (sheet: number, col: number, decimal: DecimalOptions) => void
  setColumnOnError: (sheet: number, col: number, onError: OnErrorPolicy) => void
  toggleColumnIncluded: (sheet: number, col: number) => void
  toggleSheetIncluded: (sheet: number) => void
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
  analysis: null,
  drafts: [],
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
    set({ file, analysis: null, drafts: [], error: null, activeSheet: 0, stage: file ? 'analyzing' : 'idle' }),
  setAnalysis: (analysis) =>
    set({ analysis, drafts: draftsFromAnalysis(analysis), stage: 'review', activeSheet: 0, error: null }),
  setActiveSheet: (index) => set({ activeSheet: index }),
  setError: (message) => set({ error: message, stage: 'error' }),
  reset: () => set({ file: null, analysis: null, drafts: [], error: null, activeSheet: 0, stage: 'idle' }),

  setColumnType: (sheet, col, type) =>
    set((s) => updateColumn(s, sheet, col, (c) => ({
      ...c,
      type,
      // al cambiar a decimal, asegurar opciones; nullable se respeta
      decimal: type === 'decimal' ? c.decimal ?? DEFAULT_DECIMAL : c.decimal,
    }))),
  setColumnNullable: (sheet, col, nullable) =>
    set((s) => updateColumn(s, sheet, col, (c) => ({ ...c, nullable }))),
  setColumnDecimal: (sheet, col, decimal) =>
    set((s) => updateColumn(s, sheet, col, (c) => ({ ...c, decimal }))),
  setColumnOnError: (sheet, col, onError) =>
    set((s) => updateColumn(s, sheet, col, (c) => ({ ...c, onError }))),
  toggleColumnIncluded: (sheet, col) =>
    set((s) => updateColumn(s, sheet, col, (c) => ({ ...c, included: !c.included }))),
  toggleSheetIncluded: (sheet) =>
    set((s) => ({
      drafts: s.drafts.map((d, i) => (i === sheet ? { ...d, included: !d.included } : d)),
    })),
}))

function updateColumn(
  state: AppState,
  sheet: number,
  col: number,
  fn: (c: SheetDraft['columns'][number]) => SheetDraft['columns'][number],
): Partial<AppState> {
  const drafts = state.drafts.map((d, i) => {
    if (i !== sheet) return d
    return { ...d, columns: d.columns.map((c, j) => (j === col ? fn(c) : c)) }
  })
  return { drafts }
}
