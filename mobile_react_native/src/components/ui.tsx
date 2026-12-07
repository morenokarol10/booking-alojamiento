/**
 * Componentes visuales compartidos (estilo "Estadía").
 * Principios de IHC aplicados en todos:
 *  - Áreas táctiles de 48 dp o más y estados presionado/deshabilitado visibles.
 *  - El estado nunca se comunica solo con color: siempre hay texto e ícono.
 *  - Etiquetas de accesibilidad para lectores de pantalla (TalkBack/VoiceOver).
 *  - Contraste WCAG AA y textos que respetan el tamaño de letra del sistema.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  ImageStyle,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { colores, espacio, fuentes, radio, sombraTarjeta } from '../config';

export type NombreIcono = React.ComponentProps<typeof Ionicons>['name'];

/** Estado vacío o de error con botón Reintentar (nunca datos falsos). */
export function EstadoVacio({
  mensaje,
  detalle,
  esError = false,
  icono,
  onReintentar,
}: {
  mensaje: string;
  detalle?: string;
  esError?: boolean;
  icono?: NombreIcono;
  onReintentar?: () => void;
}) {
  return (
    <View style={estilos.vacio} accessibilityLiveRegion="polite">
      <View style={[estilos.vacioIcono, esError && { backgroundColor: colores.errorSuave }]}>
        <Ionicons
          name={icono ?? (esError ? 'cloud-offline-outline' : 'search-outline')}
          size={30}
          color={esError ? colores.error : colores.primario}
        />
      </View>
      <Text style={estilos.vacioTitulo}>{mensaje}</Text>
      {detalle ? <Text style={estilos.vacioDetalle}>{detalle}</Text> : null}
      {onReintentar ? (
        <Boton titulo="Reintentar" icono="refresh" variante="contorno" onPress={onReintentar} />
      ) : null}
    </View>
  );
}

