import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { visitTemplate } from './vite.visit.ts'

export default defineConfig({
  plugins: [react(), visitTemplate()],
})
