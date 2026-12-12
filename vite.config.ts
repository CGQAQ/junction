import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist/ui',
    rolldownOptions: {
      onLog(level, log, handle) {
        // The entire React UI runs in the renderer, with no server components.
        if (log.code === 'MODULE_LEVEL_DIRECTIVE' && log.message.includes('use client')) return
        handle(level, log)
      },
    },
  },
})
