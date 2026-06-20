import { create } from 'zustand'
import type { Locale } from '../i18n/strings'
import type { TargetType, DecimalOptions } from '../domain/types'
import type { AnalyzedWorkbook } from '../domain/analysis'
import {
  draftsFromAnalysis,
  applyTemplate,
  templateFromDraft,
  DEFAULT_DECIMAL,
  type SheetDraft,
  type SchemaTemplate,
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
  /**
   * Esquema fijado por el usuario (tipos del archivo de referencia) que se
   * reaplica por nombre de columna a los siguientes archivos. SOLO metadatos, en
   * memoria. `null` = sin plantilla → comportamiento idéntico al de un archivo.
   * A propósito SOBREVIVE a `setFile`/`reset` (merge superficial de Zustand): así
   * "fijar una vez y procesar N archivos" funciona sin re-fijar.
   */
  schemaTemplate: SchemaTemplate | null
  /**
   * Archivos en cola para el MODO LOTE (soltar varios a la vez). `null` = flujo de
   * un solo archivo (sin tocar). Vive aparte de `file`/`analysis`/`drafts` para
   * aislar el lote del flujo probado de un archivo.
   */
  batchFiles: File[] | null

  setLocale: (locale: Locale) => void
  toggleLocale: () => void
  setTheme: (theme: Theme) => void
  toggleTheme: () => void

  setFile: (file: File | null) => void
  setBatchFiles: (files: File[] | null) => void
  setAnalysis: (analysis: AnalyzedWorkbook) => void
  setActiveSheet: (index: number) => void
  setError: (message: string) => void
  reset: () => void

  // plantilla de esquema (reutilizar tipos entre archivos)
  pinSchema: () => void
  clearSchema: () => void

  // edición de drafts
  setColumnType: (sheet: number, col: number, type: TargetType) => void
  setColumnNullable: (sheet: number, col: number, nullable: boolean) => void
  /** Marca/desmarca "acepta nulos" en TODAS las columnas de la hoja. */
  setSheetNullable: (sheet: number, nullable: boolean) => void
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
  schemaTemplate: null,
  batchFiles: null,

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

  // Nota: setFile/reset NO tocan `schemaTemplate` a propósito (sobrevive por el
  // merge superficial de Zustand) para que la plantilla persista entre archivos.
  setFile: (file) =>
    set({ file, analysis: null, drafts: [], error: null, activeSheet: 0, batchFiles: null, stage: file ? 'analyzing' : 'idle' }),
  // Modo lote: limpia el estado del flujo de un archivo (mutuamente excluyentes).
  setBatchFiles: (files) =>
    set({ batchFiles: files && files.length ? files : null, file: null, analysis: null, drafts: [], error: null, activeSheet: 0, stage: 'idle' }),
  setAnalysis: (analysis) => {
    // ÚNICO punto donde nacen los drafts. Sin plantilla (null) el resultado es
    // literalmente draftsFromAnalysis(analysis): comportamiento idéntico al actual.
    const base = draftsFromAnalysis(analysis)
    const tpl = get().schemaTemplate
    set({
      analysis,
      drafts: tpl ? applyTemplate(base, tpl) : base,
      stage: 'review',
      activeSheet: 0,
      error: null,
    })
  },
  setActiveSheet: (index) => set({ activeSheet: index }),
  setError: (message) => set({ error: message, stage: 'error' }),
  reset: () => set({ file: null, analysis: null, drafts: [], error: null, activeSheet: 0, batchFiles: null, stage: 'idle' }),

  // Fija el esquema de la hoja ACTIVA (ya editada). Lectura PURA: solo setea
  // schemaTemplate, nunca `drafts` (no invalida el cache de useValidation).
  pinSchema: () => {
    const { drafts, activeSheet, analysis } = get()
    const sheet = drafts[activeSheet]
    if (!sheet) return
    set({ schemaTemplate: templateFromDraft(sheet, analysis?.fileName) })
  },
  // Quitar la plantilla y, si hay un archivo cargado, revertir sus drafts a la
  // inferencia (si no, el export seguiría usando los tipos ya impuestos).
  clearSchema: () =>
    set((s) => ({ schemaTemplate: null, drafts: s.analysis ? draftsFromAnalysis(s.analysis) : s.drafts })),

  setColumnType: (sheet, col, type) =>
    set((s) => updateColumn(s, sheet, col, (c) => ({
      ...c,
      type,
      // al cambiar a decimal, asegurar opciones; nullable se respeta
      decimal: type === 'decimal' ? c.decimal ?? DEFAULT_DECIMAL : c.decimal,
    }))),
  setColumnNullable: (sheet, col, nullable) =>
    set((s) => updateColumn(s, sheet, col, (c) => ({ ...c, nullable }))),
  setSheetNullable: (sheet, nullable) =>
    set((s) => ({
      drafts: s.drafts.map((d, i) =>
        i === sheet ? { ...d, columns: d.columns.map((c) => ({ ...c, nullable })) } : d,
      ),
    })),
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
