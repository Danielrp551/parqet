import type { ParsedWorkbook, RawTable } from './raw-table'
import type { ColumnProfile } from './inference'
import { inferSheet } from './inference'
import { DEFAULT_CONFIG, type InferenceConfig } from './config'

export interface AnalyzedSheet {
  table: RawTable
  profiles: ColumnProfile[]
}

export interface AnalyzedWorkbook {
  fileName: string
  source: 'csv' | 'xlsx'
  sheets: AnalyzedSheet[]
  warnings: string[]
}

/** Parseo + inferencia: enriquece cada hoja con los perfiles de columna. */
export function analyzeWorkbook(
  wb: ParsedWorkbook,
  config: InferenceConfig = DEFAULT_CONFIG,
): AnalyzedWorkbook {
  return {
    fileName: wb.fileName,
    source: wb.source,
    warnings: wb.warnings,
    sheets: wb.sheets.map((table: RawTable) => ({ table, profiles: inferSheet(table, config) })),
  }
}
