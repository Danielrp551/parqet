import type { RawTable } from './raw-table'
import { EMPTY_CELL } from './raw-table'
import type { ColumnSpec, TypedValue } from './types'
import type { ColumnDraft, SheetDraft, SchemaTemplate } from './schema-draft'
import { DEFAULT_DECIMAL } from './schema-draft'
import type { AnalyzedWorkbook } from './analysis'
import type { InferenceConfig } from './config'
import { castColumn } from './validate'
import { castCell } from './cast'
import { forcedSpec } from './stream-export'
import { encodeParquetBuffer, type CompressionCodec, type CompressorMap } from './parquet-encode'

export interface SheetExportPlan {
  /** Índice de la hoja en el workbook completo. */
  sheetIndex: number
  sheetName: string
  /** Nombre de archivo de salida (ej. "orders.parquet"). */
  fileName: string
  /** Drafts de TODAS las columnas (se exportan solo las incluidas). */
  columns: ColumnDraft[]
  /** Filas de cabecera a saltar en el camino de streaming (CSV). */
  skipRows: number
  /**
   * Esquema forzado (Fase 2): cuando hay una plantilla fijada, el esquema Parquet
   * sale de aquí (no del casteo por archivo) → idéntico entre todos los archivos.
   * Alinea 1:1 con las columnas INCLUIDAS, en orden. Si falta, se deriva como antes.
   */
  forceSpecs?: ColumnSpec[]
}

export interface ExportPlan {
  sheets: SheetExportPlan[]
  codec: CompressionCodec
  /** Nivel ZSTD (solo aplica si codec === 'ZSTD'). */
  zstdLevel?: number
}

export interface SheetExportResult {
  sheetName: string
  fileName: string
  bytes: ArrayBuffer
  rowCount: number
  columnCount: number
}

/**
 * Castea las columnas incluidas de una hoja COMPLETA y la codifica a Parquet.
 * El spec se construye desde el resultado del casteo (effectiveType/effectiveNullable),
 * de modo que el esquema siempre coincide con los valores producidos
 * (p. ej. keepString → texto; coerceNull → auto-nullable).
 */
export function exportSheet(
  table: RawTable,
  columns: ColumnDraft[],
  config: InferenceConfig,
  codec: CompressionCodec,
  compressors?: CompressorMap,
  forceSpecs?: ColumnSpec[],
): SheetExportResult {
  const included = columns.filter((c) => c.included)
  if (included.length === 0) {
    throw new Error(`La hoja "${table.sheetName}" no tiene columnas seleccionadas.`)
  }
  const forced = forceSpecs && forceSpecs.length === included.length ? forceSpecs : undefined

  const specs: ColumnSpec[] = []
  const data: TypedValue[][] = []

  for (let i = 0; i < included.length; i++) {
    const col = included[i]
    const cells = table.rows.map((r) => r[col.index] ?? EMPTY_CELL)
    if (forced) {
      // Esquema fijado: castea cada celda al spec forzado (OPTIONAL) y, si no
      // casa, → null. El esquema escrito es exactamente `forced[i]`.
      const spec = forced[i]
      specs.push(spec)
      data.push(cells.map((cell) => {
        const out = castCell(cell, spec, config)
        return out.status === 'value' ? out.value : null
      }))
    } else {
      const cast = castColumn(cells, col, col.index, config)
      specs.push({
        name: col.name,
        type: cast.effectiveType,
        nullable: cast.effectiveNullable,
        ...(cast.effectiveType === 'decimal' ? { decimal: col.decimal ?? DEFAULT_DECIMAL } : {}),
      })
      data.push(cast.values)
    }
  }

  const bytes = encodeParquetBuffer({ specs, columns: data, codec, compressors })
  return {
    sheetName: table.sheetName,
    fileName: '', // lo asigna el llamador desde el plan
    bytes,
    rowCount: table.rowCount,
    columnCount: included.length,
  }
}

/**
 * Construye los `SheetExportPlan` de las hojas exportables (incluidas y con ≥1
 * columna incluida). Si hay `schemaTemplate`, añade `forceSpecs` (esquema
 * idéntico entre archivos). Compartido por el flujo de un archivo y el de lote.
 *
 * `baseName` (lote): nombra la salida por el archivo de ORIGEN —
 * `<base>.parquet`, o `<base>__<hoja>.parquet` si la fuente tiene varias hojas—
 * para que 50 archivos con hoja "Sheet1" no colisionen. Sin `baseName` (un
 * archivo): nombra por hoja, como siempre.
 */
export function buildSheetPlans(
  analysis: AnalyzedWorkbook,
  drafts: SheetDraft[],
  schemaTemplate: SchemaTemplate | null,
  used: Set<string>,
  baseName?: string,
): SheetExportPlan[] {
  const qualifying = drafts
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.included && d.columns.some((c) => c.included))
  const multi = qualifying.length > 1
  return qualifying.map(({ d, i }) => {
    const table = analysis.sheets[i].table
    const fileName = baseName
      ? sheetFileName(multi ? `${baseName}__${table.sheetName}` : baseName, used)
      : sheetFileName(table.sheetName, used)
    return {
      sheetIndex: i,
      sheetName: table.sheetName,
      fileName,
      columns: d.columns,
      skipRows: table.headerRowIndex >= 0 ? table.headerRowIndex + 1 : 0,
      ...(schemaTemplate ? { forceSpecs: d.columns.filter((c) => c.included).map(forcedSpec) } : {}),
    }
  })
}

/** Sanitiza un nombre de hoja a un nombre de archivo .parquet seguro. */
export function sheetFileName(sheetName: string, used: Set<string>): string {
  let base = sheetName
    .replace(/\.[^.]+$/, '') // quita extensión si la hubiera (CSV usa el nombre del archivo)
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
  if (!base) base = 'hoja'
  let name = `${base}.parquet`
  let i = 2
  while (used.has(name)) {
    name = `${base}_${i}.parquet`
    i++
  }
  used.add(name)
  return name
}
