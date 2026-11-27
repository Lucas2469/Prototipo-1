import { describe, expect, it } from 'vitest'
import { buildRtspUrl, candidatePaths, CAMERA_BRANDS, guessBrand, hasEmbeddedCredentials, isValidCameraHost } from './cameraBrands'

describe('marcas de cámaras', () => {
  it('cada marca tiene al menos una ruta RTSP que empieza con /', () => {
    for (const brand of CAMERA_BRANDS) {
      expect(brand.rtspPaths.length).toBeGreaterThan(0)
      expect(brand.rtspPaths.every((p) => p.startsWith('/'))).toBe(true)
    }
  })

  it('prueba primero las rutas de la marca elegida y no repite', () => {
    const paths = candidatePaths('dahua')
    expect(paths[0]).toBe('/cam/realmonitor?channel=1&subtype=0')
    expect(new Set(paths).size).toBe(paths.length)
    expect(paths).toContain('/Streaming/Channels/101')
  })

  it('arma la URL sin credenciales y omite el puerto 554', () => {
    expect(buildRtspUrl('192.168.1.64', 554, '/Streaming/Channels/101')).toBe('rtsp://192.168.1.64/Streaming/Channels/101')
    expect(buildRtspUrl('192.168.1.64', '8554', 'stream1')).toBe('rtsp://192.168.1.64:8554/stream1')
  })

  it('reconoce marcas en el nombre que da la búsqueda', () => {
    expect(guessBrand('Hikvision (192.168.1.64)')).toBe('hikvision')
    expect(guessBrand('Cámara de seguridad (192.168.1.70)')).toBe('generic')
  })

  it('detecta credenciales incrustadas y valida la IP', () => {
    expect(hasEmbeddedCredentials('rtsp://admin:1234@192.168.1.64/x')).toBe(true)
    expect(hasEmbeddedCredentials('rtsp://192.168.1.64/x')).toBe(false)
    expect(isValidCameraHost('192.168.1.64')).toBe(true)
    expect(isValidCameraHost('rtsp://192.168.1.64')).toBe(false)
  })
})
