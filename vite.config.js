import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS no dev porque câmera e giroscópio só funcionam em contexto seguro no celular.
export default defineConfig({
  root: 'client',
  plugins: [basicSsl()],
  server: {
    host: true,
    port: 5173,
    proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } },
  },
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  resolve: { alias: { '@shared': new URL('./shared', import.meta.url).pathname } },
});
