import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { AccountScreen } from './src/screens/AccountScreen'
import { LanesScreen } from './src/screens/LanesScreen'
import { AuthProvider } from './src/lib/auth'
import { colors, space, TARGET } from './src/theme'

/** El celular ya no se usa como cámara: la app es para conductores (carriles) y la cuenta. */
type Tab = 'lanes' | 'account'

function Shell() {
  const [tab, setTab] = useState<Tab>('lanes')
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <StatusBar style="light" />
        <View style={styles.header}>
          <Text style={styles.brand} accessibilityRole="header">Estacionamiento Inteligente</Text>
        </View>
        <View style={{ flex: 1 }}>
          {tab === 'lanes' ? <LanesScreen /> : <AccountScreen />}
        </View>
        <View style={styles.nav} accessibilityRole="tablist">
          {([['lanes', 'Carriles'], ['account', 'Cuenta']] as const).map(([id, label]) => (
            <Pressable
              key={id}
              onPress={() => setTab(id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === id }}
              style={[styles.navItem, tab === id && styles.navOn]}
            >
              <Text style={[styles.navText, tab === id && { color: colors.brand }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  brand: { color: colors.text, fontSize: 18, fontWeight: '800' },
  nav: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surfaceAlt },
  navItem: { flex: 1, minHeight: TARGET + 8, alignItems: 'center', justifyContent: 'center' },
  navOn: { backgroundColor: colors.surface },
  navText: { color: colors.textMuted, fontWeight: '700', fontSize: 15 },
})
