import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fuentes auto-hospedadas (CSP-safe; nada de Google Fonts por red).
import '@fontsource-variable/fraunces'
import '@fontsource-variable/geist-mono'
import '@fontsource-variable/hanken-grotesk'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
