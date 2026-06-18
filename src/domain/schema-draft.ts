import type { TargetType, DecimalOptions, ColumnSpec } from './types'
import type { ColumnProfile } from './inference'
import type { AnalyzedWorkbook } from './analysis'

/** Qué hacer con las celdas que no se pueden castear al tipo elegido. */
export type OnErrorPolicy = 'coerceNull' | 'keepString' | 'abort'

/** Estado editable por el usuario de una columna (fuente de verdad del export). */
export interface ColumnDraft {
  name: string
  index: number
  type: TargetType
  nullable: boolean
  decimal?: DecimalOptions
  included: boolean
  /** Política ante celdas no parseables. Por defecto 'coerceNull'. */
  onError: OnErrorPolicy
}

export interface SheetDraft {
  included: boolean
  columns: ColumnDraft[]
}

export const DEFAULT_DECIMAL: DecimalOptions = { precision: 18, scale: 2 }

export function draftFromProfile(p: ColumnProfile): ColumnDraft {
  return {
    name: p.name,
    index: p.index,
    type: p.suggestedType,
    nullable: p.nullable,
    decimal: p.decimal,
    included: true,
    onError: 'coerceNull',
  }
}

export function draftsFromAnalysis(a: AnalyzedWorkbook): SheetDraft[] {
  return a.sheets.map((s) => ({
    included: true,
    columns: s.profiles.map(draftFromProfile),
  }))
}

export function draftToSpec(d: ColumnDraft): ColumnSpec {
  return {
    name: d.name,
    type: d.type,
    nullable: d.nullable,
    ...(d.type === 'decimal' ? { decimal: d.decimal ?? DEFAULT_DECIMAL } : {}),
  }
}

/** Columnas incluidas de una hoja como ColumnSpec[] (lo que se exporta). */
export function effectiveSpecs(sheet: SheetDraft): ColumnSpec[] {
  return sheet.columns.filter((c) => c.included).map(draftToSpec)
}

// --- Plantilla de esquema (reutilizar tipos entre archivos) -------------------
//
// Caso de uso: muchos archivos con las MISMAS columnas (nombre/orden/cantidad)
// cuyos tipos inferidos varían por archivo. El usuario "fija" la configuración de
// un archivo de referencia y se reaplica a los siguientes por NOMBRE de columna,
// para que todos los Parquet salgan con el mismo esquema sin reconfigurar.

/**
 * Campos "fijables" de una columna = el ESQUEMA (tipo) que se reaplica entre
 * archivos. Excluye `index` (posicional) y `included`: la inclusión es una
 * decisión por archivo, no parte del esquema; reaplicarla podría DROPEAR en
 * silencio una columna con datos en otro archivo.
 */
export type ColumnTemplate = Pick<ColumnDraft, 'name' | 'type' | 'nullable' | 'decimal' | 'onError'>

/** Esquema fijado: solo metadatos (nombres + tipos), nunca datos de celdas. */
export interface SchemaTemplate {
  columns: ColumnTemplate[]
  /** Nombre del archivo de referencia, solo para mostrar en la UI. */
  sourceFileName?: string
}

/** Resultado de cotejar una plantilla contra las columnas de un archivo nuevo. */
export interface SchemaMatch {
  /** Columnas del archivo que existen en la plantilla (por nombre). */
  matched: string[]
  /** En la plantilla pero ausentes en el archivo. */
  missing: string[]
  /** En el archivo pero no en la plantilla (usarán su tipo inferido). */
  extra: string[]
  /** `true` si las columnas coincidentes aparecen en el mismo orden relativo. */
  sameOrder: boolean
  /** Coincidentes donde el tipo fijado PODRÍA perder datos (heurístico de muestra). */
  lossy: string[]
}

/** Normaliza el nombre para casar columnas (tolerante a espacios al borde). */
const normName = (s: string): string => s.trim()

/** Índice nombre-normalizado → plantilla de columna (primero gana ante homónimos). */
function templateByName(tpl: SchemaTemplate): Map<string, ColumnTemplate> {
  const byName = new Map<string, ColumnTemplate>()
  for (const c of tpl.columns) {
    const k = normName(c.name)
    if (!byName.has(k)) byName.set(k, c)
  }
  return byName
}

