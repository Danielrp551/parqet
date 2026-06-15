import { gzipSync } from 'fflate'
import type { CompressionCodec, CompressorMap } from './parquet-encode'

/** Compresor ZSTD ya inicializado (síncrono): (bytes, nivel) → bytes. */
export type ZstdCompress = (bytes: Uint8Array, level: number) => Uint8Array

export interface CompressorOptions {
  /** Nivel ZSTD (1-19). Por defecto 3. */
  zstdLevel?: number
  /** Compresor ZSTD ya inicializado (lo inyecta el worker tras `init()`). */
  zstd?: ZstdCompress
}

export const DEFAULT_ZSTD_LEVEL = 3

/**
 * Construye el mapa `compressors` para hyparquet-writer. SÍNCRONO (el contrato
 * del writer exige compresores síncronos; el `init()` async de ZSTD ocurre antes,
 * en el worker). GZIP usa fflate (JS puro). SNAPPY/UNCOMPRESSED no necesitan
 * entrada (SNAPPY lo incluye el writer).
 *
 * Lanza si el codec elegido requiere compresor y no se proveyó: hyparquet-writer
 * caería a escribir SIN comprimir pero estampando el codec (archivo corrupto).
 */
export function buildCompressors(codec: CompressionCodec, opts: CompressorOptions = {}): CompressorMap {
  const map: CompressorMap = {
    // gzipSync = miembro gzip RFC1952 = codec GZIP de Parquet. mtime:0 → determinista.
    GZIP: (bytes) => gzipSync(bytes, { level: 6, mtime: 0 }),
  }

  if (opts.zstd) {
    const level = opts.zstdLevel ?? DEFAULT_ZSTD_LEVEL
    const zstd = opts.zstd
    map.ZSTD = (bytes) => zstd(bytes, level)
  }

  if (codec !== 'UNCOMPRESSED' && codec !== 'SNAPPY' && typeof map[codec] !== 'function') {
    throw new Error(`Codec "${codec}" sin compresor registrado: el archivo saldría corrupto.`)
  }
  return map
}

/** ¿El codec necesita WASM (ZSTD)? GZIP/SNAPPY/UNCOMPRESSED no. */
export function codecNeedsWasm(codec: CompressionCodec): boolean {
  return codec === 'ZSTD'
}
