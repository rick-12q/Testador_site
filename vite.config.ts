import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = 'http://127.0.0.1:3333';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': api, '/reports': api },
    // Cada teste grava arquivos em data/: sem isto o Vite recarregaria a página no meio do uso.
    watch: { ignored: ['**/data/**'] },
  },
});
