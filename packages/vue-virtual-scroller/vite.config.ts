import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'VueVirtualScroller',
      fileName: 'vue-virtual-scroller',
      formats: ['es'],
    },
    rollupOptions: {
      external: ['vue', 'vue-observe-visibility', 'vue-resize', 'mitt'],
      output: {
        globals: {
          vue: 'Vue',
        },
      },
    },
    target: 'esnext',
    minify: false,
  },
})
