import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { apiBaseUrl } from './lib/api'

// Wake the Render backend as soon as the site loads, so the first real request isn't a cold start.
fetch(`${apiBaseUrl}/ping`).catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
