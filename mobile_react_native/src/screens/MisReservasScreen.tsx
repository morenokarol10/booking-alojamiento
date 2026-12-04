/**
 * Historial de reservas (guía RDA3 §6.A y §6.C):
 *  - Cancelar solo cuando el backend lo permite (confirmada, del sitio y con
 *    check-in aún no pasado); el backend tiene la última palabra.
 *  - Reembolso 100 % si faltan 48 h o más para el check-in (política del backend).
 *  - Refresco inmediato tras cancelar y anti-rebote del sondeo con epochRef.
 *
 * IHC: cada tarjeta muestra foto, fechas y un estado con texto + ícono + color;
 * cancelar pide confirmación y explica antes si habrá reembolso.
 */
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { cancelarReserva, estadoHttp, getCatalogo, getMisReservas, mensajeDeError } from '../api/client';
import { useSession } from '../auth/SessionContext';
import { Boton, Esqueleto, EstadoBadge, EstadoVacio, Foto, estilos as ui } from '../components/ui';
import { colores, espacio, fuentes, radio } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';
import type { Reserva } from '../types';
import { formatoDinero, formatoRango, puedeCancelar, tieneReembolso } from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'MisReservas'>;

export default function MisReservasScreen({ navigation }: Props) {
  const { sesion, cargando: cargandoSesion, cerrarSesion } = useSession();
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const epochRef = useRef(0); // sube al cancelar/refrescar: descarta respuestas viejas
  const enCurso = useRef(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: sesion
        ? () => (
            <Pressable
              onPress={() => void cerrarSesion()}
              hitSlop={10}
              style={estilos.salir}
              accessibilityRole="button"
              accessibilityLabel="Cerrar sesión"
            >
              <Ionicons name="log-out-outline" size={18} color={colores.texto} />
              <Text style={{ color: colores.texto, fontWeight: '600' }}>Salir</Text>
            </Pressable>
          )
        : undefined,
    });
  }, [navigation, sesion, cerrarSesion]);

  // Fotos de las tarjetas: se toman del mismo catálogo público (sin endpoints nuevos).
  useEffect(() => {
    let vigente = true;
    getCatalogo()
      .then((lista) => {
        if (!vigente) return;
        const mapa: Record<string, string> = {};
        for (const a of lista) if (a.imagenUrl) mapa[a.id] = a.imagenUrl;
        setFotos(mapa);
      })
      .catch(() => undefined); // sin foto se muestra el marcador
    return () => {
      vigente = false;
    };
  }, []);

  const cargar = useCallback(
    async (silencioso = false) => {
      if (!sesion || enCurso.current) return;
      enCurso.current = true;
      const epoch = epochRef.current;
      try {
        const datos = await getMisReservas();
        if (epoch !== epochRef.current) return; // llegó tarde: ya se canceló o refrescó
        setReservas(datos);
        setError(null);
      } catch (e) {
        if (estadoHttp(e) === 401) {
          void cerrarSesion();
          return;
        }
        if (!silencioso) setError(mensajeDeError(e));
      } finally {
        enCurso.current = false;
        setCargando(false);
      }
    },
    [sesion, cerrarSesion],
  );

  useFocusEffect(
    useCallback(() => {
      if (!sesion) return;
      void cargar();
      const id = setInterval(() => void cargar(true), 12_000);
      return () => clearInterval(id);
    }, [sesion, cargar]),
  );

  const onRefresh = useCallback(async () => {
    epochRef.current++;
    setRefrescando(true);
    try {
      await cargar();
    } finally {
      setRefrescando(false);
    }
  }, [cargar]);

  const ejecutarCancelacion = async (reserva: Reserva) => {
    epochRef.current++; // ignora cualquier sondeo que ya estaba en vuelo
    setCancelando(reserva.id);
    try {
      const actualizada = await cancelarReserva(reserva.id);
      epochRef.current++;
      setReservas((lista) =>
        lista.map((r) =>
          r.id === reserva.id
            ? {
                ...r,
                ...actualizada,
                estado: actualizada.estado || 'cancelada',
                alojamientoId: r.alojamientoId,
                alojamientoNombre: r.alojamientoNombre,
                ciudad: r.ciudad,
              }
            : r,
        ),
      );
      const reembolso = actualizada.montoReembolsado;
      Alert.alert(
        'Reserva cancelada',
        reembolso !== null && reembolso > 0
          ? `Se reembolsará ${formatoDinero(reembolso, actualizada.moneda)}.`
          : 'La reserva se canceló sin reembolso (faltaban menos de 48 horas).',
      );
    } catch (e) {
      if (estadoHttp(e) === 401) void cerrarSesion();
      Alert.alert('No se pudo cancelar', mensajeDeError(e));
    } finally {
      setCancelando(null);
      void cargar(); // muestra lo que el servidor registró
    }
  };

  const confirmarCancelacion = (reserva: Reserva) => {
    Alert.alert(
      '¿Cancelar la reserva?',
      tieneReembolso(reserva.fechaCheckin)
        ? 'Faltan 48 horas o más para tu llegada: recibirás el reembolso completo.'
        : 'Faltan menos de 48 horas para tu llegada: la cancelación no tiene reembolso.',
      [
        { text: 'No, conservarla', style: 'cancel' },
        { text: 'Sí, cancelar', style: 'destructive', onPress: () => void ejecutarCancelacion(reserva) },
      ],
    );
  };

  if (!cargandoSesion && !sesion) {
    return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <EstadoVacio
          icono="person-circle-outline"
          mensaje="Inicia sesión para ver tus reservas"
          detalle="Aquí verás tus estancias, el código QR para el check-in y podrás cancelar si lo necesitas."
        />
        <View style={{ paddingHorizontal: espacio.xl, paddingBottom: espacio.xxl }}>
          <Boton titulo="Iniciar sesión" icono="log-in-outline" onPress={() => navigation.navigate('Login')} />
        </View>
      </View>
    );
  }
  if (cargandoSesion || (cargando && reservas.length === 0 && !error)) {
    return (
      <View style={{ padding: espacio.l, gap: espacio.m }} accessibilityLabel="Cargando tus reservas">
        {[0, 1, 2].map((i) => (
          <Esqueleto key={i} estilo={{ height: 132, borderRadius: radio.l }} />
        ))}
      </View>
    );
  }

  return (
    <FlatList
      data={reservas}
      keyExtractor={(r, i) => r.id || String(i)}
      contentContainerStyle={reservas.length === 0 ? { flexGrow: 1 } : { padding: espacio.l, gap: espacio.m }}
      refreshControl={
        <RefreshControl
          refreshing={refrescando}
          onRefresh={onRefresh}
          colors={[colores.primario]}
          tintColor={colores.primario}
        />
      }
      ListHeaderComponent={
        reservas.length > 0 ? (
          <Text style={estilos.contador}>
            {reservas.length} {reservas.length === 1 ? 'reserva' : 'reservas'} · desliza hacia abajo para actualizar
          </Text>
        ) : undefined
      }
      ListEmptyComponent={
        error ? (
          <EstadoVacio
            mensaje="No pudimos cargar tus reservas"
            detalle={error}
            esError
            onReintentar={() => {
              setCargando(true);
              void cargar();
            }}
          />
        ) : (
          <View style={{ flex: 1 }}>
            <EstadoVacio
              icono="calendar-outline"
              mensaje="Todavía no tienes reservas"
              detalle="Cuando reserves una estancia aparecerá aquí con su código QR."
            />
            <View style={{ padding: espacio.xl }}>
              <Boton titulo="Explorar alojamientos" icono="search-outline" onPress={() => navigation.popToTop()} />
            </View>
          </View>
        )
      }
      renderItem={({ item }) => {
        const cancelable = puedeCancelar(item);
        const foto = item.alojamientoId ? (fotos[item.alojamientoId] ?? null) : null;
        const verVoucher = () => navigation.navigate('Voucher', { reserva: item, imagenUrl: foto });
        return (
          <View style={[ui.tarjeta, { padding: espacio.m }]}>
            <Pressable
              onPress={verVoucher}
              style={estilos.cabecera}
              accessibilityRole="button"
              accessibilityLabel={`${item.alojamientoNombre ?? 'Alojamiento'}, ${formatoRango(item.fechaCheckin, item.fechaCheckout)}. Ver detalle y código QR`}
            >
              <Foto uri={foto} estilo={estilos.miniatura} etiqueta={item.alojamientoNombre ?? undefined} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={estilos.nombre} numberOfLines={2}>
                  {item.alojamientoNombre ?? 'Alojamiento'}
                </Text>
                {item.ciudad ? (
                  <View style={estilos.fila}>
                    <Ionicons name="location-outline" size={13} color={colores.textoSuave} />
                    <Text style={estilos.meta}>{item.ciudad}</Text>
                  </View>
                ) : null}
                <View style={estilos.fila}>
                  <Ionicons name="calendar-outline" size={13} color={colores.textoSuave} />
                  <Text style={estilos.fechas}>{formatoRango(item.fechaCheckin, item.fechaCheckout)}</Text>
                </View>
                <EstadoBadge estado={item.estado} estadoIntegracion={item.estadoIntegracion} />
              </View>
              <Ionicons name="chevron-forward" size={20} color={colores.textoSuave} />
            </Pressable>

            <View style={estilos.pie}>
              <Text style={estilos.meta} numberOfLines={1}>
                {[
                  item.tipoHabitacionNombre
                    ? `${item.cantidadHabitaciones ?? 1} × ${item.tipoHabitacionNombre}`
                    : null,
                  item.numHuespedes !== null
                    ? `${item.numHuespedes} ${item.numHuespedes === 1 ? 'huésped' : 'huéspedes'}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text style={estilos.total}>{formatoDinero(item.precioTotal, item.moneda)}</Text>
            </View>

            {item.estado === 'cancelada' && item.montoReembolsado !== null ? (
              <Text style={estilos.nota}>
                Reembolso: {formatoDinero(item.montoReembolsado, item.moneda)}
              </Text>
            ) : null}
            {item.externalOrderId ? (
              <Text style={estilos.nota}>Hecha en Booking: solo se cancela desde Booking.</Text>
            ) : null}

            {cancelable ? (
              <Boton
                titulo="Cancelar reserva"
                icono="close-circle-outline"
                variante="peligro"
                estilo={{ marginTop: espacio.m, minHeight: 48 }}
                cargando={cancelando === item.id}
                deshabilitado={cancelando !== null}
                onPress={() => confirmarCancelacion(item)}
              />
            ) : null}
          </View>
        );
      }}
    />
  );
}

const estilos = StyleSheet.create({
  salir: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 4 },
  contador: { color: colores.textoSuave, fontSize: 13 },
  cabecera: { flexDirection: 'row', gap: espacio.m, alignItems: 'center' },
  miniatura: { width: 92, height: 92, borderRadius: radio.m },
  nombre: { fontFamily: fuentes.titulo, fontSize: 17, lineHeight: 23, color: colores.texto },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { color: colores.textoSuave, fontSize: 13, flexShrink: 1 },
  fechas: { color: colores.texto, fontWeight: '600', fontSize: 13 },
  pie: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: espacio.s,
    borderTopWidth: 1,
    borderTopColor: colores.borde,
    marginTop: espacio.m,
    paddingTop: espacio.m,
  },
  total: { color: colores.texto, fontWeight: '800', fontSize: 16 },
  nota: { color: colores.textoSuave, fontSize: 13, marginTop: 6 },
});
