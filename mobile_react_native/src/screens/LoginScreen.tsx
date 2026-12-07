/**
 * Inicio de sesión y registro del CLIENTE (guía RDA3 §5.2). Usa las rutas del
 * backend (/api/v1/auth/login y /register); la app nunca habla con Supabase
 * directamente ni guarda claves privadas. Las cuentas de administración y
 * empleados siguen en la web: la app es solo para clientes.
 *
 * IHC: validación en vivo de cédula y contraseña (prevención de errores),
 * botón para ver la contraseña, cerrar siempre visible (control del usuario)
 * y una capa oscura sobre la foto para mantener el contraste del texto.
 */
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import {
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { iniciarSesion, mensajeDeError, registrarse, SesionApi } from '../api/client';
import { useSession } from '../auth/SessionContext';
import { Aviso, Boton } from '../components/ui';
import { colores, espacio, fuentes, MARCA, radio } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

const FONDO = require('../../assets/fondo-login.jpg');
const TEXTO_CLARO = 'rgba(255,255,255,0.85)';

/** Mismas reglas que el backend: 8+ caracteres, mayúscula, número y símbolo. */
const REGLAS_CLAVE = [
  { texto: 'Al menos 8 caracteres', ok: (v: string) => v.length >= 8 },
  { texto: 'Una mayúscula', ok: (v: string) => /[A-ZÁÉÍÓÚÑ]/.test(v) },
  { texto: 'Un número', ok: (v: string) => /\d/.test(v) },
  { texto: 'Un carácter especial', ok: (v: string) => /[^A-Za-z0-9\s]/.test(v) },
];

/** Cédula ecuatoriana: 10 dígitos, provincia 01–24 y dígito verificador módulo 10. */
function cedulaValida(valor: string): boolean {
  if (!/^\d{10}$/.test(valor)) return false;
  const provincia = Number(valor.slice(0, 2));
  if (provincia < 1 || provincia > 24 || Number(valor[2]) > 5) return false;
  const suma = valor
    .slice(0, 9)
    .split('')
    .reduce((total, digito, i) => {
      const n = i % 2 === 0 ? Number(digito) * 2 : Number(digito);
      return total + (n > 9 ? n - 9 : n);
    }, 0);
  return (10 - (suma % 10)) % 10 === Number(valor[9]);
}

export default function LoginScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { guardarSesion, sesionVencida } = useSession();
  const [modo, setModo] = useState<'login' | 'registro'>('login');
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [verClave, setVerClave] = useState(false);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [cedula, setCedula] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const cambiarModo = (m: 'login' | 'registro') => {
    setModo(m);
    setError(null);
    setInfo(null);
  };

  const aceptarSesion = async (sesion: SesionApi) => {
    if (sesion.usuario.rol && sesion.usuario.rol !== 'cliente') {
      setError('La app móvil es para clientes. Las cuentas de administración y empleados se usan en la web.');
      return;
    }
    await guardarSesion(sesion);
    navigation.goBack();
  };

  const validarRegistro = (): string | null => {
    if (nombre.trim().length < 2) return 'Escribe tu nombre completo.';
    if (!cedulaValida(cedula)) return 'La cédula ecuatoriana no es válida.';
    if (telefono.trim().length < 5) return 'Escribe un teléfono de contacto.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return 'Escribe un correo válido.';
    if (!REGLAS_CLAVE.every((r) => r.ok(clave)))
      return 'La contraseña necesita 8 caracteres, una mayúscula, un número y un carácter especial.';
    return null;
  };

  const enviar = async () => {
    if (enviando) return;
    setError(null);
    setInfo(null);
    if (modo === 'registro') {
      const problema = validarRegistro();
      if (problema) {
        setError(problema);
        return;
      }
    } else if (!email.trim() || !clave) {
      setError('Escribe tu correo y contraseña.');
      return;
    }
    setEnviando(true);
    try {
      if (modo === 'login') {
        await aceptarSesion(await iniciarSesion(email.trim(), clave));
      } else {
        const r = await registrarse({
          fullName: nombre.trim(),
          phone: telefono.trim(),
          email: email.trim(),
          password: clave,
          cedula,
        });
        if (r.sesion) {
          await aceptarSesion(r.sesion);
        } else {
          cambiarModo('login');
          setInfo(r.mensaje ?? 'Cuenta creada. Confirma tu correo y luego inicia sesión.');
        }
      }
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  const ayudaCedula =
    cedula.length === 10
      ? cedulaValida(cedula)
        ? 'Cédula válida.'
        : 'Esta cédula no es válida.'
      : '10 dígitos. La usamos para identificarte como huésped.';

  return (
    <ImageBackground source={FONDO} style={{ flex: 1 }} resizeMode="cover" accessibilityIgnoresInvertColors>
      <StatusBar style="light" />
      <View style={estilos.capa}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={[
              estilos.contenedor,
              { paddingTop: insets.top + 64, paddingBottom: insets.bottom + espacio.xl },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={estilos.marca}>
              <Text style={estilos.logo} accessibilityRole="header">
                {MARCA}
              </Text>
              <Text style={estilos.lema}>Tu próxima historia empieza aquí</Text>
            </View>

            <Text style={estilos.tituloForm}>
              {modo === 'login' ? 'Inicia sesión para reservar' : 'Crea tu cuenta'}
            </Text>

            {modo === 'registro' ? (
              <>
                <Campo
                  icono="person-outline"
                  etiqueta="Nombre completo"
                  value={nombre}
                  onChangeText={setNombre}
                  autoComplete="name"
                />
                <Campo
                  icono="card-outline"
                  etiqueta="Cédula"
                  value={cedula}
                  onChangeText={(v) => setCedula(v.replace(/\D/g, '').slice(0, 10))}
                  keyboardType="number-pad"
                  maxLength={10}
                  ayuda={ayudaCedula}
                  ayudaOk={cedula.length === 10 ? cedulaValida(cedula) : undefined}
                />
                <Campo
                  icono="call-outline"
                  etiqueta="Teléfono"
                  value={telefono}
                  onChangeText={setTelefono}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                />
              </>
            ) : null}

            <Campo
              icono="mail-outline"
              etiqueta="Correo electrónico"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
            <Campo
              icono="lock-closed-outline"
              etiqueta="Contraseña"
              value={clave}
              onChangeText={setClave}
              secureTextEntry={!verClave}
              autoCapitalize="none"
              autoComplete={modo === 'login' ? 'current-password' : 'new-password'}
              accion={
                <Pressable
                  onPress={() => setVerClave((v) => !v)}
                  hitSlop={10}
                  style={estilos.ojo}
                  accessibilityRole="button"
                  accessibilityLabel={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  <Ionicons name={verClave ? 'eye-off-outline' : 'eye-outline'} size={20} color={TEXTO_CLARO} />
                </Pressable>
              }
            />
            {modo === 'registro' ? (
              <View style={estilos.reglas} accessibilityLiveRegion="polite">
                {REGLAS_CLAVE.map((r) => {
                  const ok = r.ok(clave);
                  return (
                    <View key={r.texto} style={estilos.regla}>
                      <Ionicons
                        name={ok ? 'checkmark-circle' : 'ellipse-outline'}
                        size={15}
                        color={ok ? '#B9D99B' : TEXTO_CLARO}
                      />
                      <Text style={{ color: ok ? '#B9D99B' : TEXTO_CLARO, fontSize: 13 }}>{r.texto}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {sesionVencida && modo === 'login' && !info && !error ? (
              <Aviso
                tipo="aviso"
                texto="Tu sesión venció por seguridad. Inicia sesión de nuevo para continuar donde te quedaste."
              />
            ) : null}
            {info ? <Aviso tipo="exito" texto={info} /> : null}
            {error ? <Aviso tipo="error" texto={error} /> : null}

            <Boton
              titulo={modo === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
              onPress={enviar}
              cargando={enviando}
              estilo={{ marginTop: espacio.s }}
            />

            <Pressable
              onPress={() => cambiarModo(modo === 'login' ? 'registro' : 'login')}
              style={estilos.cambiar}
              accessibilityRole="button"
            >
              <Text style={estilos.cambiarTexto}>
                {modo === 'login' ? '¿Aún no tienes cuenta? ' : '¿Ya tienes cuenta? '}
                <Text style={estilos.cambiarEnlace}>{modo === 'login' ? 'Regístrate' : 'Inicia sesión'}</Text>
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>

        <Pressable
          onPress={() => navigation.goBack()}
          style={[estilos.cerrar, { top: insets.top + espacio.s }]}
          accessibilityRole="button"
          accessibilityLabel="Cerrar y volver"
          hitSlop={6}
        >
          <Ionicons name="close" size={24} color={colores.blanco} />
        </Pressable>
      </View>
    </ImageBackground>
  );
}

function Campo({
  etiqueta,
  icono,
  ayuda,
  ayudaOk,
  accion,
  ...props
}: TextInputProps & {
  etiqueta: string;
  icono: React.ComponentProps<typeof Ionicons>['name'];
  ayuda?: string;
  ayudaOk?: boolean;
  accion?: React.ReactNode;
}) {
  const [enfocado, setEnfocado] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={estilos.etiqueta}>{etiqueta}</Text>
      <View style={[estilos.campo, enfocado && estilos.campoEnfocado]}>
        <Ionicons name={icono} size={18} color={TEXTO_CLARO} />
        <TextInput
          {...props}
          onFocus={() => setEnfocado(true)}
          onBlur={() => setEnfocado(false)}
          accessibilityLabel={etiqueta}
          accessibilityHint={ayuda}
          placeholderTextColor="rgba(255,255,255,0.6)"
          selectionColor={colores.blanco}
          style={estilos.input}
        />
        {accion}
      </View>
      {ayuda ? (
        <Text
          style={{
            color: ayudaOk === true ? '#B9D99B' : ayudaOk === false ? '#FFB4A8' : TEXTO_CLARO,
            fontSize: 12,
          }}
        >
          {ayuda}
        </Text>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  capa: { flex: 1, backgroundColor: 'rgba(24,22,18,0.62)' },
  contenedor: { paddingHorizontal: espacio.xl, gap: espacio.m, flexGrow: 1, justifyContent: 'center' },
  marca: { alignItems: 'center', marginBottom: espacio.xl },
  logo: { fontFamily: fuentes.tituloItalica, fontSize: 52, color: colores.blanco },
  lema: { color: TEXTO_CLARO, fontSize: 15, letterSpacing: 0.5, marginTop: espacio.xs },
  tituloForm: { fontFamily: fuentes.tituloMedio, fontSize: 21, color: colores.blanco, marginBottom: espacio.xs },
  etiqueta: { color: colores.blanco, fontWeight: '600', fontSize: 14 },
  campo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espacio.s,
    minHeight: 52,
    borderRadius: radio.m,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: espacio.m,
  },
  campoEnfocado: { borderColor: colores.blanco, borderWidth: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  input: { flex: 1, color: colores.blanco, fontSize: 16, minHeight: 48 },
  ojo: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  reglas: { gap: 4 },
  regla: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cambiar: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  cambiarTexto: { color: TEXTO_CLARO, fontSize: 15 },
  cambiarEnlace: { color: colores.blanco, fontWeight: '800', textDecorationLine: 'underline' },
  cerrar: {
    position: 'absolute',
    left: espacio.l,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
