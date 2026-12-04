/**
 * Voucher con código QR para el check-in (guía RDA3 §6.B). El QR lleva el
 * identificador REAL que devolvió el backend: con él recepción busca la
 * reserva y registra la llegada.
 *
 * IHC: retroalimentación clara al terminar ("¡Todo listo!"), un solo lugar con
 * todo lo que el huésped necesita al llegar, y dos salidas evidentes.
 */
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useLayoutEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Boton, EstadoBadge, Foto, estilos as ui } from '../components/ui';
import { colores, espacio, fuentes, radio } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { formatoDinero, formatoFecha, formatoRango } from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'Voucher'>;

export default function VoucherQrScreen({ route, navigation }: Props) {
  const { reserva, imagenUrl = null, recienCreada = false } = route.params;
  const codigo = reserva.id ? reserva.id.slice(0, 8).toUpperCase() : '—';
  const mostrarQr = !!reserva.id && reserva.estado !== 'cancelada';

  // Recién creada: no se vuelve a la confirmación (evita reservar dos veces).
  // Abierta desde "Mis reservas": se puede volver normalmente.
  useLayoutEffect(() => {
    navigation.setOptions({
      title: recienCreada ? '' : 'Tu reserva',
      headerBackVisible: !recienCreada,
      gestureEnabled: !recienCreada,
    });
  }, [navigation, recienCreada]);

  return (
    <ScrollView contentContainerStyle={estilos.contenedor}>
      {recienCreada && reserva.estado !== 'cancelada' ? (
        <View style={estilos.exito} accessibilityLiveRegion="polite">
          <View style={estilos.check}>
            <Ionicons name="checkmark" size={44} color={colores.blanco} />
          </View>
          <Text style={estilos.exitoEyebrow}>¡TODO LISTO!</Text>
          <Text style={estilos.exitoTitulo} accessibilityRole="header">
            Tu reserva está confirmada
          </Text>
          <Text style={estilos.exitoTexto}>
            Guarda este código: lo mostrarás en recepción al llegar. También lo encuentras en tus reservas.
          </Text>
        </View>
      ) : null}

      {/* Resumen con miniatura */}
      <View style={[ui.tarjeta, estilos.resumen]}>
        <Foto uri={imagenUrl} estilo={estilos.miniatura} etiqueta={reserva.alojamientoNombre ?? undefined} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={estilos.nombre} numberOfLines={2}>
            {reserva.alojamientoNombre ?? 'Tu alojamiento'}
          </Text>
          {reserva.ciudad ? (
            <View style={estilos.fila}>
              <Ionicons name="location-outline" size={14} color={colores.textoSuave} />
              <Text style={estilos.meta}>{reserva.ciudad}</Text>
            </View>
          ) : null}
          <Text style={estilos.meta}>{formatoRango(reserva.fechaCheckin, reserva.fechaCheckout)}</Text>
          <EstadoBadge estado={reserva.estado} estadoIntegracion={reserva.estadoIntegracion} />
        </View>
      </View>

      {/* QR */}
      <View style={[ui.tarjeta, estilos.voucher]}>
        {mostrarQr ? (
          <>
            <Text style={ui.etiqueta}>CÓDIGO DE RESERVA</Text>
            <Text style={estilos.codigo} selectable>
              {codigo}
            </Text>
            <View style={estilos.qr} accessible accessibilityLabel={`Código QR de la reserva ${codigo}`}>
              <QRCode
                value={`ALOJAMIENTO-RESERVA:${reserva.id}`}
                size={200}
                color={colores.texto}
                backgroundColor={colores.blanco}
              />
            </View>
            <View style={estilos.fila}>
              <Ionicons name="scan-outline" size={16} color={colores.textoSuave} />
              <Text style={estilos.meta}>Muestra este QR en recepción al llegar.</Text>
            </View>
          </>
        ) : (
          <View style={[estilos.fila, { alignSelf: 'stretch' }]}>
            <Ionicons name="close-circle-outline" size={18} color={colores.error} />
            <Text style={[estilos.meta, { flex: 1 }]}>
              Esta reserva está cancelada: el código ya no es válido para el check-in.
            </Text>
          </View>
        )}

        <View style={estilos.separador} />
        <Fila icono="log-in-outline" etiqueta="Entrada" valor={`${formatoFecha(reserva.fechaCheckin)} · 14:00`} />
        <Fila icono="log-out-outline" etiqueta="Salida" valor={`${formatoFecha(reserva.fechaCheckout)} · 11:00`} />
        {reserva.tipoHabitacionNombre ? (
          <Fila
            icono="bed-outline"
            etiqueta="Habitación"
            valor={`${reserva.cantidadHabitaciones ?? 1} × ${reserva.tipoHabitacionNombre}`}
          />
        ) : null}
        {reserva.habitaciones.length > 0 ? (
          <Fila icono="key-outline" etiqueta="Asignadas" valor={reserva.habitaciones.join(', ')} />
        ) : null}
        {reserva.numHuespedes !== null ? (
          <Fila icono="people-outline" etiqueta="Huéspedes" valor={String(reserva.numHuespedes)} />
        ) : null}
        <View style={[ui.fila, estilos.total]}>
          <Text style={estilos.totalTexto}>Total</Text>
          <Text style={estilos.totalValor}>{formatoDinero(reserva.precioTotal, reserva.moneda)}</Text>
        </View>
      </View>

      <Boton titulo="Ver mis reservas" icono="calendar-outline" onPress={() => navigation.navigate('MisReservas')} />
      <Boton
        titulo="Explorar otro alojamiento"
        icono="search-outline"
        variante="contorno"
        onPress={() => navigation.popToTop()}
      />
    </ScrollView>
  );
}