/** Captura el esquema de una hoja ya editada como plantilla reutilizable. */
export function templateFromDraft(sheet: SheetDraft, sourceFileName?: string): SchemaTemplate {
  return {
    columns: sheet.columns.map((c) => ({
      name: c.name,
      type: c.type,
      nullable: c.nullable,
      onError: c.onError,
      ...(c.type === 'decimal' && c.decimal ? { decimal: c.decimal } : {}),
    })),
    ...(sourceFileName ? { sourceFileName } : {}),
  }
}

/**
 * Reaplica una plantilla a los drafts inferidos, casando por NOMBRE de columna.
 * Sobrescribe `type/decimal/onError` y CONSERVA SIEMPRE `name`, `index` e
 * `included` del DESTINO (el `index` es posicional y se usa para leer la celda
 * física al exportar; `included` es una decisión por archivo). Para `nullable`
 * usa el MÁXIMO (`t.nullable || col.nullable`): nunca fuerza REQUIRED en una
 * columna que en este archivo tiene nulos (evita un export bloqueado/ inválido).
 * Es PURO/INMUTABLE: no muta `drafts` ni reordena/agrega/quita columnas. Las
 * columnas sin coincidencia quedan con su inferencia. Nota: se aplica a TODAS
 * las hojas por nombre (mapa plano nombre→tipo).
 */
export function applyTemplate(drafts: SheetDraft[], tpl: SchemaTemplate): SheetDraft[] {
  const byName = templateByName(tpl)
  return drafts.map((sheet) => ({
    ...sheet,
    columns: sheet.columns.map((col) => {
      const t = byName.get(normName(col.name))
      if (!t) return col
      return {
        ...col, // conserva name, index e included del DESTINO
        type: t.type,
        nullable: t.nullable || col.nullable,
        onError: t.onError,
        decimal: t.type === 'decimal' ? (t.decimal ?? DEFAULT_DECIMAL) : undefined,
      }
    }),
  }))
}

/** Coteja una plantilla contra los perfiles inferidos de una hoja (para avisos). */
export function matchTemplate(profiles: ColumnProfile[], tpl: SchemaTemplate): SchemaMatch {
  const tplByName = templateByName(tpl)
  const tplNames = [...tplByName.keys()]
  const tplSet = new Set(tplNames)
  const fileSet = new Set(profiles.map((p) => normName(p.name)))

  const matched: string[] = []
  const lossy: string[] = []
  for (const p of profiles) {
    const t = tplByName.get(normName(p.name))
    if (!t) continue
    matched.push(p.name)
    if (isLossy(p, t)) lossy.push(p.name)
  }
  const missing = tpl.columns.filter((c) => !fileSet.has(normName(c.name))).map((c) => c.name)
  const extra = profiles.filter((p) => !tplSet.has(normName(p.name))).map((p) => p.name)

  // Orden relativo de las columnas coincidentes (deduplicado a ambos lados).
  const fileOrder = [...new Set(profiles.map((p) => normName(p.name)).filter((n) => tplSet.has(n)))]
  const tplOrder = tplNames.filter((n) => fileSet.has(n))
  const sameOrder = fileOrder.length === tplOrder.length && fileOrder.every((n, i) => n === tplOrder[i])

  return { matched, missing, extra, sameOrder, lossy }
}

/**
 * Heurística de pérdida basada en la MUESTRA: el tipo fijado es "lossy" si alguna
 * celda no-nula de la muestra no es compatible con él (`coverage < 1`). `string`
 * acepta todo; `decimal` usa `float64` como proxy (la cobertura no mide magnitud,
 * así que un desbordamiento de precisión NO se detecta — es una pista, no garantía).
 */
function isLossy(p: ColumnProfile, t: ColumnTemplate): boolean {
  if (t.type === 'string') return false
  const key: TargetType = t.type === 'decimal' ? 'float64' : t.type
  const cov = p.coverage[key]
  if (cov === undefined) return false
  return cov < 1
}
