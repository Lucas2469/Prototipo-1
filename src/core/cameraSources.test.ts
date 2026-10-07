/** Pruebas del armado y la validación de las conexiones de cámara */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PATHS,
  DEFAULT_PORTS,
  EMPTY_DRAFT,
  buildStreamUrl,
  detectorCommand,
  displayStreamUrl,
  getCameraSource,
  inferConnectionType,
  isDeviceStream,
  parseDeviceIndex,
  validateCameraSource,
  type CameraSourceDraft,
} from './cameraSources'

function draft(overrides: Partial<CameraSourceDraft>): CameraSourceDraft {
  return { ...EMPTY_DRAFT, ...overrides }
}

describe('armado de la URL del flujo', () => {
  it('la webcam guarda su índice', () => {
    expect(buildStreamUrl(draft({ connectionType: 'device', deviceIndex: '1' }))).toBe('device:1')
  })

  it('el teléfono arma una URL http con puerto y ruta', () => {
    const url = buildStreamUrl(
      draft({ connectionType: 'phone', host: '192.168.1.35', port: '8080', path: '/video' }),
    )
    expect(url).toBe('http://192.168.1.35:8080/video')
  })

  it('omite el puerto 80 por ser el predeterminado', () => {
    const url = buildStreamUrl(
      draft({ connectionType: 'ip', host: '192.168.1.50', port: '80', path: 'mjpg/video.mjpg' }),
    )
    expect(url).toBe('http://192.168.1.50/mjpg/video.mjpg')
  })

  it('respeta una URL completa pegada en el campo de dirección', () => {
    const url = buildStreamUrl(
      draft({ connectionType: 'ip', host: 'https://camara.ejemplo.bo/live.jpg', port: '80' }),
    )
    expect(url).toBe('https://camara.ejemplo.bo/live.jpg')
  })

  it('arma el RTSP de un DVR', () => {
    const url = buildStreamUrl(
      draft({
        connectionType: 'rtsp',
        host: '10.20.0.13',
        port: '554',
        path: '/Streaming/Channels/101',
      }),
    )
    expect(url).toBe('rtsp://10.20.0.13:554/Streaming/Channels/101')
  })
})

describe('validación', () => {
  it('exige la dirección de una cámara de red', () => {
    expect(validateCameraSource(draft({ connectionType: 'ip' }))).toMatch(/dirección/i)
  })

  it('rechaza un puerto que no es número', () => {
    const error = validateCameraSource(draft({ connectionType: 'ip', host: '10.0.0.5', port: 'ocho' }))
    expect(error).toMatch(/puerto/i)
  })

  it('acepta una cámara IP bien formada', () => {
    expect(
      validateCameraSource(draft({ connectionType: 'ip', host: '10.0.0.5', port: '80' })),
    ).toBeNull()
  })

  it('el archivo debe ser un video', () => {
    expect(validateCameraSource(draft({ connectionType: 'file', filePath: 'datos.csv' }))).toMatch(
      /video/i,
    )
    expect(
      validateCameraSource(draft({ connectionType: 'file', filePath: 'parking_test.mp4' })),
    ).toBeNull()
  })

  it('el índice de la webcam debe ser un número', () => {
    expect(validateCameraSource(draft({ connectionType: 'device', deviceIndex: 'a' }))).not.toBeNull()
    expect(validateCameraSource(draft({ connectionType: 'device', deviceIndex: '2' }))).toBeNull()
  })
})

describe('lectura del flujo guardado', () => {
  it('reconoce las cámaras locales, incluidas las del formato antiguo', () => {
    expect(isDeviceStream('device')).toBe(true)
    expect(isDeviceStream('device:2')).toBe(true)
    expect(isDeviceStream('rtsp://10.0.0.5/live')).toBe(false)
    expect(parseDeviceIndex('device')).toBe(0)
    expect(parseDeviceIndex('device:2')).toBe(2)
  })

  it('deduce el tipo de las cámaras registradas antes del asistente', () => {
    expect(inferConnectionType('device')).toBe('device')
    expect(inferConnectionType('rtsp://10.20.0.13:554/live')).toBe('rtsp')
    expect(inferConnectionType('http://10.0.0.5/video')).toBe('ip')
    expect(inferConnectionType('parking_test.mp4')).toBe('file')
    // Lo declarado manda sobre la deducción
    expect(inferConnectionType('http://10.0.0.5/video', 'phone')).toBe('phone')
  })

  it('nunca muestra la contraseña en pantalla', () => {
    const shown = displayStreamUrl('rtsp://10.20.0.13:554/live', 'admin')
    expect(shown).toContain('admin')
    expect(shown).not.toContain('secreta')
    expect(shown).toContain('••••')
  })
})

describe('comando del detector', () => {
  it('usa el índice numérico con una webcam', () => {
    const command = detectorCommand({
      streamUrl: 'device:1',
      laneId: 'lane-001',
      cameraId: 'cam-001',
      modelWeights: 'yolov8n.pt',
    })
    expect(command).toContain('--source 1')
    expect(command).toContain('--model yolov8n.pt')
  })

  it('deja un marcador en lugar de la contraseña', () => {
    const command = detectorCommand({
      streamUrl: 'rtsp://10.20.0.13:554/live',
      laneId: 'lane-001',
      cameraId: 'cam-002',
      username: 'admin',
      requiresPassword: true,
    })
    expect(command).toContain('admin:CONTRASEÑA@10.20.0.13')
  })

  it('incluye la tolerancia de ángulo solo cuando se pide', () => {
    const base = { streamUrl: 'device:0', laneId: 'lane-001', cameraId: 'cam-003' }
    expect(detectorCommand(base)).not.toContain('--angle-tolerance')
    expect(detectorCommand({ ...base, angleToleranceDeg: 25 })).toContain('--angle-tolerance 25')
  })
})

describe('catálogo de conexiones', () => {
  it('cada tipo declara si se puede probar desde el navegador', () => {
    expect(getCameraSource('rtsp').browserPreview).toBe(false)
    expect(getCameraSource('ip').browserPreview).toBe(true)
  })

  it('tiene puerto y ruta sugeridos para las conexiones de red', () => {
    expect(DEFAULT_PORTS.rtsp).toBe('554')
    expect(DEFAULT_PATHS.phone).toBe('/video')
  })
})
