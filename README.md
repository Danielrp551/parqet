# Parqet

**Parqet** — conversor de **Excel/CSV → Apache Parquet, 100 % en tu navegador**. Ningún byte del
archivo sale del dispositivo: no hay backend, no hay subida, no hay telemetría.

- 🔒 **Privacidad por diseño** — todo el procesamiento ocurre en el navegador. CSP
  estricta con `connect-src 'none'` (cero egreso de red).
- 📑 **Multi-hoja** — una pestaña por hoja de Excel; CSV es el caso de una sola hoja.
- 🧠 **Detección de tipos** por columna, con confianza y estados
  (OK / ambiguo / mixto / elegir tipo / vacía). La detección **sugiere**; tú decides.
- ✏️ **Edición de tipos** por columna con **vista previa de conversión en vivo**
  ("12 298 convierten · 12 → null").
- ⚠️ **Errores por celda** localizados (hoja → columna → celda) con remediación:
  convertir a null, mantener como texto, o bloquear.
- 📦 **Exportación selectiva** — elige qué hojas y columnas exportar; un `.parquet`
  por hoja o un único `.zip`.
- 🐘 **Archivos grandes** — CSV de hasta ~2 GB vía streaming a OPFS (memoria acotada).
- 📴 **Offline / PWA** — instalable y funciona sin conexión tras la primera carga
  (la prueba empírica de que no necesita la red).
- 🗜️ **Compresión** — ZSTD (por defecto, nivel ajustable), GZIP, Snappy o sin
  comprimir; el WASM de ZSTD se carga solo si lo eliges.

## Stack

- **Vite + React + TypeScript** (SPA estática).
- **hyparquet-writer** (escritura Parquet, JS puro) + **hyparquet** (lectura/validación).
- **SheetJS** (XLSX, modo denso) + **PapaParse** (CSV, streaming).
- **Comlink** (Web Worker) · **Zustand** (estado) · **Tailwind CSS v4**.
- **fflate** (empaquetado ZIP).

## Desarrollo

```bash
pnpm install
pnpm dev        # servidor de desarrollo
pnpm test       # tests unitarios de dominio (Vitest)
pnpm build      # build de producción (tsc -b && vite build)
pnpm lint       # ESLint
pnpm test:e2e   # e2e en navegador (Playwright; requiere `pnpm build` previo)
```

El e2e verifica el flujo real en Chromium headless contra el build de producción
(con la CSP estricta): cargar CSV → revisión de tipos → conversión a Parquet.

> Nota: SheetJS se instala desde el CDN oficial (`cdn.sheetjs.com`); el paquete
> `xlsx` de npm está congelado en una versión antigua con CVE.

## Arquitectura (resumen)

```
src/domain/    Lógica pura y testeada (sin React/DOM):
  parquet-schema · parquet-encode · cast · inference · validate · export · stream-export
src/workers/   Web Worker (Comlink): parseo + inferencia + conversión, fuera del hilo UI
  parsers/csv · parsers/xlsx · opfs-parquet-writer (sink de streaming a OPFS)
src/services/  Glue hilo-principal ↔ worker: workerClient · download · capabilities
src/state/     Store Zustand (análisis + drafts editables por hoja/columna)
src/components/ UI: Dropzone · SheetReview · SchemaGrid · TypeSelect · DataPreview · ExportPanel
src/i18n/      Bilingüe ES/EN
```

**Flujo de datos:** el `File` se pasa al worker (los bytes quedan en disco y se leen
perezosamente). El worker parsea una **muestra** (1000 filas) e infiere tipos para la
revisión. Al exportar, el worker **re-parsea el archivo completo** (la muestra no basta
para no perder datos), castea cada columna según el tipo y la política elegidos, y
codifica a Parquet. El buffer vuelve al hilo principal como *transferable* (copia cero)
y se descarga con `showSaveFilePicker` (Chromium) o un fallback de Blob.

Para CSV grandes (> 64 MB) el worker usa el **camino de streaming**: lee por chunks,
acumula columnas tipadas por row group y vuelca a un archivo Parquet en **OPFS** (disco
del navegador), manteniendo la memoria acotada.

## Garantía de no-egreso

1. Sin backend ni endpoints; sin analytics ni SDK de errores.
2. CSP estricta `connect-src 'none'` (inyectada en build y en `vercel.json`), que
   prohíbe `fetch`/`XHR`/`WebSocket` tanto en el hilo principal como en el worker.
3. El WASM (si se activa la vía opcional) se sirve desde el propio origen.

## Despliegue

Sitio estático. `pnpm build` genera `dist/`. En Vercel se publica como estático;
`vercel.json` aplica la CSP y cabeceras de seguridad. El procesamiento sigue siendo
100 % cliente: los archivos nunca se suben.

## Compresión

| Codec | Por defecto | WASM | CSP | Notas |
|---|---|---|---|---|
| **ZSTD** | ✅ (nivel 3, ajustable 3/9/19) | sí (lazy) | `wasm-unsafe-eval` solo en el worker | Mejor ratio/velocidad; lectores modernos (pyarrow, DuckDB, Spark, Polars, BigQuery, Athena) |
| **GZIP** | — | no (fflate) | estricta total | Alto ratio, universal, sin WASM |
| **Snappy** | — | no | estricta total | Máxima compatibilidad, más rápido |
| **Sin comprimir** | — | no | estricta total | Depuración |

Si el WASM de ZSTD no está disponible, se **degrada automáticamente a GZIP** (nunca a un archivo corrupto). `connect-src 'none'` (no-egreso) se mantiene en todos los casos; `wasm-unsafe-eval` solo habilita *ejecutar* WASM, no abrir red.

## Roadmap

- Preview virtualizado para hojas muy anchas; accesibilidad por teclado completa.
- Edición de precision/scale de decimales y formato de fecha/locale por columna.
- Brotli (opcional) solo si un consumidor lo exige (peor interop que ZSTD).

## Documentos de diseño

- `docs/PHASE-0-parquet-spike.md` — de-risking del camino de escritura de Parquet.
