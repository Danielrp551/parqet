import * as Comlink from 'comlink'
import { encodeParquetBuffer } from '../domain/parquet-encode'
import type { ColumnSpec, TypedValue } from '../domain/types'
import { parseFileToWorkbook, parseCsvFile, parseXlsxBuffer, isCsvLike, streamCsvFile } from './parsers'
import { analyzeWorkbook, type AnalyzedWorkbook } from '../domain/analysis'
import type { RawTable } from '../domain/raw-table'
import { exportSheet, type ExportPlan, type SheetExportResult, type SheetExportPlan } from '../domain/export'
import { DEFAULT_CONFIG } from '../domain/config'
import { StreamingSheetEncoder } from '../domain/stream-export'
import { createOpfsParquetSink, type SyncAccessHandleLike } from './opfs-parquet-writer'
import { buildCompressors, codecNeedsWasm } from '../domain/compressors'
import type { CompressionCodec, CompressorMap } from '../domain/parquet-encode'
import { getZstdCompressor } from './zstd'

/** Umbral para usar el camino de streaming (CSV grandes). */
const LARGE_CSV_BYTES = 64 * 1024 * 1024

/**
 * API del worker de conversión. Todo el trabajo pesado (parseo, inferencia,
 * codificación) vive aquí para no bloquear la UI. Crecerá con `convert(plan)`
 * en fases siguientes.
 */
const api = {
  ping(): 'pong' {
    return 'pong'
  },

  /**
   * Parsea el archivo y lo analiza: una RawTable por hoja (muestra acotada) +
   * perfiles de tipo inferidos por columna. El `File` viaja por structured-clone
   * (barato: los bytes quedan en disco y se leen perezosamente).
   */
  async analyze(file: File): Promise<AnalyzedWorkbook> {
    const wb = await parseFileToWorkbook(file)
    return analyzeWorkbook(wb)
  },

  /**
   * Convierte a Parquet según el plan. RE-PARSEA EL ARCHIVO COMPLETO (no la
   * muestra), castea las columnas incluidas de cada hoja seleccionada y
   * devuelve un Parquet por hoja como bytes transferibles (copia cero).
   */
  async convert(file: File, plan: ExportPlan): Promise<SheetExportResult[]> {
    // Resolver codec + compresores (ZSTD inicializa WASM lazy; si falla, GZIP).
    const { codec, compressors } = await resolveCompressors(plan.codec, plan.zstdLevel)

    // CSV grande + OPFS disponible → streaming (memoria acotada).
    if (isCsvLike(file) && file.size > LARGE_CSV_BYTES && opfsAvailable() && plan.sheets[0]) {
      const result = await convertCsvStreaming(file, plan.sheets[0], codec, compressors)
      return Comlink.transfer([result], [result.bytes])
    }

    let fullSheets: RawTable[]
    if (isCsvLike(file)) {
      fullSheets = [await parseCsvFile(file, { maxRows: 0, sheetName: file.name })]
    } else {
      fullSheets = await parseXlsxBuffer(await file.arrayBuffer(), { maxRows: 0 })
    }

    const results: SheetExportResult[] = []
    for (const sheetPlan of plan.sheets) {
      const table = fullSheets[sheetPlan.sheetIndex]
      if (!table) continue
      const result = exportSheet(table, sheetPlan.columns, DEFAULT_CONFIG, codec, compressors)
      result.fileName = sheetPlan.fileName
      result.sheetName = sheetPlan.sheetName
      results.push(result)
    }

    return Comlink.transfer(
      results,
      results.map((r) => r.bytes),
    )
  },

  /**
   * Genera un Parquet de prueba con todos los TargetType y lo devuelve como
   * bytes transferibles (copia cero). Sirve para verificar el camino completo
   * worker → encode → descarga en el navegador.
   */
  convertDemo(rowCount = 1000): ArrayBuffer {
    const specs: ColumnSpec[] = [
      { name: 'id', type: 'int64', nullable: false },
      { name: 'flag', type: 'boolean', nullable: true },
      { name: 'amount', type: 'float64', nullable: true },
      { name: 'price', type: 'decimal', nullable: true, decimal: { precision: 12, scale: 2 } },
      { name: 'label', type: 'string', nullable: true },
      { name: 'day', type: 'date', nullable: false },
      { name: 'created_at', type: 'timestamp', nullable: false },
    ]

    const id: TypedValue[] = []
    const flag: TypedValue[] = []
    const amount: TypedValue[] = []
    const price: TypedValue[] = []
    const label: TypedValue[] = []
    const day: TypedValue[] = []
    const createdAt: TypedValue[] = []

    const baseDay = Date.UTC(2026, 0, 1)
    const baseTs = Date.UTC(2026, 0, 1, 9, 0, 0)
    for (let i = 0; i < rowCount; i++) {
      id.push(5_000_000_000n + BigInt(i))
      flag.push(i % 7 === 0 ? null : i % 2 === 0)
      amount.push(i % 11 === 0 ? null : i * 1.5 - 100.25)
      price.push(i % 13 === 0 ? null : Math.round(i * 3.07 * 100) / 100)
      label.push(i % 5 === 0 ? null : `fila-${i}`)
      day.push(new Date(baseDay + i * 86_400_000))
      createdAt.push(new Date(baseTs + i * 1000))
    }

    const buffer = encodeParquetBuffer({
      specs,
      columns: [id, flag, amount, price, label, day, createdAt],
    })
    return Comlink.transfer(buffer, [buffer])
  },
}