function Fila({
  icono,
  etiqueta,
  valor,
}: {
  icono: React.ComponentProps<typeof Ionicons>['name'];
  etiqueta: string;
  valor: string;
}) {
  return (
    <View style={[ui.fila, { alignSelf: 'stretch', marginBottom: 10, alignItems: 'flex-start' }]}>
      <View style={estilos.fila}>
        <Ionicons name={icono} size={16} color={colores.textoSuave} />
        <Text style={{ color: colores.textoSuave }}>{etiqueta}</Text>
      </View>
      <Text style={{ color: colores.texto, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 }}>
        {valor}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  contenedor: { padding: espacio.l, gap: espacio.m, paddingBottom: espacio.xxl },
  exito: { alignItems: 'center', gap: espacio.s, paddingVertical: espacio.l },
  check: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colores.primario,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 8,
    borderColor: colores.primarioSuave,
  },
  exitoEyebrow: { color: colores.primario, fontWeight: '800', letterSpacing: 2, fontSize: 13, marginTop: espacio.s },
  exitoTitulo: { fontFamily: fuentes.titulo, fontSize: 26, lineHeight: 34, color: colores.texto, textAlign: 'center' },
  exitoTexto: { color: colores.textoSuave, textAlign: 'center', lineHeight: 21, paddingHorizontal: espacio.l },
  resumen: { flexDirection: 'row', gap: espacio.m, alignItems: 'center', padding: espacio.m },
  miniatura: { width: 88, height: 88, borderRadius: radio.m },
  nombre: { fontFamily: fuentes.titulo, fontSize: 18, lineHeight: 24, color: colores.texto },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { color: colores.textoSuave, lineHeight: 20 },
  voucher: { alignItems: 'center', gap: 6 },
  codigo: { fontSize: 24, fontWeight: '800', letterSpacing: 4, color: colores.texto },
  qr: {
    padding: espacio.m,
    backgroundColor: colores.blanco,
    borderRadius: radio.m,
    borderWidth: 1,
    borderColor: colores.borde,
    marginVertical: espacio.s,
  },
  separador: { height: 1, alignSelf: 'stretch', backgroundColor: colores.borde, marginVertical: espacio.m },
  total: {
    alignSelf: 'stretch',
    borderTopWidth: 1,
    borderTopColor: colores.borde,
    paddingTop: espacio.m,
    marginTop: 2,
  },
  totalTexto: { fontSize: 16, fontWeight: '700', color: colores.texto },
  totalValor: { fontSize: 20, fontWeight: '800', color: colores.texto },
});
