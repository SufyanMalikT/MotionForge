import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './style.css'

if (typeof window.motionForge === 'undefined') {
  window.motionForge = {
    getAppVersion: async () =>
      typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0',
  }
}

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('The renderer root element was not found.')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