export type ConversionApi = typeof api

function opfsAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!(navigator as Navigator & { storage?: { getDirectory?: unknown } }).storage?.getDirectory &&
    typeof FileSystemFileHandle !== 'undefined' &&
    'createSyncAccessHandle' in FileSystemFileHandle.prototype
  )
}

interface SyncReadHandle extends SyncAccessHandleLike {
  read(buffer: ArrayBufferView, options?: { at?: number }): number
}

/**
 * Resuelve el codec efectivo y su mapa de compresores. ZSTD inicializa su WASM
 * de forma perezosa; si falla (WASM bloqueado/navegador viejo) degrada a GZIP
 * (alto ratio, JS puro) en vez de producir un archivo corrupto o fallar.
 */
async function resolveCompressors(
  codec: CompressionCodec,
  zstdLevel?: number,
): Promise<{ codec: CompressionCodec; compressors: CompressorMap }> {
  if (codecNeedsWasm(codec)) {
    try {
      const zstd = await getZstdCompressor()
      return { codec, compressors: buildCompressors(codec, { zstd, zstdLevel }) }
    } catch (err) {
      console.warn('[convert] ZSTD no disponible, se degrada a GZIP:', err)
      return { codec: 'GZIP', compressors: buildCompressors('GZIP') }
    }
  }
  return { codec, compressors: buildCompressors(codec) }
}

/**
 * Convierte un CSV grande por STREAMING a un archivo Parquet en OPFS y devuelve
 * sus bytes. La entrada se lee por chunks (PapaParse) y la salida se vuelca por
 * row group al OPFS: la memoria queda acotada. El Parquet resultante (comprimido)
 * suele caber en memoria para la descarga.
 */
async function convertCsvStreaming(
  file: File,
  sheetPlan: SheetExportPlan,
  codec: CompressionCodec,
  compressors: CompressorMap,
): Promise<SheetExportResult> {
  const root = await (navigator as unknown as {
    storage: { getDirectory(): Promise<FileSystemDirectoryHandle> }
  }).storage.getDirectory()
  const tmpName = `pq-studio-${Date.now()}.parquet`
  const fileHandle = await root.getFileHandle(tmpName, { create: true })
  const handle = (await (
    fileHandle as FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncReadHandle> }
  ).createSyncAccessHandle()) as SyncReadHandle

  try {
    handle.truncate(0)
    const sink = createOpfsParquetSink(handle)
    const encoder = new StreamingSheetEncoder(sheetPlan.columns, sink, DEFAULT_CONFIG, codec, compressors)

    let rowIndex = 0
    const skip = sheetPlan.skipRows
    await streamCsvFile(file, (fields) => {
      if (rowIndex++ < skip) return
      encoder.pushStringRow(fields)
    })
    encoder.finish()
    handle.flush()

    const size = handle.getSize()
    const view = new Uint8Array(size)
    handle.read(view, { at: 0 })
    handle.close()
    await root.removeEntry(tmpName).catch(() => {})

    return {
      sheetName: sheetPlan.sheetName,
      fileName: sheetPlan.fileName,
      bytes: view.buffer,
      rowCount: encoder.totalRows,
      columnCount: sheetPlan.columns.filter((c) => c.included).length,
    }
  } catch (err) {
    try {
      handle.close()
    } catch {
      /* noop */
    }
    await root.removeEntry(tmpName).catch(() => {})
    throw err
  }
}

Comlink.expose(api)
