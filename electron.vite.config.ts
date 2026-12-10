import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'

const rendererHost = '127.0.0.1'
const rendererPort = 5173
const rendererOrigin = `http://${rendererHost}:${rendererPort}`
const cspPlaceholder = '__MOTIONFORGE_CSP__'

function contentSecurityPolicyPlugin(isDevelopment: boolean): Plugin {
  return {
    name: 'motionforge-content-security-policy',
    transformIndexHtml(html) {
      const csp = [
        "default-src 'self'",
        `script-src 'self'${isDevelopment ? " 'unsafe-eval'" : ''}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        isDevelopment
          ? `connect-src 'self' ${rendererOrigin} ws://${rendererHost}:${rendererPort}`
          : "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')

      if (!html.includes(cspPlaceholder)) {
        throw new Error('The renderer HTML is missing its CSP placeholder.')
      }

      return html.replace(cspPlaceholder, csp)
    },
  }
}

export default defineConfig(({ command }) => ({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/main/index.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/preload/index.ts'),
        },
        output: {
          format: 'cjs',
        },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'frontend'),
    plugins: [react(), contentSecurityPolicyPlugin(command === 'serve')],
    server: {
      host: rendererHost,
      port: rendererPort,
      strictPort: true,
    },
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'frontend/index.html'),
      },
    },
  },
}))
