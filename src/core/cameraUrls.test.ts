import { describe, expect, it } from 'vitest'
import { buildLocalCameraUrl, isStillUrl, isValidHost, splitCredentials } from './cameraUrls'

describe('cameraUrls', () => {
  it('arma la URL MJPEG de una cámara de red (sin presets de celular)', () => {
    expect(buildLocalCameraUrl({ presetId: 'axis', host: '192.168.1.20' })).toEqual({ url: 'http://192.168.1.20/axis-cgi/mjpg/video.cgi', still: false })
    expect(buildLocalCameraUrl({ presetId: 'ipwebcam-video', host: '192.168.1.20' })).toBeNull()
  })
  it('incluye usuario y clave codificados', () => {
    const r = buildLocalCameraUrl({ presetId: 'hikvision', host: '10.0.0.5', user: 'admin', pass: 'p@ss' })
    expect(r?.url).toBe('http://admin:p%40ss@10.0.0.5/ISAPI/Streaming/channels/101/picture')
    expect(r?.still).toBe(true)
  })
  it('reolink lleva las credenciales en la consulta', () => {
    expect(buildLocalCameraUrl({ presetId: 'reolink', host: 'cam.local', user: 'a', pass: 'b' })?.url).toContain('user=a&password=b')
  })
  it('rechaza hosts inválidos', () => {
    expect(isValidHost('http://x')).toBe(false)
    expect(isValidHost('192.168.0.9')).toBe(true)
    expect(buildLocalCameraUrl({ presetId: 'axis', host: 'a b' })).toBeNull()
  })
  it('detecta fotos fijas', () => {
    expect(isStillUrl('https://x/a.jpg?a=1')).toBe(true)
    expect(isStillUrl('http://x/video')).toBe(false)
  })
  it('separa credenciales', () => {
    const r = splitCredentials('http://u:p@1.2.3.4/x')
    expect(r.url).toBe('http://1.2.3.4/x')
    expect(r.authorization).toBe('Basic ' + btoa('u:p'))
    expect(splitCredentials('http://1.2.3.4/x').authorization).toBeUndefined()
  })
})

import { maskCredentials } from './cameraUrls'
describe('maskCredentials', () => {
  it('oculta claves en la URL y en la consulta', () => {
    expect(maskCredentials('http://u:p@1.2.3.4/x')).toBe('http://***@1.2.3.4/x')
    expect(maskCredentials('http://h/a?user=u&password=secreto&x=1')).toBe('http://h/a?user=u&password=***&x=1')
    expect(maskCredentials('http://h/a')).toBe('http://h/a')
  })
})

import { containsCredentials, stripCredentials } from './cameraUrls'
describe('credenciales fuera de la base', () => {
  it('enmascara también URLs codificadas del asistente', () => {
    const agent = 'http://127.0.0.1:8765/mjpeg?src=rtsp%3A%2F%2Fadmin%3Aclave%40192.168.1.64%2Flive'
    const shown = maskCredentials(agent)
    expect(shown).not.toContain('clave')
    expect(shown).toContain('***@192.168.1.64')
    expect(maskCredentials('http://127.0.0.1:8765/fetch?t=abc123&src=x')).not.toContain('abc123')
  })

  it('quita usuario, clave y tokens antes de guardar', () => {
    expect(stripCredentials('rtsp://admin:clave@192.168.1.64:554/live?token=x&channel=1')).toBe('rtsp://192.168.1.64:554/live?channel=1')
    expect(stripCredentials('no es url')).toBe('')
  })

  it('detecta credenciales en claro, codificadas o enmascaradas', () => {
    expect(containsCredentials('rtsp://admin:clave@10.0.0.5/live')).toBe(true)
    expect(containsCredentials('rtsp://***@10.0.0.5/live')).toBe(true)
    expect(containsCredentials('http://h/x?src=rtsp%3A%2F%2Fu%3Ap%4010.0.0.5')).toBe(true)
    expect(containsCredentials('http://h/snap.jpg?password=1')).toBe(true)
    expect(containsCredentials('rtsp://10.0.0.5/Streaming/Channels/101')).toBe(false)
    expect(containsCredentials('http://10.0.0.5/cgi-bin/api.cgi?cmd=Snap&channel=0')).toBe(false)
  })
})
