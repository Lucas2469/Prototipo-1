/** Pruebas de la lectura de cámaras guardadas y del comando del detector */

import { describe, expect, it } from 'vitest'
import { CAMERA_SOURCES, detectorCommand, displayStreamUrl, getCameraSource, inferConnectionType } from './cameraSources'

describe('fuentes admitidas', () => {
  it('solo cámaras IP, DVR/NVR y video de prueba: sin webcam ni celular', () => {
    expect(CAMERA_SOURCES.map((s) => s.type).sort()).toEqual(['file', 'ip', 'rtsp'])
  })

  it('cada tipo declara si se puede probar desde el navegador', () => {
    expect(getCameraSource('rtsp').browserPreview).toBe(false)
    expect(getCameraSource('ip').browserPreview).toBe(true)
  })
})

describe('lectura del flujo guardado', () => {
  it('deduce el tipo de las cámaras registradas antes del asistente', () => {
    expect(inferConnectionType('rtsp://10.20.0.13:554/live')).toBe('rtsp')
    expect(inferConnectionType('http://10.0.0.5/video')).toBe('ip')
    expect(inferConnectionType('parking_test.mp4')).toBe('file')
    expect(inferConnectionType('http://10.0.0.5/video', 'rtsp')).toBe('rtsp')
  })

  it('marca como retiradas las webcam y celulares antiguos sin romper la pantalla', () => {
    expect(inferConnectionType('device:0')).toBe('retired')
    expect(inferConnectionType('http://10.0.0.5:8080/video', 'phone')).toBe('retired')
    expect(getCameraSource('retired').label).toMatch(/retirada/i)
    expect(displayStreamUrl('device:1')).toMatch(/retirada/i)
  })

  it('oculta la clave de registros antiguos que la traían en la URL', () => {
    expect(displayStreamUrl('rtsp://admin:secreta@10.0.0.5/live')).not.toContain('secreta')
    expect(displayStreamUrl('rtsp://admin:secreta@10.0.0.5/live', 'admin')).not.toContain('secreta')
  })

  it('nunca muestra la contraseña en pantalla', () => {
    const shown = displayStreamUrl('rtsp://10.20.0.13:554/live', 'admin')
    expect(shown).toContain('admin')
    expect(shown).toContain('••••')
  })
})

describe('comando del detector', () => {
  it('nunca incluye usuario ni contraseña: el detector los lee de la PC con --camera-id', () => {
    const command = detectorCommand({
      streamUrl: 'rtsp://10.20.0.13:554/live',
      laneId: 'lane-001',
      cameraId: 'cam-002',
      username: 'admin',
      requiresPassword: true,
      modelWeights: 'yolo26n.pt',
    })
    expect(command).toContain('--source "rtsp://10.20.0.13:554/live"')
    expect(command).toContain('--camera-id cam-002')
    expect(command).toContain('--model yolo26n.pt')
    expect(command).not.toContain('admin')
    expect(command).not.toContain('@')
    expect(command).not.toContain('\n') // una sola línea para PowerShell
  })

  it('quita la clave de un registro antiguo antes de armar el comando', () => {
    const command = detectorCommand({ streamUrl: 'rtsp://admin:secreta@10.0.0.5/live', laneId: 'l', cameraId: 'c' })
    expect(command).toContain('--source "rtsp://10.0.0.5/live"')
    expect(command).not.toContain('secreta')
  })

  it('no arma un comando de webcam para una cámara antigua', () => {
    const command = detectorCommand({ streamUrl: 'device:0', laneId: 'lane-001', cameraId: 'cam-003' })
    expect(command).toContain('--source "<URL de la cámara>"')
  })

  it('incluye la tolerancia de ángulo solo cuando se pide', () => {
    const base = { streamUrl: 'rtsp://10.0.0.5/live', laneId: 'lane-001', cameraId: 'cam-003' }
    expect(detectorCommand(base)).not.toContain('--angle-tolerance')
    expect(detectorCommand({ ...base, angleToleranceDeg: 25 })).toContain('--angle-tolerance 25')
  })
})
