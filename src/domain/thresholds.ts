/** Umbrales de tamaño para avisos y enrutado de procesamiento. */
export const SOFT_WARN_BYTES = 250 * 1024 * 1024 // 250 MB: aviso no bloqueante
export const HARD_WARN_BYTES = 1024 * 1024 * 1024 // 1 GB: recomendar Chromium con fuerza
/** A partir de aquí el CSV usa el camino de streaming en el worker. */
export const STREAMING_CSV_BYTES = 64 * 1024 * 1024 // 64 MB
