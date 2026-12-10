import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const cspPlaceholder = '__MOTIONFORGE_CSP__'
const projectRoot = dirname(fileURLToPath(import.meta.url))
const packageJson = JSON.parse(
  readFileSync(resolve(projectRoot, 'package.json'), 'utf-8'),
) as { version?: string }

function contentSecurityPolicyPlugin(isDevelopment: boolean): Plugin {
  return {
    name: 'motionforge-content-security-policy',
    transformIndexHtml(html) {
      if (!html.includes(cspPlaceholder)) {
        return html
      }

      const csp = [
        "default-src 'self'",
        `script-src 'self'${isDevelopment ? " 'unsafe-inline' 'unsafe-eval'" : ''}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        isDevelopment ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')

      return html.replace(cspPlaceholder, csp)
    },
  }
}

export default defineConfig(({ command }) => ({
  root: resolve(projectRoot, 'frontend'),
  plugins: [react(), contentSecurityPolicyPlugin(command === 'serve')],
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version ?? '0.1.0'),
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    outDir: resolve(projectRoot, 'dist'),
    emptyOutDir: true,
  },
}))
