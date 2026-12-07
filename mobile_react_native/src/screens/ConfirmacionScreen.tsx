/**
 * Confirmación de UNA reserva (sin carrito): resumen, total cotizado por el
 * backend y un solo POST /api/v1/reservas con Idempotency-Key.
 *
 * IHC: el cliente revisa todo antes de comprometerse (reconocer en vez de
 * recordar), el botón principal muestra el total exacto y queda fijo abajo,
 * y los errores dicen qué pasó y qué hacer.
 *
 * Resiliencia (Semana 16.3): si el servidor falla de forma transitoria la app
 * reintenta sola con la misma Idempotency-Key y lo dice en pantalla; distingue
 * "en curso", "resultado incierto", "sesión vencida" y "rechazado".
 */
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../auth/SessionContext';
import { Aviso, Boton, Foto, NombreIcono, estilos as ui } from '../components/ui';
import { colores, espacio, fuentes, radio, sombraTarjeta } from '../config';
import { useConfirmarReserva } from '../hooks/useConfirmarReserva';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { formatoDinero, formatoFecha } from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'Confirmacion'>;

export default function ConfirmacionScreen({ route, navigation }: Props) {
  const p = route.params;
  const insets = useSafeAreaInsets();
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
  const { confirmar, enviando, error, estado, fase, progreso, limpiarAvisoSesion } =
    useConfirmarReserva(payload);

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

  // Al volver de iniciar sesión, se quita el aviso de sesión vencida. La clave
  // de idempotencia se conserva: confirmar ahora devuelve el estado real.
  useEffect(() => {
    if (sesion) limpiarAvisoSesion();
  }, [sesion, limpiarAvisoSesion]);

  const onConfirmar = async () => {
    const reserva = await confirmar();
    if (reserva) navigation.replace('Voucher', { reserva, imagenUrl: p.imagenUrl, recienCreada: true });
  };

  const c = p.cotizacion;
  const noches = c.noches;
  return (
    <View style={{ flex: 1, backgroundColor: colores.fondo }}>
      <ScrollView contentContainerStyle={[estilos.contenedor, { paddingBottom: 140 + insets.bottom }]}>
        {/* Alojamiento */}
        <View style={[ui.tarjeta, estilos.cabecera]}>
          <Foto uri={p.imagenUrl} estilo={estilos.miniatura} etiqueta={p.alojamientoNombre} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={estilos.nombre} numberOfLines={2}>
              {p.alojamientoNombre}
            </Text>
            {p.ciudad ? (
              <View style={estilos.fila}>
                <Ionicons name="location-outline" size={14} color={colores.textoSuave} />
                <Text style={estilos.meta}>{p.ciudad}</Text>
              </View>
            ) : null}
            <Text style={estilos.meta}>
              {p.cantidadHabitaciones} × {p.tipoHabitacionNombre}
            </Text>
          </View>
        </View>

        {/* Estancia */}
        <View style={ui.tarjeta}>
          <Text style={ui.subtitulo} accessibilityRole="header">
            Tu estancia
          </Text>
          <View style={estilos.fechas}>
            <View style={estilos.fecha}>
              <Text style={ui.etiqueta}>Entrada</Text>
              <Text style={estilos.fechaValor}>{formatoFecha(p.fechaCheckin)}</Text>
              <Text style={estilos.meta}>desde 14:00</Text>
            </View>
            <View style={estilos.flecha}>
              <Ionicons name="arrow-forward" size={18} color={colores.primario} />
            </View>
            <View style={estilos.fecha}>
              <Text style={ui.etiqueta}>Salida</Text>
              <Text style={estilos.fechaValor}>{formatoFecha(p.fechaCheckout)}</Text>
              <Text style={estilos.meta}>hasta 11:00</Text>
            </View>
          </View>
          <View style={estilos.chips}>
            {noches !== null ? <Chip icono="moon-outline" texto={`${noches} ${noches === 1 ? 'noche' : 'noches'}`} /> : null}
            <Chip
              icono="people-outline"
              texto={`${p.numHuespedes} ${p.numHuespedes === 1 ? 'huésped' : 'huéspedes'}`}
            />
            <Chip
              icono="bed-outline"
              texto={`${p.cantidadHabitaciones} ${p.cantidadHabitaciones === 1 ? 'habitación' : 'habitaciones'}`}
            />
          </View>
        </View>

        {/* Pago */}
        <View style={ui.tarjeta}>
          <Text style={ui.subtitulo} accessibilityRole="header">
            Detalle del pago
          </Text>
          {c.subtotal !== null ? (
            <Dato
              etiqueta={c.precioNoche !== null && noches !== null
                ? `${formatoDinero(c.precioNoche, c.moneda)} × ${noches} ${noches === 1 ? 'noche' : 'noches'}`
                : 'Subtotal'}
              valor={formatoDinero(c.subtotal, c.moneda)}
            />
          ) : null}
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
          <View style={[estilos.fila, { alignItems: 'flex-start', marginTop: espacio.s }]}>
            <Ionicons name="card-outline" size={16} color={colores.textoSuave} />
            <Text style={[estilos.meta, { flex: 1 }]}>
              Pago simulado con tarjeta de prueba: no se realiza ningún cargo real.
            </Text>
          </View>
          {c.politica ? (
            <View style={[estilos.fila, { alignItems: 'flex-start', marginTop: espacio.s }]}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colores.exito} />
              <Text style={[estilos.meta, { flex: 1 }]}>{c.politica}</Text>
            </View>
          ) : null}
        </View>

        {vencida ? (
          <Aviso tipo="aviso" texto="El precio cotizado venció. Vuelve atrás para consultar el precio actualizado." />
        ) : null}
        {fase === 'reintentando' && progreso ? (
          <Aviso
            tipo="aviso"
            texto={`El servidor está tardando en responder. Reintentando (intento ${progreso.intento} de ${progreso.total})… No cierres la app: tu reserva no se duplicará.`}
          />
        ) : null}
        {error ? <Aviso tipo={fase === 'incierto' || fase === 'sesion' ? 'aviso' : 'error'} texto={error} /> : null}
        {!sesion ? <Aviso texto="Inicia sesión o crea tu cuenta para confirmar la reserva." /> : null}
      </ScrollView>

      {/* Acción principal fija */}
      <View style={[estilos.barra, { paddingBottom: insets.bottom + espacio.m }]}>
        {!sesion ? (
          <Boton titulo="Iniciar sesión para reservar" icono="log-in-outline" onPress={() => navigation.navigate('Login')} />
        ) : vencida ? (
          <Boton titulo="Volver a cotizar" icono="refresh" variante="contorno" onPress={() => navigation.goBack()} />
        ) : (
          <>
            <Text style={[estilos.meta, { textAlign: 'center' }]} numberOfLines={1}>
              Reservando como {sesion.usuario.email}
            </Text>
            {fase === 'rechazado' && estado !== 403 ? (
              <Boton
                titulo="Volver a elegir"
                icono="arrow-back"
                variante="contorno"
                onPress={() => navigation.goBack()}
              />
            ) : (
              <Boton
                titulo={
                  fase === 'incierto'
                    ? 'Reintentar'
                    : fase === 'reintentando'
                      ? 'Reintentando…'
                      : `Confirmar y pagar ${formatoDinero(c.total, c.moneda)}`
                }
                icono={fase === 'incierto' ? 'refresh' : 'lock-closed-outline'}
                onPress={onConfirmar}
                cargando={enviando}
                deshabilitado={estado === 403}
              />
            )}
            {fase === 'incierto' ? (
              <Boton
                titulo="Revisar Mis reservas"
                icono="list-outline"
                variante="contorno"
                onPress={() => navigation.navigate('MisReservas')}
              />
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

function Chip({ icono, texto }: { icono: NombreIcono; texto: string }) {
  return (
    <View style={estilos.chip}>
      <Ionicons name={icono} size={14} color={colores.primarioOscuro} />
      <Text style={estilos.chipTexto}>{texto}</Text>
    </View>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View style={[ui.fila, { marginBottom: 8, alignItems: 'flex-start' }]}>
      <Text style={{ color: colores.textoSuave, marginRight: 12, flexShrink: 1 }}>{etiqueta}</Text>
      <Text style={{ color: colores.texto, fontWeight: '600' }}>{valor}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  contenedor: { padding: espacio.l, gap: espacio.m },
  cabecera: { flexDirection: 'row', gap: espacio.m, alignItems: 'center', padding: espacio.m },
  miniatura: { width: 84, height: 84, borderRadius: radio.m },
  nombre: { fontFamily: fuentes.titulo, fontSize: 19, lineHeight: 25, color: colores.texto },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { color: colores.textoSuave, lineHeight: 20 },
  fechas: { flexDirection: 'row', alignItems: 'center', gap: espacio.s },
  fecha: {
    flex: 1,
    backgroundColor: colores.fondo,
    borderRadius: radio.m,
    padding: espacio.m,
    borderWidth: 1,
    borderColor: colores.borde,
  },
  fechaValor: { fontWeight: '700', color: colores.texto, fontSize: 14 },
  flecha: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colores.primarioSuave,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: espacio.s, marginTop: espacio.m },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colores.primarioSuave,
    borderRadius: radio.total,
    paddingHorizontal: espacio.m,
    paddingVertical: 6,
  },
  chipTexto: { color: colores.primarioOscuro, fontSize: 13, fontWeight: '600' },
  total: { borderTopWidth: 1, borderTopColor: colores.borde, paddingTop: espacio.m, marginTop: 4 },
  totalTexto: { fontSize: 17, fontWeight: '700', color: colores.texto },
  totalValor: { fontSize: 22, fontWeight: '800', color: colores.texto },
  barra: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: espacio.s,
    paddingHorizontal: espacio.l,
    paddingTop: espacio.m,
    backgroundColor: colores.superficie,
    borderTopWidth: 1,
    borderTopColor: colores.borde,
    ...sombraTarjeta,
  },
});
