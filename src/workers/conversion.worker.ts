import * as Comlink from 'comlink'
import { encodeParquetBuffer } from '../domain/parquet-encode'
import type { ColumnSpec, TypedValue } from '../domain/types'
import { parseFileToWorkbook, parseCsvFile, parseXlsxBuffer, isCsvLike } from './parsers'
import { analyzeWorkbook, type AnalyzedWorkbook } from '../domain/analysis'
import type { RawTable } from '../domain/raw-table'
import { exportSheet, type ExportPlan, type SheetExportResult } from '../domain/export'
import { DEFAULT_CONFIG } from '../domain/config'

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
    let fullSheets: RawTable[]
    if (isCsvLike(file)) {
      fullSheets = [await parseCsvFile(file, { maxRows: 0, sheetName: file.name })]
    } else {
      fullSheets = parseXlsxBuffer(await file.arrayBuffer(), { maxRows: 0 })
    }

    const results: SheetExportResult[] = []
    for (const sheetPlan of plan.sheets) {
      const table = fullSheets[sheetPlan.sheetIndex]
      if (!table) continue
      const result = exportSheet(table, sheetPlan.columns, DEFAULT_CONFIG, plan.codec)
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

Comlink.expose(api)
