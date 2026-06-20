import * as Comlink from 'comlink'
import { encodeParquetBuffer } from '../domain/parquet-encode'
import type { ColumnSpec, TypedValue } from '../domain/types'
import {
  parseFileToWorkbook,
  parseCsvFile,
  parseXlsxBuffer,
  isCsvLike,
  streamCsvFile,
  openXlsx,
  openXlsxStreaming,
  readXlsxSampleStreaming,
  shouldStreamXlsx,
} from './parsers'
import { analyzeWorkbook, type AnalyzedWorkbook } from '../domain/analysis'
import type { RawTable } from '../domain/raw-table'
import { exportSheet, type ExportPlan, type SheetExportResult, type SheetExportPlan } from '../domain/export'
import { DEFAULT_CONFIG } from '../domain/config'
import { StreamingSheetEncoder } from '../domain/stream-export'
import { createOpfsParquetSink, type SyncAccessHandleLike } from './opfs-parquet-writer'
import { buildCompressors, codecNeedsWasm } from '../domain/compressors'
import type { CompressionCodec, CompressorMap } from '../domain/parquet-encode'
import { getZstdCompressor } from './zstd'

/** Progreso de conversión. `reading` = parseando el Excel (bloqueante, sin filas aún). */
export type ProgressFn = (info: { sheet: string; rows: number; phase?: 'reading' | 'writing' }) => void

