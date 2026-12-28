import { defineConfig } from 'vite'

// GitHub Pages serves this fork from /paintfield/, so the build needs that base.
export default defineConfig({
  base: '/paintfield/',
})
