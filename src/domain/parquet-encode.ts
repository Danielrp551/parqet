import { ParquetWriter, parquetWriteBuffer } from 'hyparquet-writer'
import type { ColumnSpec, TypedValue } from './types'
import { buildSchema } from './parquet-schema'

/**
 * Sink incremental que consume `ParquetWriter`. Estructuralmente compatible con
 * el `ByteWriter` de hyparquet-writer (y con nuestro writer OPFS de streaming).
 */
export interface ParquetSink {
  buffer: ArrayBuffer
  view: DataView
  appendUint8(v: number): void
  appendUint32(v: number): void
  appendInt32(v: number): void
  appendInt64(v: bigint): void
  appendFloat32(v: number): void
  appendFloat64(v: number): void
  appendBytes(v: Uint8Array): void
  appendBuffer(v: ArrayBuffer): void
  appendVarInt(v: number): void
  appendVarBigInt(v: bigint): void
  appendZigZag(v: number | bigint): void
  ensure(size: number): void
  offset: number
  getBuffer(): ArrayBuffer
  getBytes(): Uint8Array
  flush?(): void | Promise<void>
  finish(): void | Promise<void>
}

export type CompressionCodec = 'ZSTD' | 'GZIP' | 'SNAPPY' | 'UNCOMPRESSED'

/** Mapa de compresores que consume hyparquet-writer: codec → (bytes)→bytes (síncrono). */
export type CompressorMap = Record<string, (bytes: Uint8Array) => Uint8Array>

export interface EncodeInput {
  specs: ColumnSpec[]
  /** `columns[i]` es el arreglo de valores ya casteados para `specs[i]`. */
  columns: TypedValue[][]
  /**
   * Filas por row group. Un array permite el primer grupo pequeño (latencia) y
   * los siguientes grandes (throughput). Por defecto [1000, 100000].
   */
  rowGroupSize?: number | number[]
  codec?: CompressionCodec
  /**
   * Compresores por codec. SNAPPY/UNCOMPRESSED no lo requieren; GZIP/ZSTD sí.
   * Si falta el compresor del codec elegido, hyparquet-writer escribiría SIN
   * comprimir pero estampando el codec → archivo corrupto; por eso validamos.
   */
  compressors?: CompressorMap
}

/** Lanza si el codec necesita un compresor que no está en el mapa (anti-corrupción). */
function assertCompressorAvailable(codec: CompressionCodec, compressors?: CompressorMap): void {
  if (codec === 'SNAPPY' || codec === 'UNCOMPRESSED') return
  if (!compressors || typeof compressors[codec] !== 'function') {
    throw new Error(`Codec "${codec}" sin compresor registrado: el archivo saldría corrupto.`)
  }
}

function toColumnData(specs: ColumnSpec[], columns: TypedValue[][]) {
  if (specs.length !== columns.length) {
    throw new Error(`specs (${specs.length}) y columns (${columns.length}) deben tener la misma longitud.`)
  }
  const rowCount = columns[0]?.length ?? 0
  for (let i = 0; i < columns.length; i++) {
    if (columns[i].length !== rowCount) {
      throw new Error(`Todas las columnas deben tener ${rowCount} filas; "${specs[i].name}" tiene ${columns[i].length}.`)
    }
  }
  return specs.map((s, i) => ({ name: s.name, data: columns[i] }))
}

/**
 * Codifica a Parquet en memoria y devuelve un `ArrayBuffer`. Apto para archivos
 * chicos/medianos (mantiene todo el resultado en RAM). Para archivos grandes
 * (objetivo 2 GB) usar `encodeParquetToSink` con un sink OPFS.
 */
export function encodeParquetBuffer(input: EncodeInput): ArrayBuffer {
  const { specs, columns, rowGroupSize, codec = 'SNAPPY', compressors } = input
  assertCompressorAvailable(codec, compressors)
  return parquetWriteBuffer({
    columnData: toColumnData(specs, columns),
    schema: buildSchema(specs),
    codec,
    ...(compressors ? { compressors } : {}),
    ...(rowGroupSize !== undefined ? { rowGroupSize } : {}),
  })
}

/**
 * Codifica a Parquet escribiendo de forma INCREMENTAL a un sink provisto
 * (OPFS, archivo, etc.). El encoder vuelca cada row group al sink, de modo que
 * la memoria queda acotada a ~un row group + el buffer del sink: este es el
 * camino para archivos grandes. Devuelve una Promise si el sink hace I/O async.
 */
export function encodeParquetToSink(sink: ParquetSink, input: EncodeInput): void | Promise<void> {
  const { specs, columns, rowGroupSize = [1000, 100000], codec = 'SNAPPY', compressors } = input
  assertCompressorAvailable(codec, compressors)
  const pq = new ParquetWriter({
    writer: sink,
    schema: buildSchema(specs),
    codec,
    ...(compressors ? { compressors } : {}),
  })
  const pending = pq.write({ columnData: toColumnData(specs, columns), rowGroupSize })
  return pending ? pending.then(() => pq.finish()) : pq.finish()
}
