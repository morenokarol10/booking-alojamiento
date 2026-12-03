/**
 * Mis reservas (guía RDA3 §6.A y §6.C):
 *  - Cancelar solo cuando el backend lo permite (confirmada, del sitio y con
 *    check-in aún no pasado); el backend tiene la última palabra.
 *  - Reembolso 100 % si faltan 48 h o más para el check-in (política del backend).
 *  - Refresco inmediato tras cancelar y anti-rebote del sondeo con epochRef.
 */
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { cancelarReserva, estadoHttp, getMisReservas, mensajeDeError } from '../api/client';
import { useSession } from '../auth/SessionContext';
import { Boton, EstadoBadge, EstadoVacio, estilos as ui } from '../components/ui';
import { colores } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';
import type { Reserva } from '../types';
import { formatoDinero, formatoFecha, puedeCancelar, tieneReembolso } from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'MisReservas'>;

export default function MisReservasScreen({ navigation }: Props) {
  const { sesion, cargando: cargandoSesion, cerrarSesion } = useSession();
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const epochRef = useRef(0); // sube al cancelar/refrescar: descarta respuestas viejas
  const enCurso = useRef(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: sesion
        ? () => (
            <Pressable onPress={() => void cerrarSesion()} hitSlop={10} accessibilityRole="button">
              <Text style={{ color: colores.blanco, fontWeight: '600' }}>Salir</Text>
            </Pressable>
          )
        : undefined,
    });
  }, [navigation, sesion, cerrarSesion]);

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
            ? { ...r, ...actualizada, estado: actualizada.estado || 'cancelada', alojamientoNombre: r.alojamientoNombre, ciudad: r.ciudad }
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
        { text: 'No', style: 'cancel' },
        { text: 'Sí, cancelar', style: 'destructive', onPress: () => void ejecutarCancelacion(reserva) },
      ],
    );
  };

  if (cargandoSesion) {
    return <ActivityIndicator style={{ flex: 1 }} size="large" color={colores.primario} />;
  }
  if (!sesion) {
    return (
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 16 }}>
        <Text style={estilos.centro}>Inicia sesión para ver y gestionar tus reservas.</Text>
        <Boton titulo="Iniciar sesión" onPress={() => navigation.navigate('Login')} />
      </View>
    );
  }
  if (cargando && reservas.length === 0 && !error) {
    return <ActivityIndicator style={{ flex: 1 }} size="large" color={colores.primario} />;
  }

  return (
    <FlatList
      data={reservas}
      keyExtractor={(r, i) => r.id || String(i)}
      contentContainerStyle={reservas.length === 0 ? { flexGrow: 1 } : { padding: 16, gap: 12 }}
      refreshControl={
        <RefreshControl refreshing={refrescando} onRefresh={onRefresh} colors={[colores.primario]} />
      }
      ListEmptyComponent={
        <EstadoVacio
          mensaje={error ?? 'Todavía no tienes reservas.'}
          esError={error !== null}
          onReintentar={() => {
            setCargando(true);
            void cargar();
          }}
        />
      }
      renderItem={({ item }) => {
        const cancelable = puedeCancelar(item);
        return (
          <View style={ui.tarjeta}>
            <View style={ui.fila}>
              <Text style={estilos.nombre} numberOfLines={2}>
                {item.alojamientoNombre ?? 'Alojamiento'}
              </Text>
              <EstadoBadge estado={item.estado} />
            </View>
            {item.ciudad ? <Text style={estilos.meta}>{item.ciudad}</Text> : null}
            <Text style={estilos.fechas}>
              {formatoFecha(item.fechaCheckin)} → {formatoFecha(item.fechaCheckout)}
            </Text>
            <Text style={estilos.meta}>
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
            {item.estado === 'cancelada' && item.montoReembolsado !== null ? (
              <Text style={estilos.meta}>
                Reembolso: {formatoDinero(item.montoReembolsado, item.moneda)}
              </Text>
            ) : null}
            {item.externalOrderId ? (
              <Text style={estilos.meta}>Hecha en Booking: solo se cancela desde Booking.</Text>
            ) : null}

            <View style={estilos.acciones}>
              {item.estado === 'confirmada' ? (
                <Boton
                  titulo="Ver voucher"
                  variante="secundario"
                  estilo={{ flex: 1 }}
                  onPress={() => navigation.navigate('Voucher', { reserva: item })}
                />
              ) : null}
              {cancelable ? (
                <Boton
                  titulo="Cancelar"
                  variante="peligro"
                  estilo={{ flex: 1 }}
                  cargando={cancelando === item.id}
                  deshabilitado={cancelando !== null}
                  onPress={() => confirmarCancelacion(item)}
                />
              ) : null}
            </View>
          </View>
        );
      }}
    />
  );
}

const estilos = StyleSheet.create({
  centro: { textAlign: 'center', color: colores.textoSuave, fontSize: 16 },
  nombre: { fontSize: 16, fontWeight: '700', color: colores.texto, flex: 1, marginRight: 8 },
  meta: { color: colores.textoSuave, marginTop: 2 },
  fechas: { color: colores.texto, fontWeight: '600', marginTop: 8 },
  total: { color: colores.primario, fontWeight: '800', fontSize: 16, marginTop: 6 },
  acciones: { flexDirection: 'row', gap: 10, marginTop: 12 },
});
