import { useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { ROLE_LABELS, useAuth } from '../lib/auth'
import { colors, radius, space, TARGET } from '../theme'

/** Valida lo mismo que el sistema web: 8+ caracteres con letras y números. */
function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.'
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'La contraseña debe combinar letras y números.'
  return null
}

export function AccountScreen() {
  const { user, loading, available, login, register, logout } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (loading) return <ActivityIndicator style={{ flex: 1 }} color={colors.brand} accessibilityLabel="Comprobando sesión" />

  if (!available) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Cuenta no disponible</Text>
        <Text style={styles.muted}>La app está en modo demostración: faltan las claves de Firebase (archivo .env de la carpeta mobile).</Text>
      </View>
    )
  }

  if (user) {
    return (
      <ScrollView contentContainerStyle={styles.wrap}>
        <View style={styles.card}>
          <View style={styles.avatar} accessible={false}>
            <Text style={styles.avatarText}>{(user.displayName || user.email).charAt(0).toUpperCase()}</Text>
          </View>
          <Text style={styles.title}>{user.displayName}</Text>
          <Text style={styles.muted}>{user.email}</Text>
          <Text style={styles.role}>{ROLE_LABELS[user.role]}</Text>
        </View>
        <Pressable onPress={() => void logout()} accessibilityRole="button" style={styles.secondary}>
          <Text style={styles.secondaryText}>Cerrar sesión</Text>
        </Pressable>
      </ScrollView>
    )
  }

  const submit = async () => {
    setError('')
    if (mode === 'register' && name.trim().length < 3) return setError('Ingresa tu nombre completo.')
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Ingresa un correo electrónico válido.')
    if (!password) return setError('Ingresa tu contraseña.')
    if (mode === 'register') {
      const problem = passwordProblem(password)
      if (problem) return setError(problem)
    }
    setBusy(true)
    try {
      if (mode === 'login') await login(email, password)
      else await register(name, email, password)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo continuar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">{mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta de conductor'}</Text>
        <Text style={styles.muted}>
          {mode === 'login' ? 'Entra para recibir avisos y, si eres administrador, usar la cámara.' : 'El registro es para conductores. Las cuentas administrativas las asigna el administrador del sistema.'}
        </Text>

        {mode === 'register' && (
          <Field label="Nombre completo" value={name} onChangeText={setName} autoComplete="name" />
        )}
        <Field label="Correo electrónico" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        <Field label="Contraseña" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        {mode === 'register' && <Text style={styles.hint}>Mínimo 8 caracteres, combinando letras y números.</Text>}

        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

        <Pressable onPress={submit} disabled={busy} accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} style={[styles.primary, busy && { opacity: 0.6 }]}>
          {busy ? <ActivityIndicator color={colors.onBrand} /> : <Text style={styles.primaryText}>{mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}</Text>}
        </Pressable>

        <Pressable onPress={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>{mode === 'login' ? '¿Eres conductor y no tienes cuenta? Regístrate' : '¿Ya tienes cuenta? Inicia sesión'}</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

function Field(props: React.ComponentProps<typeof TextInput> & { label: string }) {
  const { label, ...rest } = props
  return (
    <View style={{ gap: space.xs }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput {...rest} accessibilityLabel={label} placeholderTextColor={colors.textMuted} style={styles.input} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { padding: space.lg, gap: space.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: space.xl, alignItems: 'center', gap: space.xs, borderWidth: 1, borderColor: colors.border },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  avatarText: { color: colors.onBrand, fontSize: 28, fontWeight: '800' },
  title: { color: colors.text, fontSize: 22, fontWeight: '800' },
  muted: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  role: { color: colors.brand, fontWeight: '700', marginTop: space.xs },
  label: { color: colors.text, fontSize: 14, fontWeight: '700' },
  hint: { color: colors.textMuted, fontSize: 12 },
  input: { minHeight: TARGET, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceAlt, color: colors.text, paddingHorizontal: space.md, fontSize: 16 },
  error: { color: colors.danger, fontSize: 14, backgroundColor: 'rgba(229,72,77,0.12)', padding: space.md, borderRadius: radius.sm },
  primary: { minHeight: TARGET, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginTop: space.sm },
  primaryText: { color: colors.onBrand, fontWeight: '800', fontSize: 16 },
  secondary: { minHeight: TARGET, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  link: { minHeight: TARGET, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: colors.brand, fontWeight: '700', fontSize: 14, textAlign: 'center' },
})
