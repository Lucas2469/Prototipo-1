import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { LaneCard } from '../components/LaneCard'
import { useLanes } from '../hooks/useLanes'
import { useLocation } from '../hooks/useLocation'
import { availability, distanceKm, sortByDistance, DEFAULT_LOCATION } from '../lib/geo'
import { MAP_HTML } from '../lib/mapHtml'
import { colors, radius, space, TARGET } from '../theme'

export function LanesScreen() {
  const { lanes, loading, demo, error } = useLanes()
  const { position, error: locError, retry, loading: locating } = useLocation()
  const [view, setView] = useState<'list' | 'map'>('list')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mapReady, setMapReady] = useState(false)
  const web = useRef<WebView>(null)

  const origin = position ?? null
  const sorted = useMemo(() => sortByDistance(lanes, origin ?? DEFAULT_LOCATION), [lanes, origin])

  // Envía los carriles (y tu posición) al mapa cada vez que cambian
  useEffect(() => {
    if (!mapReady) return
    const selected = lanes.find((l) => l.id === selectedId)
    const payload = {
      lanes: lanes.map((l) => ({ id: l.id, lat: l.latitude, lng: l.longitude, available: l.availableSpaces, level: availability(l) })),
      me: origin ? { lat: origin.latitude, lng: origin.longitude } : null,
      focus: selected ? { lat: selected.latitude, lng: selected.longitude } : null,
    }
    web.current?.injectJavaScript(`window.setData(${JSON.stringify(JSON.stringify(payload))}); true;`)
  }, [mapReady, lanes, origin, selectedId])

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as { type: string; id?: string }
      if (msg.type === 'ready') setMapReady(true)
      if (msg.type === 'select' && msg.id) setSelectedId(msg.id)
    } catch {
      /* mensaje ajeno */
    }
  }

  if (loading) return <ActivityIndicator style={{ flex: 1 }} color={colors.brand} accessibilityLabel="Cargando carriles" />

  return (
    <View style={styles.wrap}>
      {demo && <Text style={styles.banner}>Modo demostración: carriles de ejemplo (sin conexión a Firebase).</Text>}
      {error && <Text style={[styles.banner, { color: colors.danger }]}>{error}</Text>}
      {locError && (
        <Pressable onPress={retry} accessibilityRole="button" style={styles.locBanner}>
          <Text style={styles.locText}>{locError} Toca para reintentar.</Text>
        </Pressable>
      )}

      <View style={styles.tabs} accessibilityRole="tablist">
        {(['list', 'map'] as const).map((v) => (
          <Pressable
            key={v}
            onPress={() => setView(v)}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === v }}
            style={[styles.tab, view === v && styles.tabOn]}
          >
            <Text style={[styles.tabText, view === v && { color: colors.onBrand }]}>{v === 'list' ? 'Lista' : 'Mapa'}</Text>
          </Pressable>
        ))}
        <Pressable onPress={retry} accessibilityRole="button" accessibilityLabel="Actualizar mi ubicación" style={styles.locate}>
          <Text style={styles.tabText}>{locating ? '…' : 'Mi ubicación'}</Text>
        </Pressable>
      </View>

      {view === 'list' ? (
        <FlatList
          data={sorted}
          keyExtractor={(l) => l.id}
          contentContainerStyle={{ padding: space.lg, gap: space.md }}
          ListEmptyComponent={<Text style={styles.empty}>Todavía no hay carriles registrados.</Text>}
          renderItem={({ item }) => (
            <LaneCard
              lane={item}
              selected={item.id === selectedId}
              distance={origin ? distanceKm(origin, item) : undefined}
              onPress={() => {
                setSelectedId(item.id)
                setView('map')
              }}
            />
          )}
        />
      ) : (
        <WebView
          ref={web}
          originWhitelist={['*']}
          source={{ html: MAP_HTML }}
          onMessage={onMessage}
          javaScriptEnabled
          style={{ flex: 1, backgroundColor: colors.bg }}
          accessibilityLabel="Mapa de carriles"
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  banner: { color: colors.warning, fontSize: 12, paddingHorizontal: space.lg, paddingTop: space.sm },
  locBanner: { margin: space.lg, marginBottom: 0, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, minHeight: TARGET, justifyContent: 'center' },
  locText: { color: colors.text, fontSize: 13 },
  tabs: { flexDirection: 'row', gap: space.sm, padding: space.lg, paddingBottom: space.sm },
  tab: { minHeight: TARGET, paddingHorizontal: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.brand },
  tabText: { color: colors.text, fontWeight: '700' },
  locate: { marginLeft: 'auto', minHeight: TARGET, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: space.xl },
})
