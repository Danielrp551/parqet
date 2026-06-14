/**
 * Modelo de dominio compartido (TS puro, sin React/DOM/worker).
 *
 * `TargetType` es el sistema de tipos que exponemos al usuario y que mapea de
 * forma 1:1 a tipos físicos/lógicos de Parquet (ver `parquet-schema.ts`).
 *
 * Contrato de VALOR ya casteado que espera el encoder por cada TargetType
 * (verificado contra el código fuente de hyparquet-writer 0.15.6):
 *
 *   | TargetType  | Parquet                              | Valor JS (o null)        |
 *   |-------------|--------------------------------------|--------------------------|
 *   | boolean     | BOOLEAN                              | boolean                  |
 *   | int32       | INT32                               | number  (entero)         |
 *   | int64       | INT64                               | bigint  (¡no number!)    |
 *   | float64     | DOUBLE                              | number                   |
 *   | decimal     | FIXED_LEN_BYTE_ARRAY + DECIMAL       | number  (sin escalar)    |
 *   | string      | BYTE_ARRAY (UTF8)                    | string                   |
 *   | date        | INT32 + DATE (días desde epoch)     | Date    (UTC)            |
 *   | timestamp   | INT64 + TIMESTAMP_MILLIS/MICROS     | Date                     |
 *
 * Regla dura (previene corrupción): `int64` SIEMPRE como `bigint`. La inferencia
 * por defecto de hyparquet-writer convierte enteros a INT32 y un id > 2^31 se
 * desbordaría en silencio. Por eso nunca dejamos que infiera: pasamos schema
 * explícito construido desde el `ColumnSpec` confirmado por el usuario.
 */
export type TargetType =
  | 'boolean'
  | 'int32'
  | 'int64'
  | 'float64'
  | 'decimal'
  | 'string'
  | 'date'
  | 'timestamp'

export interface DecimalOptions {
  /** Dígitos totales. */
  precision: number
  /** Dígitos a la derecha del punto decimal. */
  scale: number
}

export interface ColumnSpec {
  /** Nombre de la columna en el Parquet resultante. */
  name: string
  /** Tipo objetivo confirmado por el usuario (autoritativo para el casting). */
  type: TargetType
  /** Si la columna admite nulls (OPTIONAL) o no (REQUIRED). */
  nullable: boolean
  /** Requerido cuando `type === 'decimal'`. */
  decimal?: DecimalOptions
  /** Unidad para `type === 'timestamp'`. Por defecto 'millis'. */
  timestampUnit?: 'millis' | 'micros'
}

/** Valor ya casteado para una celda (lo que recibe el encoder). */
export type TypedValue = boolean | number | bigint | string | Date | null
