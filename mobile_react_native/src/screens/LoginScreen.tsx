/**
 * Inicio de sesión y registro del CLIENTE (guía RDA3 §5.2). Usa las rutas del
 * backend (/api/v1/auth/login y /register); la app nunca habla con Supabase
 * directamente ni guarda claves privadas. Las cuentas de administración y
 * empleados siguen en la web: la app es solo para clientes.
 */
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import {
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
import { iniciarSesion, mensajeDeError, registrarse, SesionApi } from '../api/client';
import { useSession } from '../auth/SessionContext';
import { Aviso, Boton } from '../components/ui';
import { colores } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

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
  const { guardarSesion } = useSession();
  const [modo, setModo] = useState<'login' | 'registro'>('login');
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [cedula, setCedula] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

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
          setModo('login');
          setInfo(r.mensaje ?? 'Cuenta creada. Confirma tu correo y luego inicia sesión.');
        }
      }
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={estilos.contenedor} keyboardShouldPersistTaps="handled">
        <View style={estilos.pestanas} accessibilityRole="tablist">
          {(['login', 'registro'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => {
                setModo(m);
                setError(null);
              }}
              style={[estilos.pestana, modo === m && estilos.pestanaActiva]}
              accessibilityRole="tab"
              accessibilityState={{ selected: modo === m }}
            >
              <Text style={[estilos.pestanaTexto, modo === m && { color: colores.blanco }]}>
                {m === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
              </Text>
            </Pressable>
          ))}
        </View>

        {modo === 'registro' ? (
          <>
            <Campo etiqueta="Nombre completo" value={nombre} onChangeText={setNombre} autoComplete="name" />
            <Campo
              etiqueta="Cédula"
              value={cedula}
              onChangeText={(v) => setCedula(v.replace(/\D/g, '').slice(0, 10))}
              keyboardType="number-pad"
              maxLength={10}
              ayuda={
                cedula.length === 10
                  ? cedulaValida(cedula)
                    ? 'Cédula válida.'
                    : 'Esta cédula no es válida.'
                  : '10 dígitos. La usamos para identificarte como huésped.'
              }
            />
            <Campo
              etiqueta="Teléfono"
              value={telefono}
              onChangeText={setTelefono}
              keyboardType="phone-pad"
              autoComplete="tel"
            />
          </>
        ) : null}

        <Campo
          etiqueta="Correo"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
        />
        <Campo
          etiqueta="Contraseña"
          value={clave}
          onChangeText={setClave}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={modo === 'login' ? 'current-password' : 'new-password'}
        />
        {modo === 'registro' ? (
          <View style={estilos.reglas}>
            {REGLAS_CLAVE.map((r) => (
              <Text key={r.texto} style={{ color: r.ok(clave) ? colores.exito : colores.textoSuave }}>
                {r.ok(clave) ? '✓' : '○'} {r.texto}
              </Text>
            ))}
          </View>
        ) : null}

        {info ? <Aviso tipo="exito" texto={info} /> : null}
        {error ? <Aviso tipo="error" texto={error} /> : null}

        <Boton
          titulo={modo === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
          onPress={enviar}
          cargando={enviando}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Campo({ etiqueta, ayuda, ...props }: TextInputProps & { etiqueta: string; ayuda?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={estilos.etiqueta}>{etiqueta}</Text>
      <TextInput
        {...props}
        accessibilityLabel={etiqueta}
        placeholderTextColor={colores.textoSuave}
        style={estilos.input}
      />
      {ayuda ? <Text style={{ color: colores.textoSuave, fontSize: 12 }}>{ayuda}</Text> : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  contenedor: { padding: 20, gap: 14 },
  pestanas: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colores.primario,
    borderRadius: 8,
    overflow: 'hidden',
  },
  pestana: { flex: 1, paddingVertical: 12, alignItems: 'center', backgroundColor: colores.blanco },
  pestanaActiva: { backgroundColor: colores.primario },
  pestanaTexto: { color: colores.primario, fontWeight: '700' },
  etiqueta: { color: colores.texto, fontWeight: '600' },
  input: {
    minHeight: 48,
    backgroundColor: colores.blanco,
    borderWidth: 1,
    borderColor: colores.borde,
    borderRadius: 8,
    paddingHorizontal: 12,
    color: colores.texto,
    fontSize: 16,
  },
  reglas: { gap: 2 },
});