/** Umbral para usar el camino de streaming (archivos grandes). Aplica a CSV y XLSX. */
const LARGE_CSV_BYTES = 32 * 1024 * 1024
/** Cada cuántas filas se reporta progreso (evita saturar el postMessage). */
const PROGRESS_EVERY = 20_000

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
  async convert(file: File, plan: ExportPlan, onProgress?: ProgressFn): Promise<SheetExportResult[]> {
    // Resolver codec + compresores (ZSTD inicializa WASM lazy; si falla, GZIP).
    const { codec, compressors } = await resolveCompressors(plan.codec, plan.zstdLevel)
    const opfs = opfsAvailable()

    // CSV: streaming si es grande (por bytes del archivo) y hay OPFS; si no, memoria.
    if (isCsvLike(file)) {
      if (opfs && file.size > LARGE_CSV_BYTES && plan.sheets[0]) {
        const result = await convertCsvStreaming(file, plan.sheets[0], codec, compressors, onProgress)
        return Comlink.transfer([result], [result.bytes])
      }
      const sheet = await parseCsvFile(file, { maxRows: 0, sheetName: file.name })
      const results = exportInMemory([sheet], plan, codec, compressors, onProgress)
      return Comlink.transfer(
        results,
        results.map((r) => r.bytes),
      )
    }

    // XLSX/XLSB: decidir por el tamaño DESCOMPRIMIDO de la hoja. Un .xlsx comprimido
    // chico (p. ej. 25 MB) puede traer una hoja de 200 MB que en SheetJS se come la
    // RAM; esos casos van por streaming aunque el archivo sea < LARGE_CSV_BYTES.
    const ab = await file.arrayBuffer()
    const u8 = new Uint8Array(ab)
    const bigSheet = shouldStreamXlsx(file, u8)

    if (opfs && (bigSheet || file.size > LARGE_CSV_BYTES)) {
      const results = await convertXlsxStreaming(ab, plan.sheets, codec, compressors, onProgress, bigSheet)
      return Comlink.transfer(
        results,
        results.map((r) => r.bytes),
      )
    }

    // En memoria. Si la hoja es grande pero NO hay OPFS, usa el lector por streaming
    // (lectura acotada) en vez de SheetJS; si es chica, SheetJS (mejor inferencia).
    const fullSheets: RawTable[] = bigSheet
      ? readXlsxSampleStreaming(u8, { maxRows: 0 })
      : await parseXlsxBuffer(ab, { maxRows: 0 })
    const results = exportInMemory(fullSheets, plan, codec, compressors, onProgress)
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
/** Promesa con timeout: si no resuelve a tiempo, rechaza (para no colgarse). */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${label} timeout`)), ms)),
  ])
}

async function resolveCompressors(
  codec: CompressionCodec,
  zstdLevel?: number,
): Promise<{ codec: CompressionCodec; compressors: CompressorMap }> {
  if (codecNeedsWasm(codec)) {
    try {
      // Timeout: si el WASM de ZSTD no carga (p. ej. CSP/red), degradar en vez de colgar.
      const zstd = await withTimeout(getZstdCompressor(), 15_000, 'ZSTD init')
      return { codec, compressors: buildCompressors(codec, { zstd, zstdLevel }) }
    } catch (err) {
      console.warn('[convert] ZSTD no disponible, se degrada a GZIP:', err)
      return { codec: 'GZIP', compressors: buildCompressors('GZIP') }
    }
  }
  return { codec, compressors: buildCompressors(codec) }
}

/**
 * Codifica a Parquet por STREAMING hacia un archivo OPFS y devuelve sus bytes.
 * Crea el sink + encoder, ejecuta `produce` (que empuja filas al encoder),
 * finaliza, lee el resultado y limpia. La salida se vuelca por row group: la
 * memoria queda acotada. El llamador empuja desde CSV (chunks) o XLSX (filas).
 */
async function encodeToOpfs(
  sheetPlan: SheetExportPlan,
  codec: CompressionCodec,
  compressors: CompressorMap,
  produce: (encoder: StreamingSheetEncoder) => void | Promise<void>,
): Promise<SheetExportResult> {
  const root = await (
    navigator as unknown as { storage: { getDirectory(): Promise<FileSystemDirectoryHandle> } }
  ).storage.getDirectory()
  const tmpName = `pq-studio-${Date.now()}-${sheetPlan.sheetIndex}.parquet`
  const fileHandle = await root.getFileHandle(tmpName, { create: true })
  const handle = (await (
    fileHandle as FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncReadHandle> }
  ).createSyncAccessHandle()) as SyncReadHandle

  try {
    handle.truncate(0)
    const sink = createOpfsParquetSink(handle)
    const encoder = new StreamingSheetEncoder(
      sheetPlan.columns,
      sink,
      DEFAULT_CONFIG,
      codec,
      compressors,
      50_000,
      sheetPlan.forceSpecs,
    )
    await produce(encoder)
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

/** CSV grande → Parquet por streaming (lee por chunks con PapaParse). */
async function convertCsvStreaming(
  file: File,
  sheetPlan: SheetExportPlan,
  codec: CompressionCodec,
  compressors: CompressorMap,
  onProgress?: ProgressFn,
): Promise<SheetExportResult> {
  return encodeToOpfs(sheetPlan, codec, compressors, async (encoder) => {
    let rowIndex = 0
    const skip = sheetPlan.skipRows
    await streamCsvFile(file, (fields) => {
      if (rowIndex++ < skip) return
      encoder.pushStringRow(fields)
      if (encoder.totalRows % PROGRESS_EVERY === 0) {
        onProgress?.({ sheet: sheetPlan.sheetName, rows: encoder.totalRows })
      }
    })
    onProgress?.({ sheet: sheetPlan.sheetName, rows: encoder.totalRows })
  })
}

/** Exporta hojas ya parseadas EN MEMORIA (archivos chicos): una RawTable por hoja. */
function exportInMemory(
  fullSheets: RawTable[],
  plan: ExportPlan,
  codec: CompressionCodec,
  compressors: CompressorMap,
  onProgress?: ProgressFn,
): SheetExportResult[] {
  const results: SheetExportResult[] = []
  for (const sheetPlan of plan.sheets) {
    const table = fullSheets[sheetPlan.sheetIndex]
    if (!table) continue
    const result = exportSheet(table, sheetPlan.columns, DEFAULT_CONFIG, codec, compressors, sheetPlan.forceSpecs)
    result.fileName = sheetPlan.fileName
    result.sheetName = sheetPlan.sheetName
    onProgress?.({ sheet: result.sheetName, rows: result.rowCount })
    results.push(result)
  }
  return results
}

/**
 * XLSX grande → Parquet por streaming hacia OPFS. Vuelca cada hoja incluida fila
 * por fila (sin construir una RawTable completa), evitando duplicar millones de
 * celdas en memoria. `useStreamingReader` (ya calculado por el llamador) elige el
 * lector por streaming (hojas grandes) o SheetJS (resto).
 */
async function convertXlsxStreaming(
  buf: ArrayBuffer,
  sheetPlans: SheetExportPlan[],
  codec: CompressionCodec,
  compressors: CompressorMap,
  onProgress: ProgressFn | undefined,
  useStreamingReader: boolean,
): Promise<SheetExportResult[]> {
  // Avisar la fase de lectura: la apertura del Excel es bloqueante (no emite filas).
  onProgress?.({ sheet: sheetPlans[0]?.sheetName ?? '', rows: 0, phase: 'reading' })
  const reader = useStreamingReader
    ? openXlsxStreaming(new Uint8Array(buf))
    : await openXlsx(
        buf,
        sheetPlans.map((s) => s.sheetName),
      )

  const results: SheetExportResult[] = []
  for (const sheetPlan of sheetPlans) {
    const sheetIndex = reader.sheetNames.indexOf(sheetPlan.sheetName)
    const result = await encodeToOpfs(sheetPlan, codec, compressors, (encoder) => {
      reader.streamSheet(sheetIndex >= 0 ? sheetIndex : sheetPlan.sheetIndex, (cells) => {
        encoder.pushRawRow(cells)
        if (encoder.totalRows % PROGRESS_EVERY === 0) {
          onProgress?.({ sheet: sheetPlan.sheetName, rows: encoder.totalRows, phase: 'writing' })
        }
      })
      onProgress?.({ sheet: sheetPlan.sheetName, rows: encoder.totalRows, phase: 'writing' })
    })
    results.push(result)
  }
  return results
}

Comlink.expose(api)
