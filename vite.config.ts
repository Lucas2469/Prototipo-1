import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { networkInterfaces } from 'node:os'
import { defineConfig, type Plugin } from 'vite'

/**
 * Solo en desarrollo: reenvía una cámara por URL a través de /camera-proxy?url=...
 * Los navegadores no dejan leer píxeles de imágenes de otro origen sin CORS, y casi
 * ninguna cámara IP lo envía; pasando por aquí la imagen llega "del mismo origen".
 */
function cameraProxy(): Plugin {
  return {
    name: 'camera-proxy',
    apply: 'serve',
    configureServer(server) {
      // IPs de esta computadora en la red local: el QR del celular las usa para armar su dirección sola
      server.middlewares.use('/__lan-info', (_req, res) => {
        const ips = Object.values(networkInterfaces())
          .flat()
          .filter((i) => i && i.family === 'IPv4' && !i.internal)
          .map((i) => i!.address)
          .filter((ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ ips }))
      })
      server.middlewares.use('/camera-proxy', async (req, res) => {
        const target = new URL(req.url ?? '', 'http://localhost').searchParams.get('url') ?? ''
        let url: URL
        try {
          url = new URL(target)
          if (!/^https?:$/.test(url.protocol)) throw new Error('protocolo')
        } catch {
          res.statusCode = 400
          res.end('URL no válida')
          return
        }
        const controller = new AbortController()
        res.on('close', () => controller.abort())
        try {
          // fetch no acepta usuario:clave dentro de la URL: se envían como cabecera Basic
          const headers: Record<string, string> = {}
          if (url.username) {
            headers.authorization = `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}`
            url.username = ''
            url.password = ''
          }
          const upstream = await fetch(url, { signal: controller.signal, redirect: 'follow', headers })
          res.statusCode = upstream.status
          const type = upstream.headers.get('content-type')
          if (type) res.setHeader('content-type', type)
          res.setHeader('cache-control', 'no-store')
          if (!upstream.body) return void res.end()
          const reader = upstream.body.getReader()
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            if (!res.write(value)) await new Promise((r) => res.once('drain', r))
          }
          res.end()
        } catch {
          if (!res.headersSent) res.statusCode = 502
          res.end()
        }
      })
    },
  }
}

export default defineConfig(() => {
  const plugins: Plugin[] = [react(), tailwindcss(), cameraProxy()] as Plugin[]
  return { plugins }
})
