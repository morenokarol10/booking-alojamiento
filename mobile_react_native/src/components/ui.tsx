import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { colores } from '../config';

/** Estado vacío o de error con botón Reintentar (nunca datos falsos). */
export function EstadoVacio({
  mensaje,
  esError = false,
  onReintentar,
}: {
  mensaje: string;
  esError?: boolean;
  onReintentar?: () => void;
}) {
  return (
    <View style={estilos.vacio}>
      <Text style={[estilos.vacioTexto, esError && { color: colores.error }]}>{mensaje}</Text>
      {onReintentar ? (
        <Boton titulo="Reintentar" variante="secundario" onPress={onReintentar} />
      ) : null}
    </View>
  );
}

export function Boton({
  titulo,
  onPress,
  variante = 'primario',
  deshabilitado = false,
  cargando = false,
  estilo,
}: {
  titulo: string;
  onPress: () => void;
  variante?: 'primario' | 'secundario' | 'peligro';
  deshabilitado?: boolean;
  cargando?: boolean;
  estilo?: StyleProp<ViewStyle>;
}) {
  const inactivo = deshabilitado || cargando;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactivo}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactivo, busy: cargando }}
      style={({ pressed }) => [
        estilos.boton,
        variante === 'secundario' && estilos.botonSecundario,
        variante === 'peligro' && estilos.botonPeligro,
        inactivo && estilos.botonInactivo,
        pressed && !inactivo && { opacity: 0.85 },
        estilo,
      ]}
    >
      {cargando ? (
        <ActivityIndicator color={variante === 'secundario' ? colores.primario : colores.blanco} />
      ) : (
        <Text
          style={[
            estilos.botonTexto,
            variante === 'secundario' && { color: colores.primario },
            variante === 'peligro' && { color: colores.error },
          ]}
        >
          {titulo}
        </Text>
      )}
    </Pressable>
  );
}

const ESTADOS: Record<string, { texto: string; fondo: string; color: string }> = {
  confirmada: { texto: 'Confirmada', fondo: colores.exitoSuave, color: colores.exito },
  cancelada: { texto: 'Cancelada', fondo: colores.errorSuave, color: colores.error },
  pendiente: { texto: 'Pendiente', fondo: colores.avisoSuave, color: colores.aviso },
};

/** Etiqueta de color para el estado de una reserva; un estado desconocido se muestra tal cual. */
export function EstadoBadge({ estado }: { estado: string }) {
  const info = ESTADOS[estado] ?? {
    texto: estado,
    fondo: colores.primarioSuave,
    color: colores.primario,
  };
  return (
    <View style={[estilos.badge, { backgroundColor: info.fondo }]}>
      <Text style={[estilos.badgeTexto, { color: info.color }]}>{info.texto}</Text>
    </View>
  );
}

export function Aviso({ texto, tipo = 'info' }: { texto: string; tipo?: 'info' | 'error' | 'exito' }) {
  const paleta =
    tipo === 'error'
      ? { fondo: colores.errorSuave, color: colores.error }
      : tipo === 'exito'
        ? { fondo: colores.exitoSuave, color: colores.exito }
        : { fondo: colores.primarioSuave, color: colores.primario };
  return (
    <View style={[estilos.aviso, { backgroundColor: paleta.fondo }]} accessibilityLiveRegion="polite">
      <Text style={{ color: paleta.color, lineHeight: 20 }}>{texto}</Text>
    </View>
  );
}

export const estilos = StyleSheet.create({
  vacio: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  vacioTexto: { textAlign: 'center', color: colores.textoSuave, fontSize: 16, lineHeight: 22 },
  boton: {
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colores.primario,
  },
  botonSecundario: {
    backgroundColor: colores.blanco,
    borderWidth: 1,
    borderColor: colores.primario,
  },
  botonPeligro: {
    backgroundColor: colores.blanco,
    borderWidth: 1,
    borderColor: colores.error,
  },
  botonInactivo: { opacity: 0.45 },
  botonTexto: { color: colores.blanco, fontWeight: '700', fontSize: 16 },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeTexto: { fontWeight: '700', fontSize: 12 },
  aviso: { borderRadius: 8, padding: 12 },
  tarjeta: {
    backgroundColor: colores.blanco,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colores.borde,
    padding: 16,
  },
  etiqueta: { color: colores.textoSuave, fontSize: 13, marginBottom: 4 },
  titulo: { fontSize: 20, fontWeight: '700', color: colores.texto },
  subtitulo: { fontSize: 16, fontWeight: '700', color: colores.texto, marginBottom: 8 },
  fila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
