import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from "path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

const projectDirectory = fileURLToPath(new URL('.', import.meta.url));
const securityHeaders = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export default defineConfig({
  // Pruebas desde otro equipo de la red (npm run dev:lan): https con un certificado
  // de prueba para que el navegador deje a la web hablar con el auxiliar de TECA.
  plugins: [react(), tailwindcss(), ...(process.env.TECA_LAN_HTTPS ? [basicSsl()] : [])],
  base: "/",
  server: {
    headers: securityHeaders,
    // Solo en desarrollo: con VITE_API_URL=/api la web y la API comparten origen,
    // lo que permite probar desde el móvil en la misma Wi-Fi (npm run dev:lan).
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        rewrite: (requestPath) => requestPath.replace(/^\/api/, ''),
      },
    },
  },
  preview: { headers: securityHeaders },
  resolve:{

    alias: {
      '@': path.resolve(projectDirectory, './src'),
    }
  }
})
