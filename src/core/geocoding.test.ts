import { describe, expect, it } from 'vitest'
import { buildReverseUrl, buildSearchUrl, matchLanes, parseCoordinates, parseNominatim, parseReverse } from './geocoding'

describe('parseCoordinates', () => {
  it('lee pares con coma, espacio o punto y coma', () => {
    expect(parseCoordinates('-17.3935, -66.157')).toEqual({ latitude: -17.3935, longitude: -66.157 })
    expect(parseCoordinates('-17.3935 -66.157')).toEqual({ latitude: -17.3935, longitude: -66.157 })
    expect(parseCoordinates('-17.3935; -66.157')).toEqual({ latitude: -17.3935, longitude: -66.157 })
  })
  it('acepta hemisferios y coma decimal', () => {
    expect(parseCoordinates('17.3935 S, 66.157 W')).toEqual({ latitude: -17.3935, longitude: -66.157 })
    expect(parseCoordinates('-17,3935 -66,157')).toEqual({ latitude: -17.3935, longitude: -66.157 })
  })
  it('rechaza texto, números sueltos y valores fuera de rango', () => {
    expect(parseCoordinates('Av. Heroínas 123')).toBeNull()
    expect(parseCoordinates('17')).toBeNull()
    expect(parseCoordinates('95, 10')).toBeNull()
    expect(parseCoordinates('10, 200')).toBeNull()
  })
})

describe('buildSearchUrl', () => {
  it('se inclina hacia Cercado y por omisión busca en Bolivia', () => {
    const url = new URL(buildSearchUrl('  Heroínas  '))
    expect(url.searchParams.get('q')).toBe('Heroínas')
    expect(url.searchParams.get('countrycodes')).toBe('bo')
    expect(url.searchParams.get('viewbox')).toBe('-66.26,-17.32,-66.08,-17.47')
    expect(url.searchParams.get('bounded')).toBe('0')
    expect(url.searchParams.get('accept-language')).toBe('es')
  })
  it('puede buscar en todo el mundo', () => {
    expect(new URL(buildSearchUrl('Madrid', { worldwide: true })).searchParams.has('countrycodes')).toBe(false)
  })
  it('arma la consulta inversa', () => {
    const url = new URL(buildReverseUrl({ latitude: -17.39, longitude: -66.15 }))
    expect(url.pathname).toBe('/reverse')
    expect(url.searchParams.get('lat')).toBe('-17.39')
  })
})

describe('parseNominatim', () => {
  const heroinas = {
    lat: '-17.3938',
    lon: '-66.1566',
    display_name: 'Avenida Heroínas, Zona Central, Cochabamba, Cercado, Cochabamba, 0000, Bolivia',
    address: { road: 'Avenida Heroínas', suburb: 'Zona Central', city: 'Cochabamba' },
  }
  it('devuelve etiquetas cortas y descarta lo inválido o repetido', () => {
    const places = parseNominatim([heroinas, { ...heroinas }, { lat: 'x', lon: '1', display_name: 'roto' }, { lat: '95', lon: '1', display_name: 'fuera' }])
    expect(places).toHaveLength(1)
    expect(places[0].label).toBe('Avenida Heroínas, Zona Central')
    expect(places[0].latitude).toBeCloseTo(-17.3938)
    expect(places[0].source).toBe('osm')
  })
  it('usa el nombre del sitio cuando existe', () => {
    const [plaza] = parseNominatim([
      { lat: '-17.3936', lon: '-66.1571', name: 'Plaza 14 de Septiembre', display_name: 'Plaza 14 de Septiembre, Cochabamba', address: { square: 'Plaza 14 de Septiembre', city: 'Cochabamba' } },
    ])
    expect(plaza.label).toBe('Plaza 14 de Septiembre, Cochabamba')
  })
  it('responde vacío ante algo que no es una lista', () => {
    expect(parseNominatim(null)).toEqual([])
    expect(parseNominatim({ error: 'x' })).toEqual([])
  })
  it('lee la dirección de una consulta inversa', () => {
    expect(parseReverse(heroinas)).toBe('Avenida Heroínas, Zona Central')
    expect(parseReverse(null)).toBeNull()
  })
})

describe('matchLanes', () => {
  const lanes = [
    { name: 'Carril Av. Heroínas', address: 'Entre Ayacucho y Lanza', latitude: -17.39, longitude: -66.15 },
    { name: 'Carril Calle España', address: 'Esquina Colombia', latitude: -17.38, longitude: -66.16 },
  ]
  it('busca por nombre o dirección sin distinguir tildes ni mayúsculas', () => {
    expect(matchLanes('heroinas', lanes).map((p) => p.label)).toEqual(['Carril Av. Heroínas'])
    expect(matchLanes('ESPAÑA', lanes)[0].source).toBe('lane')
    expect(matchLanes('colombia', lanes)).toHaveLength(1)
  })
  it('no busca con una sola letra', () => {
    expect(matchLanes('a', lanes)).toEqual([])
  })
})
