import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Firebase SDK is inherently large; suppress the warning
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          // Split heavy vendor deps into separate cacheable chunks
          'vendor-firebase': [
            'firebase/app',
            'firebase/auth',
            'firebase/firestore',
          ],
          'vendor-react': [
            'react',
            'react-dom',
            'react-router-dom',
          ],
        },
      },
    },
  },
  esbuild: {
    // Strip debug logs from production builds (keeps console.error for real issues)
    drop: process.env.NODE_ENV === 'production' ? ['console', 'debugger'] : [],
  },
})
