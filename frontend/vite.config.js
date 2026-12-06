import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    allowedHosts: [
      'https://example.com',
      '.ngrok-free.app', // Leading dot allows all subdomains
    ],
  },
})
