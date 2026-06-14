# Fase 0 — Spike de escritura de Parquet (de-risking)

> Estado: **COMPLETADA y VERIFICADA** (2026-06-14). 7/7 tests verdes, `tsc -b` limpio.

## Objetivo

Eliminar el mayor riesgo técnico del proyecto **antes** de construir UI: probar que
podemos escribir Apache Parquet **100% en el navegador**, con control total de tipos
y por **streaming** (memoria acotada) para soportar archivos de hasta ~2 GB.

## Decisión de motor

- **Escritura:** `hyparquet-writer` 0.15.6 (JS puro, ~182 KB, sin WASM).
- **Lectura/validación:** `hyparquet` 1.26.0.
- **Descartado:** DuckDB-WASM (payload de muchos MB) y Apache Arrow JS solo (no escribe Parquet).
- **Vía opcional (futuro):** `parquet-wasm` para ZSTD/Brotli/decimal128 (carga perezosa).

## Hallazgos verificados en el código fuente de la librería

1. **Streaming real disponible.** `ParquetWriter` (clase de bajo nivel) acepta un
   `writer` (sink) y su `write({ columnData, rowGroupSize })` vuelca cada row group;
   `finish()` cierra el footer. Los offsets del footer usan `writer.offset` (absoluto),
   por lo que un sink puede vaciar a disco y **resetear `index`** sin corromper nada.
   → Patrón idéntico al `fileWriter` de Node que trae la propia librería.

2. **Nuestro sink OPFS** (`src/workers/opfs-parquet-writer.ts`) replica ese patrón
   contra un `FileSystemSyncAccessHandle` (síncrono, solo en Web Worker). El test lo
   ejercita con un handle falso en memoria y `chunkSize` de 64 bytes (muchos flush):
   **produce bytes idénticos** al camino en memoria y hace round-trip correcto.

3. **Contrato de valores** (lo que el encoder espera ya casteado), verificado en
   `unconvert.js` / `plain.js`:
   - `int64` → **`BigInt`** (pasar `number` **lanza** `expected bigint value`).
   - `int32` → `number` en rango; fuera de rango **lanza** `expected int32 value`.
     → El overflow **NO es silencioso** en 0.15.6 (corrige el supuesto previo).
   - `decimal` → `number` (sin escalar); el motor multiplica por 10^scale.
   - `date` → `Date` (se guarda como días INT32 + `converted_type: DATE`).
   - `timestamp` → `Date` (INT64 + `TIMESTAMP_MILLIS`/`MICROS`).
   - `string` → `string` (BYTE_ARRAY + UTF8).
   - `DATE` y `DECIMAL` **no** son "BasicType": requieren `SchemaElement` explícito
     (lo construimos en `parquet-schema.ts`).

4. **Compresión:** solo `SNAPPY` y `UNCOMPRESSED` son nativos. ZSTD/GZIP requieren
   `hyparquet-compressors` o `parquet-wasm`.

## Regla dura del proyecto

Nunca dejamos que la librería **infiera** tipos: construimos el `schema` desde el
`ColumnSpec` confirmado por el usuario (`buildSchema`). Esto garantiza control total
y evita sorpresas (p. ej. ids grandes que tronarían como INT32).

## Qué hay en el repo (Fase 0)

```
src/domain/types.ts            # TargetType, ColumnSpec, contrato de valores
src/domain/parquet-schema.ts   # ColumnSpec -> SchemaElement de Parquet
src/domain/parquet-encode.ts   # encodeParquetBuffer / encodeParquetToSink (+ ParquetSink)
src/workers/opfs-parquet-writer.ts  # sink de streaming a OPFS (browser)
tests/phase0-parquet.test.ts   # round-trip + streaming byte-idéntico + guards
```

Comandos: `pnpm test` · `pnpm exec tsc -b`

## Siguiente

Fase 1: shell de la app + Web Worker (Comlink) + CSP estricta (`connect-src 'none'`) +
service worker (offline) + store Zustand. Luego Fase 2: parseo CSV (PapaParse) y XLSX (SheetJS).