export function Boton({
  titulo,
  onPress,
  variante = 'primario',
  icono,
  deshabilitado = false,
  cargando = false,
  estilo,
  accesibilidad,
}: {
  titulo: string;
  onPress: () => void;
  variante?: 'primario' | 'contorno' | 'peligro' | 'oscuro';
  icono?: NombreIcono;
  deshabilitado?: boolean;
  cargando?: boolean;
  estilo?: StyleProp<ViewStyle>;
  accesibilidad?: string;
}) {
  const inactivo = deshabilitado || cargando;
  const colorTexto =
    variante === 'contorno' ? colores.primario : variante === 'peligro' ? colores.error : colores.blanco;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactivo}
      accessibilityRole="button"
      accessibilityLabel={accesibilidad ?? titulo}
      accessibilityState={{ disabled: inactivo, busy: cargando }}
      style={({ pressed }) => [
        estilos.boton,
        variante === 'contorno' && estilos.botonContorno,
        variante === 'peligro' && estilos.botonPeligro,
        variante === 'oscuro' && estilos.botonOscuro,
        pressed && !inactivo && (variante === 'primario' ? { backgroundColor: colores.primarioOscuro } : { opacity: 0.8 }),
        inactivo && estilos.botonInactivo,
        estilo,
      ]}
    >
      {cargando ? (
        <ActivityIndicator color={colorTexto} />
      ) : (
        <View style={estilos.botonContenido}>
          {icono ? <Ionicons name={icono} size={18} color={colorTexto} /> : null}
          <Text style={[estilos.botonTexto, { color: colorTexto }]}>{titulo}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Etiqueta de estado de una reserva (texto + ícono + color). */
export function etiquetaEstado(estado: string, estadoIntegracion: string | null) {
  if (estado === 'cancelada')
    return { texto: 'Cancelada', icono: 'close-circle' as NombreIcono, fondo: colores.errorSuave, color: colores.error };
  if (estadoIntegracion === 'CHECKED_OUT')
    return { texto: 'Completada', icono: 'checkmark-done' as NombreIcono, fondo: colores.infoSuave, color: colores.info };
  if (estadoIntegracion === 'CHECKED_IN')
    return { texto: 'En estadía', icono: 'bed' as NombreIcono, fondo: colores.infoSuave, color: colores.info };
  if (estado === 'confirmada')
    return { texto: 'Confirmada', icono: 'checkmark-circle' as NombreIcono, fondo: colores.exitoSuave, color: colores.exito };
  if (estado === 'pendiente')
    return { texto: 'Pendiente', icono: 'time' as NombreIcono, fondo: colores.avisoSuave, color: colores.aviso };
  return { texto: estado, icono: 'help-circle' as NombreIcono, fondo: colores.primarioSuave, color: colores.primario };
}

export function EstadoBadge({ estado, estadoIntegracion = null }: { estado: string; estadoIntegracion?: string | null }) {
  const info = etiquetaEstado(estado, estadoIntegracion);
  return (
    <View
      style={[estilos.badge, { backgroundColor: info.fondo }]}
      accessible
      accessibilityLabel={`Estado: ${info.texto}`}
    >
      <Ionicons name={info.icono} size={13} color={info.color} />
      <Text style={[estilos.badgeTexto, { color: info.color }]}>{info.texto}</Text>
    </View>
  );
}

export function Aviso({ texto, tipo = 'info' }: { texto: string; tipo?: 'info' | 'error' | 'exito' | 'aviso' }) {
  const paleta = {
    info: { fondo: colores.primarioSuave, color: colores.primarioOscuro, icono: 'information-circle' as NombreIcono },
    error: { fondo: colores.errorSuave, color: colores.error, icono: 'alert-circle' as NombreIcono },
    exito: { fondo: colores.exitoSuave, color: colores.exito, icono: 'checkmark-circle' as NombreIcono },
    aviso: { fondo: colores.avisoSuave, color: colores.aviso, icono: 'warning' as NombreIcono },
  }[tipo];
  return (
    <View
      style={[estilos.aviso, { backgroundColor: paleta.fondo }]}
      accessibilityLiveRegion={tipo === 'error' ? 'assertive' : 'polite'}
      accessibilityRole={tipo === 'error' ? 'alert' : undefined}
    >
      <Ionicons name={paleta.icono} size={20} color={paleta.color} />
      <Text style={[estilos.avisoTexto, { color: paleta.color }]}>{texto}</Text>
    </View>
  );
}

/** Foto con respaldo: si no hay URL o no carga, muestra un marcador (nunca una imagen rota). */
export function Foto({ uri, estilo, etiqueta }: { uri: string | null; estilo: StyleProp<ImageStyle>; etiqueta?: string }) {
  const [fallo, setFallo] = useState(false);
  if (!uri || fallo) {
    return (
      <View style={[estilo as StyleProp<ViewStyle>, estilos.sinFoto]} accessible accessibilityLabel="Sin foto disponible">
        <Ionicons name="image-outline" size={26} color={colores.textoSuave} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={estilo}
      resizeMode="cover"
      onError={() => setFallo(true)}
      accessibilityLabel={etiqueta ? `Foto de ${etiqueta}` : 'Foto del alojamiento'}
    />
  );
}

/** Bloque gris que "respira" mientras cargan los datos (visibilidad del estado del sistema). */
export function Esqueleto({ estilo }: { estilo: StyleProp<ViewStyle> }) {
  const [opacidad] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const animacion = Animated.loop(
      Animated.sequence([
        Animated.timing(opacidad, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacidad, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    animacion.start();
    return () => animacion.stop();
  }, [opacidad]);
  return <Animated.View style={[{ backgroundColor: colores.borde, borderRadius: radio.s }, estilo, { opacity: opacidad }]} />;
}

export function Titulo({ children, estilo }: { children: React.ReactNode; estilo?: StyleProp<TextStyle> }) {
  return (
    <Text style={[estilos.titulo, estilo]} accessibilityRole="header">
      {children}
    </Text>
  );
}

export const estilos = StyleSheet.create({
  vacio: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: espacio.xxl, gap: espacio.m },
  vacioIcono: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colores.primarioSuave,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vacioTitulo: { textAlign: 'center', color: colores.texto, fontSize: 17, fontWeight: '600', lineHeight: 23 },
  vacioDetalle: { textAlign: 'center', color: colores.textoSuave, fontSize: 15, lineHeight: 21 },
  boton: {
    minHeight: 52,
    borderRadius: radio.m,
    paddingHorizontal: espacio.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colores.primario,
  },
  botonContenido: { flexDirection: 'row', alignItems: 'center', gap: espacio.s },
  botonContorno: { backgroundColor: colores.superficie, borderWidth: 1.5, borderColor: colores.primario },
  botonPeligro: { backgroundColor: colores.superficie, borderWidth: 1.5, borderColor: colores.error },
  botonOscuro: { backgroundColor: colores.texto },
  botonInactivo: { opacity: 0.45 },
  botonTexto: { fontWeight: '700', fontSize: 16 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    borderRadius: radio.total,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeTexto: { fontWeight: '700', fontSize: 12 },
  aviso: { flexDirection: 'row', gap: espacio.s, borderRadius: radio.m, padding: espacio.m, alignItems: 'flex-start' },
  avisoTexto: { flex: 1, lineHeight: 20, fontSize: 14 },
  sinFoto: { backgroundColor: colores.primarioSuave, alignItems: 'center', justifyContent: 'center' },
  tarjeta: {
    backgroundColor: colores.superficie,
    borderRadius: radio.l,
    borderWidth: 1,
    borderColor: colores.borde,
    padding: espacio.l,
    ...sombraTarjeta,
  },
  titulo: { fontFamily: fuentes.titulo, fontSize: 26, color: colores.texto, lineHeight: 34 },
  subtitulo: { fontFamily: fuentes.titulo, fontSize: 19, color: colores.texto, marginBottom: espacio.s },
  etiqueta: { color: colores.textoSuave, fontSize: 13, marginBottom: 4 },
  fila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
