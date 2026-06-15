import { ParquetWriter } from 'hyparquet-writer'
import type { ColumnSpec, TypedValue } from './types'
import type { ColumnDraft } from './schema-draft'
import { DEFAULT_DECIMAL } from './schema-draft'
import type { InferenceConfig } from './config'
import { stringCell, type RawCell } from './raw-table'
import { castCell } from './cast'
import { buildSchema } from './parquet-schema'
import type { CompressionCodec, CompressorMap, ParquetSink } from './parquet-encode'

/**
 * Spec efectivo para streaming: como no conocemos toda la columna por adelantado,
 * derivamos type/nullable de la política:
 * - keepString → texto.
 * - coerceNull/keepString → nullable (pueden aparecer nulos por coerción).
 */
export function streamSpec(draft: ColumnDraft): ColumnSpec {
  const type = draft.onError === 'keepString' ? 'string' : draft.type
  const nullable = draft.onError === 'coerceNull' || draft.onError === 'keepString' ? true : draft.nullable
  return {
    name: draft.name,
    type,
    nullable,
    ...(type === 'decimal' ? { decimal: draft.decimal ?? DEFAULT_DECIMAL } : {}),
  }
}

/**
 * Codificador de Parquet por STREAMING: acumula valores tipados por columna y
 * vuelca un row group al `sink` cada `rowGroupSize` filas. La memoria queda
 * acotada a ~un row group (+ el buffer del sink). Agnóstico al sink: el worker
 * usa OPFS; los tests usan un handle en memoria.
 */
export class StreamingSheetEncoder {
  private readonly included: ColumnDraft[]
  private readonly specs: ColumnSpec[]
  private buffers: TypedValue[][]
  private bufferRows = 0
  private readonly pq: ParquetWriter
  private readonly rowGroupSize: number
  private readonly config: InferenceConfig
  totalRows = 0

  constructor(
    columns: ColumnDraft[],
    sink: ParquetSink,
    config: InferenceConfig,
    codec: CompressionCodec,
    compressors?: CompressorMap,
    rowGroupSize = 50_000,
  ) {
    this.config = config
    this.included = columns.filter((c) => c.included)
    if (this.included.length === 0) throw new Error('No hay columnas seleccionadas.')
    this.specs = this.included.map(streamSpec)
    this.rowGroupSize = rowGroupSize
    this.buffers = this.specs.map(() => [])
    this.pq = new ParquetWriter({
      writer: sink,
      schema: buildSchema(this.specs),
      codec,
      ...(compressors ? { compressors } : {}),
    })
  }

  /** Empuja una fila de strings crudos (de PapaParse / CSV). */
  pushStringRow(fields: string[]): void {
    for (let i = 0; i < this.included.length; i++) {
      const field = fields[this.included[i].index] ?? ''
      const out = castCell(stringCell(field), this.specs[i], this.config)
      this.buffers[i].push(out.status === 'value' ? out.value : null)
    }
    this.bufferRows++
    this.totalRows++
    if (this.bufferRows >= this.rowGroupSize) this.flushGroup()
  }

  /** Empuja una fila de celdas crudas ya tipadas (de SheetJS / XLSX). */
  pushRawRow(cells: RawCell[]): void {
    for (let i = 0; i < this.included.length; i++) {
      const cell = cells[this.included[i].index] ?? { kind: 'empty' as const, value: null }
      const out = castCell(cell, this.specs[i], this.config)
      this.buffers[i].push(out.status === 'value' ? out.value : null)
    }
    this.bufferRows++
    this.totalRows++
    if (this.bufferRows >= this.rowGroupSize) this.flushGroup()
  }

  private flushGroup(): void {
    if (this.bufferRows === 0) return
    const columnData = this.specs.map((s, i) => ({ name: s.name, data: this.buffers[i] }))
    this.pq.write({ columnData, rowGroupSize: this.bufferRows })
    this.buffers = this.specs.map(() => [])
    this.bufferRows = 0
  }

  finish(): void {
    this.flushGroup()
    this.pq.finish()
  }
}
