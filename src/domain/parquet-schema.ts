import type { SchemaElement } from 'hyparquet'
import type { ColumnSpec, TargetType } from './types'

/**
 * Construye el `SchemaElement` de hyparquet para una columna a partir de su
 * `ColumnSpec`. Mapea nuestro `TargetType` al tipo físico + lógico de Parquet.
 *
 * Nota: ni DATE ni DECIMAL son "BasicType" de hyparquet-writer; se materializan
 * con un SchemaElement explícito (INT32+converted_type DATE; FIXED_LEN_BYTE_ARRAY
 * +converted_type DECIMAL). El writer aplica `unconvert()` automáticamente.
 */
export function schemaElementForColumn(spec: ColumnSpec): SchemaElement {
  const repetition_type = spec.nullable ? 'OPTIONAL' : 'REQUIRED'

  switch (spec.type) {
    case 'boolean':
      return { name: spec.name, type: 'BOOLEAN', repetition_type }
    case 'int32':
      return { name: spec.name, type: 'INT32', repetition_type }
    case 'int64':
      return { name: spec.name, type: 'INT64', repetition_type }
    case 'float64':
      return { name: spec.name, type: 'DOUBLE', repetition_type }
    case 'string':
      return { name: spec.name, type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type }
    case 'date':
      return { name: spec.name, type: 'INT32', converted_type: 'DATE', repetition_type }
    case 'timestamp':
      return {
        name: spec.name,
        type: 'INT64',
        converted_type: spec.timestampUnit === 'micros' ? 'TIMESTAMP_MICROS' : 'TIMESTAMP_MILLIS',
        repetition_type,
      }
    case 'decimal': {
      if (!spec.decimal) {
        throw new Error(`La columna decimal "${spec.name}" requiere { precision, scale }.`)
      }
      const { precision, scale } = spec.decimal
      if (!Number.isInteger(precision) || precision < 1) {
        throw new Error(`precision inválida para "${spec.name}": ${precision}`)
      }
      if (!Number.isInteger(scale) || scale < 0 || scale > precision) {
        throw new Error(`scale inválido para "${spec.name}": ${scale}`)
      }
      return {
        name: spec.name,
        type: 'FIXED_LEN_BYTE_ARRAY',
        type_length: decimalByteLength(precision),
        converted_type: 'DECIMAL',
        precision,
        scale,
        repetition_type,
      }
    }
    default: {
      // Exhaustividad: si se agrega un TargetType y se olvida aquí, falla el build.
      const _never: never = spec.type
      throw new Error(`TargetType no soportado: ${String(_never)}`)
    }
  }
}

/**
 * Construye el arreglo de schema Parquet completo (root + columnas), tal como lo
 * espera `ParquetWriter`/`parquetWrite` cuando se pasa `schema` explícito.
 */
export function buildSchema(specs: ColumnSpec[]): SchemaElement[] {
  if (specs.length === 0) throw new Error('Se requiere al menos una columna.')
  const names = new Set<string>()
  for (const s of specs) {
    if (names.has(s.name)) throw new Error(`Nombre de columna duplicado: "${s.name}"`)
    names.add(s.name)
  }
  return [{ name: 'root', num_children: specs.length }, ...specs.map(schemaElementForColumn)]
}

/**
 * Bytes mínimos de un FIXED_LEN_BYTE_ARRAY con signo (complemento a dos) capaz de
 * representar cualquier valor con `precision` dígitos: el menor `len` tal que
 * 2^(8*len-1) - 1 >= 10^precision - 1.
 */
export function decimalByteLength(precision: number): number {
  let len = 1
  while (2 ** (8 * len - 1) - 1 < 10 ** precision - 1) len++
  return len
}

/** Util para tests / introspección: tipo físico Parquet de un TargetType. */
export function physicalType(type: TargetType): string {
  return schemaElementForColumn({ name: '_', type, nullable: true, decimal: { precision: 18, scale: 2 } })
    .type as string
}
