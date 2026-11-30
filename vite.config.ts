import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base matches the GitHub Pages subpath so all JS/CSS assets resolve under
// https://faisal-mz.github.io/rhcsa-forge/ (dev server is unaffected).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/rhcsa-forge/',
  server: { port: 5173 },
});
