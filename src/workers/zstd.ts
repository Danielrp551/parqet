import type { ZstdCompress } from '../domain/compressors'

let ready: Promise<ZstdCompress> | null = null

/**
 * Carga e inicializa ZSTD-WASM UNA SOLA VEZ (perezosamente) y devuelve un
 * compresor SÍNCRONO. El `import()` dinámico hace que Vite separe el .wasm en su
 * propio chunk, que solo se descarga cuando el usuario elige el codec ZSTD.
 *
 * El `init()` (async) se hace aquí, fuera del compresor, para que la función
 * registrada en hyparquet-writer sea síncrona (su contrato lo exige).
 */
export function getZstdCompressor(): Promise<ZstdCompress> {
  if (!ready) {
    ready = import('@bokuweb/zstd-wasm').then(async (mod) => {
      await mod.init()
      return (bytes: Uint8Array, level: number): Uint8Array => mod.compress(bytes, level)
    })
  }
  return ready
}
