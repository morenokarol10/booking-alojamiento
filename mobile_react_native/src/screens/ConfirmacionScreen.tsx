/**
 * Confirmación de UNA reserva (sin carrito): resumen, total cotizado por el
 * backend y un solo POST /api/v1/reservas con Idempotency-Key.
 */
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSession } from '../auth/SessionContext';
import { Aviso, Boton, estilos as ui } from '../components/ui';
import { colores } from '../config';
import { useConfirmarReserva } from '../hooks/useConfirmarReserva';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { formatoDinero, formatoFecha } from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'Confirmacion'>;

export default function ConfirmacionScreen({ route, navigation }: Props) {
  const p = route.params;
  const { sesion, cerrarSesion } = useSession();
  const payload = useMemo(
    () => ({
      alojamientoId: p.alojamientoId,
      tipoHabitacionCodigo: p.tipoHabitacionCodigo,
      cantidadHabitaciones: p.cantidadHabitaciones,
      fechaCheckin: p.fechaCheckin,
      fechaCheckout: p.fechaCheckout,
      numHuespedes: p.numHuespedes,
      cotizacionId: p.cotizacion.cotizacionId,
    }),
    [p],
  );
  const { confirmar, enviando, error, estado } = useConfirmarReserva(payload);

  // El precio cotizado vale ~30 min; después hay que volver a cotizar.
  const venceEn = p.cotizacion.validaHasta ? Date.parse(p.cotizacion.validaHasta) : Number.NaN;
  const [vencida, setVencida] = useState(() => !Number.isNaN(venceEn) && venceEn <= Date.now());
  useEffect(() => {
    if (Number.isNaN(venceEn) || vencida) return;
    const id = setTimeout(() => setVencida(true), Math.max(0, venceEn - Date.now()));
    return () => clearTimeout(id);
  }, [venceEn, vencida]);

  useEffect(() => {
    if (estado === 401) void cerrarSesion(); // token vencido: pedir login de nuevo
  }, [estado, cerrarSesion]);

  const onConfirmar = async () => {
    const reserva = await confirmar();
    if (reserva) navigation.replace('Voucher', { reserva });
  };

  const c = p.cotizacion;
  return (
    <ScrollView contentContainerStyle={estilos.contenedor}>
      <View style={ui.tarjeta}>
        <Text style={ui.titulo}>{p.alojamientoNombre}</Text>
        {p.ciudad ? <Text style={estilos.meta}>{p.ciudad}</Text> : null}
        <View style={estilos.separador} />
        <Dato etiqueta="Entrada" valor={`${formatoFecha(p.fechaCheckin)} · desde 14:00`} />
        <Dato etiqueta="Salida" valor={`${formatoFecha(p.fechaCheckout)} · hasta 11:00`} />
        <Dato
          etiqueta="Habitación"
          valor={`${p.cantidadHabitaciones} × ${p.tipoHabitacionNombre}`}
        />
        <Dato etiqueta="Huéspedes" valor={String(p.numHuespedes)} />
        {c.noches !== null ? <Dato etiqueta="Noches" valor={String(c.noches)} /> : null}
      </View>

      <View style={ui.tarjeta}>
        <Text style={ui.subtitulo}>Detalle del pago</Text>
        {c.subtotal !== null ? <Dato etiqueta="Subtotal" valor={formatoDinero(c.subtotal, c.moneda)} /> : null}
        {c.ivaValor !== null && c.ivaValor > 0 ? (
          <Dato etiqueta={`IVA ${c.ivaPorcentaje ?? ''}%`} valor={formatoDinero(c.ivaValor, c.moneda)} />
        ) : null}
        {c.tasaMunicipal !== null && c.tasaMunicipal > 0 ? (
          <Dato etiqueta="Tasa municipal" valor={formatoDinero(c.tasaMunicipal, c.moneda)} />
        ) : null}
        <View style={[ui.fila, estilos.total]}>
          <Text style={estilos.totalTexto}>Total a pagar</Text>
          <Text style={estilos.totalValor}>{formatoDinero(c.total, c.moneda)}</Text>
        </View>
        <Text style={estilos.meta}>
          Pago simulado con tarjeta de prueba: no se realiza ningún cargo real.
        </Text>
        {c.politica ? <Text style={[estilos.meta, { marginTop: 6 }]}>{c.politica}</Text> : null}
      </View>

      {vencida ? (
        <Aviso tipo="error" texto="El precio cotizado venció. Vuelve atrás para consultar el precio actualizado." />
      ) : null}
      {error ? <Aviso tipo="error" texto={error} /> : null}

      {!sesion ? (
        <>
          <Aviso texto="Inicia sesión o crea tu cuenta para confirmar la reserva." />
          <Boton titulo="Iniciar sesión" onPress={() => navigation.navigate('Login')} />
        </>
      ) : vencida ? (
        <Boton titulo="Volver a cotizar" variante="secundario" onPress={() => navigation.goBack()} />
      ) : (
        <>
          <Text style={estilos.meta}>Reservando como {sesion.usuario.email}</Text>
          <Boton
            titulo={error && estado !== 403 ? 'Reintentar' : 'Confirmar reserva'}
            onPress={onConfirmar}
            cargando={enviando}
            deshabilitado={estado === 403}
          />
        </>
      )}
    </ScrollView>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View style={[ui.fila, { marginBottom: 8, alignItems: 'flex-start' }]}>
      <Text style={{ color: colores.textoSuave, marginRight: 12 }}>{etiqueta}</Text>
      <Text style={{ color: colores.texto, fontWeight: '600', flexShrink: 1, textAlign: 'right' }}>
        {valor}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  contenedor: { padding: 16, gap: 12, paddingBottom: 32 },
  meta: { color: colores.textoSuave, lineHeight: 20 },
  separador: { height: 1, backgroundColor: colores.borde, marginVertical: 12 },
  total: { borderTopWidth: 1, borderTopColor: colores.borde, paddingTop: 10, marginVertical: 8 },
  totalTexto: { fontSize: 17, fontWeight: '700', color: colores.texto },
  totalValor: { fontSize: 20, fontWeight: '800', color: colores.primario },
});
