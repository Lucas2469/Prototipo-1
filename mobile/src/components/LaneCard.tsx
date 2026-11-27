import { Pressable, StyleSheet, Text, View } from 'react-native'
import { availability, formatDistance } from '../lib/geo'
import { colors, radius, space, TARGET } from '../theme'
import type { Lane } from '../types'

const LEVEL = {
  high: { label: 'Disponible', color: colors.success },
  low: { label: 'Pocos espacios', color: colors.warning },
  full: { label: 'Lleno', color: colors.danger },
  unavailable: { label: 'No disponible', color: colors.textMuted },
} as const

export function LaneCard({ lane, distance, selected, onPress }: { lane: Lane; distance?: number; selected?: boolean; onPress: () => void }) {
  const level = LEVEL[availability(lane)]
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${lane.name}, ${level.label}, ${lane.availableSpaces} de ${lane.totalSpaces} espacios libres${distance != null ? `, a ${formatDistance(distance)}` : ''}`}
      style={({ pressed }) => [styles.card, selected && styles.selected, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.count, { borderColor: level.color }]}>
        <Text style={[styles.countNum, { color: level.color }]}>{lane.availableSpaces}</Text>
        <Text style={styles.countOf}>de {lane.totalSpaces}</Text>
      </View>
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={1}>{lane.name}</Text>
        <Text style={styles.addr} numberOfLines={1}>{lane.address}</Text>
        <Text style={styles.meta}>
          <Text style={{ color: level.color }}>{level.label}</Text>
          {` · ${lane.ratePerHour.toFixed(2)} ${lane.currency}/h`}
          {distance != null ? ` · ${formatDistance(distance)}` : ''}
        </Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TARGET + 24, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  selected: { borderColor: colors.brand, borderWidth: 2 },
  count: { width: 64, height: 64, borderRadius: 32, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  countNum: { fontSize: 22, fontWeight: '800', lineHeight: 24 },
  countOf: { fontSize: 11, color: colors.textMuted },
  body: { flex: 1 },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  addr: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  meta: { color: colors.textMuted, fontSize: 13, marginTop: 4 },
})
