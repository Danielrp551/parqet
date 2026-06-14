/** Parámetros ajustables de inferencia y casting (centralizados). */
export interface InferenceConfig {
  /** Umbral de cobertura para aceptar un tipo específico como ganador. */
  mixedThreshold: number
  /** Diferencia máxima de cobertura para considerar dos familias "ambiguas". */
  ambiguityDelta: number
  /** Cobertura mínima para considerar un tipo secundario presente. */
  minSecondary: number
  /** Fracción de nulos por encima de la cual una columna sin señal es "undetected". */
  sparseNullFraction: number
  /** Tokens que se interpretan como null. */
  nullTokens: string[]
  /** Tokens (en minúscula) que se interpretan como verdadero al inferir. */
  trueTokensInfer: string[]
  /** Idem falso al inferir. */
  falseTokensInfer: string[]
  /** Tokens verdaderos aceptados al castear (incluye 1). */
  trueTokensCast: string[]
  /** Tokens falsos aceptados al castear (incluye 0). */
  falseTokensCast: string[]
  /** Separador decimal del locale. */
  decimalSep: '.' | ','
  /** Separador de miles del locale ('' = ninguno). */
  thousandsSep: ',' | '.' | ' ' | ''
  /** Orden de fechas con barras/guiones cuando es ambiguo. */
  dateOrder: 'dmy' | 'mdy'
  /** Cabeceras que fuerzan tipo texto (códigos: zip, sku, id, teléfono…). */
  codeHeaderRegex: RegExp
  /** Cabeceras que sugieren decimal en vez de float (moneda). */
  currencyHeaderRegex: RegExp
}

export const DEFAULT_CONFIG: InferenceConfig = {
  mixedThreshold: 0.95,
  ambiguityDelta: 0.1,
  minSecondary: 0.1,
  sparseNullFraction: 0.9,
  nullTokens: ['', 'na', 'n/a', 'null', 'nil', 'none', 'nan', '-', '#n/a', '#na'],
  trueTokensInfer: ['true', 'yes', 'sí', 'si', 'verdadero'],
  falseTokensInfer: ['false', 'no', 'falso'],
  trueTokensCast: ['true', 'yes', 'sí', 'si', 'verdadero', 't', 'y', '1'],
  falseTokensCast: ['false', 'no', 'falso', 'f', 'n', '0'],
  decimalSep: '.',
  thousandsSep: ',',
  dateOrder: 'dmy',
  codeHeaderRegex: /\b(zip|postal|c[óo]digo|code|sku|id|tel[ée]fono|phone|ssn|ein|cuenta|account|tracking|dni|ruc)\b/i,
  currencyHeaderRegex: /\b(precio|price|monto|amount|costo|cost|total|salario|salary|usd|eur|pen|balance|saldo|fee|importe)\b/i,
}

export function isNullToken(s: string, config: InferenceConfig): boolean {
  return config.nullTokens.includes(s.trim().toLowerCase())
}
