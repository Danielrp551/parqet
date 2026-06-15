import { defineConfig, configDefaults } from 'vitest/config'

// Vitest corre los tests de dominio en Node; los e2e (Playwright) se excluyen.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
