import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { visitTemplate } from './vite.visit.ts'

export default defineConfig({
  // Endereços relativos: o GitHub Pages publica dentro de uma pasta com o nome do repositório.
  base: './',
  plugins: [react(), visitTemplate()],
  // Só o worker da IA usa esta biblioteca. Descoberta no clique, ela recarregaria a página em desenvolvimento.
  optimizeDeps: { include: ['onnxruntime-web/wasm'] },
  // Os testes que arrumam muitas plantas levam uns 4 s aqui, e o servidor do GitHub é mais lento.
  test: { testTimeout: 30_000 },
})
