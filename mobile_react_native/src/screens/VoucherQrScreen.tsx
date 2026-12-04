/**
 * Voucher con código QR para el check-in (guía RDA3 §6.B). El QR lleva el
 * identificador REAL que devolvió el backend: con él recepción busca la
 * reserva y registra la llegada.
 */
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Boton, EstadoBadge, estilos as ui } from '../components/ui';
import { colores } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { formatoDinero, formatoFecha } from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'Voucher'>;

export default function VoucherQrScreen({ route, navigation }: Props) {
  const { reserva } = route.params;
  const codigo = reserva.id ? reserva.id.slice(0, 8).toUpperCase() : '—';

  return (
    <ScrollView contentContainerStyle={estilos.contenedor}>
      {reserva.estado === 'confirmada' ? (
        <Text style={estilos.exito}>¡Reserva confirmada!</Text>
      ) : null}

      <View style={[ui.tarjeta, estilos.voucher]}>
        <EstadoBadge estado={reserva.estado} />
        <Text style={estilos.nombre}>{reserva.alojamientoNombre ?? 'Tu alojamiento'}</Text>
        {reserva.ciudad ? <Text style={estilos.meta}>{reserva.ciudad}</Text> : null}

        {reserva.id && reserva.estado !== 'cancelada' ? (
          <View style={estilos.qr} accessible accessibilityLabel={`Código QR de la reserva ${codigo}`}>
            <QRCode
              value={`ALOJAMIENTO-RESERVA:${reserva.id}`}
              size={220}
              color={colores.primario}
              backgroundColor="white"
            />
          </View>
        ) : null}
        <Text style={estilos.codigo}>Código {codigo}</Text>
        <Text style={estilos.meta}>Muestra este QR en recepción al llegar.</Text>

        <View style={estilos.separador} />
        <Fila etiqueta="Entrada" valor={`${formatoFecha(reserva.fechaCheckin)} · 14:00`} />
        <Fila etiqueta="Salida" valor={`${formatoFecha(reserva.fechaCheckout)} · 11:00`} />
        {reserva.tipoHabitacionNombre ? (
          <Fila
            etiqueta="Habitación"
            valor={`${reserva.cantidadHabitaciones ?? 1} × ${reserva.tipoHabitacionNombre}`}
          />
        ) : null}
        {reserva.habitaciones.length > 0 ? (
          <Fila etiqueta="Asignadas" valor={reserva.habitaciones.join(', ')} />
        ) : null}
        {reserva.numHuespedes !== null ? (
          <Fila etiqueta="Huéspedes" valor={String(reserva.numHuespedes)} />
        ) : null}
        <Fila etiqueta="Total" valor={formatoDinero(reserva.precioTotal, reserva.moneda)} />
      </View>

      <Boton titulo="Ver mis reservas" onPress={() => navigation.navigate('MisReservas')} />
      <Boton titulo="Volver al catálogo" variante="secundario" onPress={() => navigation.popToTop()} />
    </ScrollView>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View style={[ui.fila, { alignSelf: 'stretch', marginBottom: 8 }]}>
      <Text style={{ color: colores.textoSuave }}>{etiqueta}</Text>
      <Text style={{ color: colores.texto, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 }}>
        {valor}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  contenedor: { padding: 16, gap: 12, paddingBottom: 32 },
  exito: { fontSize: 20, fontWeight: '800', color: colores.exito, textAlign: 'center' },
  voucher: { alignItems: 'center', gap: 6 },
  nombre: { fontSize: 19, fontWeight: '700', color: colores.texto, textAlign: 'center', marginTop: 6 },
  meta: { color: colores.textoSuave, textAlign: 'center' },
  qr: { padding: 14, backgroundColor: 'white', borderRadius: 12, marginVertical: 10 },
  codigo: { fontSize: 18, fontWeight: '800', letterSpacing: 2, color: colores.primario },
  separador: { height: 1, alignSelf: 'stretch', backgroundColor: colores.borde, marginVertical: 12 },
});
