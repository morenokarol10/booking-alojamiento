/**
 * Detalle del alojamiento (guía RDA3 §7 Alojamientos):
 *  - Check-in / Check-out con DateTimePicker (salida ≥ entrada + 1 día).
 *  - noches = max(1, round((salida − entrada) / 1 día)).
 *  - Tipo de habitación construido con los tipos que devuelve la API; un tipo
 *    sin habitaciones libres para esas fechas queda deshabilitado.
 *  - Total estimado = noches × precio del tipo × habitaciones, y luego el total
 *    exacto (con IVA) que cotiza el backend. Nada de precios inventados.
 */
import DateTimePicker from '@react-native-community/datetimepicker';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { cotizar, getAlojamiento, getDisponibilidad, mensajeDeError } from '../api/client';
import { Aviso, Boton, EstadoVacio, estilos as ui } from '../components/ui';
import { colores } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';
import type { AlojamientoDetalle, Cotizacion, TipoHabitacion } from '../types';
import {
  aFechaIso,
  calcularNoches,
  deFechaIso,
  formatoDinero,
  formatoFecha,
  hoyGuayaquil,
  sumarDias,
} from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'Detalle'>;

export default function DetalleScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const { width } = useWindowDimensions();

  const [detalle, setDetalle] = useState<AlojamientoDetalle | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  const hoy = useMemo(() => deFechaIso(hoyGuayaquil()), []);
  const [checkIn, setCheckIn] = useState(() => sumarDias(hoy, 1));
  const [checkOut, setCheckOut] = useState(() => sumarDias(hoy, 3));
  const [selector, setSelector] = useState<'entrada' | 'salida' | null>(null);

  const [tipoCodigo, setTipoCodigo] = useState<string | null>(null);
  const [habitacionesElegidas, setHabitaciones] = useState(1);
  const [huespedesElegidos, setHuespedes] = useState(1);

  // Cada respuesta guarda la "clave" de los datos con que se pidió: si el
  // cliente cambió algo después, la respuesta vieja simplemente no se usa.
  const [disponibilidad, setDisponibilidad] = useState<{
    clave: string;
    datos: Record<string, number | null> | null;
  } | null>(null);
  const [resultadoCotizacion, setResultadoCotizacion] = useState<{
    clave: string;
    cotizacion: Cotizacion | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    let vigente = true;
    getAlojamiento(id)
      .then((datos) => {
        if (!vigente) return;
        setDetalle(datos);
        setError(null);
        const primero =
          datos.tiposHabitacion.find((t) => (t.cantidad ?? 1) > 0) ?? datos.tiposHabitacion[0];
        setTipoCodigo((actual) => actual ?? primero?.codigo ?? null);
        setHuespedes(Math.max(1, Math.min(2, primero?.capacidadAdultos ?? 1)));
      })
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [id, intento]);

  const reintentar = () => {
    setCargando(true);
    setError(null);
    setIntento((n) => n + 1);
  };

  const codigo = detalle?.codigoIntegracion ?? null;
  const fechaIn = aFechaIso(checkIn);
  const fechaOut = aFechaIso(checkOut);
  const noches = calcularNoches(checkIn, checkOut);
  const tipo: TipoHabitacion | null =
    detalle?.tiposHabitacion.find((t) => t.codigo === tipoCodigo) ?? null;

  // Disponibilidad real por tipo para las fechas elegidas.
  const claveDisponibilidad = `${codigo}|${fechaIn}|${fechaOut}`;
  const disponibilidadLista = disponibilidad?.clave === claveDisponibilidad;
  const disponibles = disponibilidadLista ? disponibilidad.datos : null;
  useEffect(() => {
    if (!codigo) return;
    let vigente = true;
    getDisponibilidad(codigo, fechaIn, fechaOut)
      .then((datos) => vigente && setDisponibilidad({ clave: claveDisponibilidad, datos }))
      // Si falla, la cotización informará el problema al cliente.
      .catch(() => vigente && setDisponibilidad({ clave: claveDisponibilidad, datos: null }));
    return () => {
      vigente = false;
    };
  }, [codigo, fechaIn, fechaOut, claveDisponibilidad]);

  const libresTipo = (t: TipoHabitacion): number | null =>
    disponibles ? (disponibles[t.codigo] ?? 0) : t.cantidad;

  // Los contadores nunca superan lo que el tipo elegido permite.
  const maxHabitaciones = Math.max(1, Math.min(10, tipo ? (libresTipo(tipo) ?? 10) : 1));
  const habitaciones = Math.min(habitacionesElegidas, maxHabitaciones);
  const maxHuespedes = tipo?.capacidadAdultos ? tipo.capacidadAdultos * habitaciones : 20;
  const huespedes = Math.min(Math.max(1, huespedesElegidos), maxHuespedes);

  // Cotización exacta (precio + IVA) cada vez que cambia algo, con 400 ms de espera.
  const claveCotizacion = JSON.stringify([codigo, tipoCodigo, fechaIn, fechaOut, habitaciones, huespedes]);
  const cotizacionLista = resultadoCotizacion?.clave === claveCotizacion;
  const cotizacion = cotizacionLista ? resultadoCotizacion.cotizacion : null;
  const errorCotizacion = cotizacionLista ? resultadoCotizacion.error : null;
  const cotizando = !cotizacionLista && !!codigo && !!tipoCodigo;
  useEffect(() => {
    if (!codigo || !tipoCodigo) return;
    let vigente = true;
    const timer = setTimeout(() => {
      cotizar({
        codigoIntegracion: codigo,
        tipoHabitacionCodigo: tipoCodigo,
        fechaInicio: fechaIn,
        fechaFin: fechaOut,
        cantidadHabitaciones: habitaciones,
        adultos: huespedes,
      })
        .then(
          (c) =>
            vigente &&
            setResultadoCotizacion({
              clave: claveCotizacion,
              cotizacion: c,
              error: c.estaDisponible
                ? null
                : 'No hay habitaciones suficientes de este tipo para esas fechas.',
            }),
        )
        .catch(
          (e: unknown) =>
            vigente &&
            setResultadoCotizacion({ clave: claveCotizacion, cotizacion: null, error: mensajeDeError(e) }),
        );
    }, 400);
    return () => {
      vigente = false;
      clearTimeout(timer);
    };
  }, [claveCotizacion, codigo, tipoCodigo, fechaIn, fechaOut, habitaciones, huespedes]);

  const elegirFecha = (fecha: Date) => {
    if (selector === 'entrada') {
      setCheckIn(fecha);
      if (calcularNoches(fecha, checkOut) < 1 || checkOut <= fecha) setCheckOut(sumarDias(fecha, 1));
    } else if (selector === 'salida') {
      setCheckOut(fecha);
    }
    setSelector(null);
  };

  if (cargando && !detalle) {
    return <ActivityIndicator style={{ flex: 1 }} size="large" color={colores.primario} />;
  }
  if (!detalle) {
    return <EstadoVacio mensaje={error ?? 'No se encontró el alojamiento.'} esError onReintentar={reintentar} />;
  }

  const estimado =
    tipo?.precioNoche != null ? noches * tipo.precioNoche * habitaciones : null;
  const puedeReservar =
    !!cotizacion &&
    cotizacion.estaDisponible &&
    !cotizando &&
    !errorCotizacion &&
    !!tipo &&
    !!detalle.codigoIntegracion;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      {detalle.imagenes.length > 0 ? (
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
          {detalle.imagenes.map((url) => (
            <Image key={url} source={{ uri: url }} style={{ width, height: 230 }} resizeMode="cover" />
          ))}
        </ScrollView>
      ) : null}

      <View style={estilos.seccion}>
        <Text style={ui.titulo}>{detalle.nombre}</Text>
        <Text style={estilos.meta}>
          {[detalle.ciudad, detalle.direccion].filter(Boolean).join(' · ')}
        </Text>
        {detalle.descripcion ? <Text style={estilos.parrafo}>{detalle.descripcion}</Text> : null}
        {detalle.servicios.length > 0 ? (
          <View style={estilos.chips}>
            {detalle.servicios.map((s) => (
              <View key={s} style={estilos.chipInfo}>
                <Text style={estilos.chipInfoTexto}>{s}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {/* Fechas */}
      <View style={[ui.tarjeta, estilos.bloque]}>
        <Text style={ui.subtitulo}>Fechas de tu estancia</Text>
        <View style={estilos.filaFechas}>
          <CampoFecha etiqueta="Entrada (desde 14:00)" valor={fechaIn} onPress={() => setSelector('entrada')} />
          <CampoFecha etiqueta="Salida (hasta 11:00)" valor={fechaOut} onPress={() => setSelector('salida')} />
        </View>
        <Text style={estilos.meta}>
          {noches} {noches === 1 ? 'noche' : 'noches'}
        </Text>
        {selector ? (
          <DateTimePicker
            value={selector === 'entrada' ? checkIn : checkOut}
            mode="date"
            minimumDate={selector === 'entrada' ? hoy : sumarDias(checkIn, 1)}
            onValueChange={(_evento, fecha) => elegirFecha(fecha)}
            onDismiss={() => setSelector(null)}
          />
        ) : null}
      </View>

      {/* Tipo de habitación */}
      <View style={[ui.tarjeta, estilos.bloque]}>
        <Text style={ui.subtitulo}>Tipo de habitación</Text>
        {detalle.tiposHabitacion.length === 0 ? (
          <Text style={estilos.meta}>Este alojamiento no informa tipos de habitación.</Text>
        ) : (
          detalle.tiposHabitacion.map((t) => {
            const libres = libresTipo(t);
            const agotado = libres !== null && libres <= 0;
            const elegido = t.codigo === tipoCodigo;
            return (
              <Pressable
                key={t.codigo}
                disabled={agotado}
                onPress={() => setTipoCodigo(t.codigo)}
                accessibilityRole="radio"
                accessibilityState={{ checked: elegido, disabled: agotado }}
                style={[estilos.tipo, elegido && estilos.tipoElegido, agotado && { opacity: 0.45 }]}
              >
                <View style={ui.fila}>
                  <Text style={estilos.tipoNombre}>{t.nombre}</Text>
                  <Text style={estilos.tipoPrecio}>
                    {t.precioNoche !== null ? `${formatoDinero(t.precioNoche, detalle.moneda)}/noche` : 'Precio no disponible'}
                  </Text>
                </View>
                <Text style={estilos.meta}>
                  {[
                    t.descripcionCamas ?? (t.camas ? `${t.camas} ${t.camas === 1 ? 'cama' : 'camas'}` : null),
                    t.capacidadAdultos ? `hasta ${t.capacidadAdultos} ${t.capacidadAdultos === 1 ? 'adulto' : 'adultos'}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {!disponibilidadLista ? (
                  <Text style={estilos.meta}>Consultando disponibilidad…</Text>
                ) : disponibles ? (
                  <Text style={[estilos.libres, agotado && { color: colores.error }]}>
                    {agotado
                      ? 'Sin disponibilidad para estas fechas'
                      : `${libres} ${libres === 1 ? 'habitación libre' : 'habitaciones libres'}`}
                  </Text>
                ) : null}
              </Pressable>
            );
          })
        )}

        <Contador
          etiqueta="Habitaciones"
          valor={habitaciones}
          minimo={1}
          maximo={maxHabitaciones}
          onCambio={setHabitaciones}
        />
        <Contador
          etiqueta={`Huéspedes (máx. ${maxHuespedes})`}
          valor={huespedes}
          minimo={1}
          maximo={maxHuespedes}
          onCambio={setHuespedes}
        />
      </View>

      {/* Precio */}
      <View style={[ui.tarjeta, estilos.bloque]}>
        <Text style={ui.subtitulo}>Precio</Text>
        {estimado !== null && tipo ? (
          <Linea
            texto={`${noches} ${noches === 1 ? 'noche' : 'noches'} × ${formatoDinero(tipo.precioNoche, detalle.moneda)} × ${habitaciones} ${habitaciones === 1 ? 'hab.' : 'habs.'}`}
            valor={formatoDinero(estimado, detalle.moneda)}
          />
        ) : null}
        {cotizando ? (
          <View style={estilos.cotizando}>
            <ActivityIndicator color={colores.primario} />
            <Text style={estilos.meta}>Consultando precio y disponibilidad…</Text>
          </View>
        ) : null}
        {cotizacion && !errorCotizacion ? (
          <>
            {cotizacion.ivaValor !== null && cotizacion.ivaValor > 0 ? (
              <Linea
                texto={`IVA ${cotizacion.ivaPorcentaje ?? ''}%`}
                valor={formatoDinero(cotizacion.ivaValor, cotizacion.moneda)}
              />
            ) : null}
            {cotizacion.tasaMunicipal !== null && cotizacion.tasaMunicipal > 0 ? (
              <Linea texto="Tasa municipal" valor={formatoDinero(cotizacion.tasaMunicipal, cotizacion.moneda)} />
            ) : null}
            <View style={estilos.total}>
              <Text style={estilos.totalTexto}>Total</Text>
              <Text style={estilos.totalValor}>{formatoDinero(cotizacion.total, cotizacion.moneda)}</Text>
            </View>
          </>
        ) : null}
        {errorCotizacion ? <Aviso tipo="error" texto={errorCotizacion} /> : null}
        {detalle.politicaCancelacion ? (
          <Text style={[estilos.meta, { marginTop: 8 }]}>{detalle.politicaCancelacion}</Text>
        ) : null}
      </View>

      <View style={estilos.bloque}>
        <Boton
          titulo="Reservar"
          deshabilitado={!puedeReservar}
          onPress={() => {
            if (!cotizacion || !tipo) return;
            navigation.navigate('Confirmacion', {
              alojamientoId: detalle.id,
              alojamientoNombre: detalle.nombre,
              ciudad: detalle.ciudad,
              tipoHabitacionCodigo: tipo.codigo,
              tipoHabitacionNombre: tipo.nombre,
              fechaCheckin: fechaIn,
              fechaCheckout: fechaOut,
              cantidadHabitaciones: habitaciones,
              numHuespedes: huespedes,
              cotizacion,
            });
          }}
        />
      </View>
    </ScrollView>
  );
}

function CampoFecha({ etiqueta, valor, onPress }: { etiqueta: string; valor: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={estilos.campoFecha}
      accessibilityRole="button"
      accessibilityLabel={`${etiqueta}: ${formatoFecha(valor)}. Cambiar`}
    >
      <Text style={ui.etiqueta}>{etiqueta}</Text>
      <Text style={estilos.fechaTexto}>{formatoFecha(valor)}</Text>
    </Pressable>
  );
}

function Contador({
  etiqueta,
  valor,
  minimo,
  maximo,
  onCambio,
}: {
  etiqueta: string;
  valor: number;
  minimo: number;
  maximo: number;
  onCambio: (v: number) => void;
}) {
  return (
    <View style={[ui.fila, { marginTop: 12 }]}>
      <Text style={{ color: colores.texto, fontSize: 15 }}>{etiqueta}</Text>
      <View style={estilos.contador}>
        <Pressable
          onPress={() => onCambio(Math.max(minimo, valor - 1))}
          disabled={valor <= minimo}
          style={[estilos.botonContador, valor <= minimo && { opacity: 0.35 }]}
          accessibilityRole="button"
          accessibilityLabel={`Menos ${etiqueta}`}
        >
          <Text style={estilos.botonContadorTexto}>−</Text>
        </Pressable>
        <Text style={estilos.valorContador} accessibilityLiveRegion="polite">
          {valor}
        </Text>
        <Pressable
          onPress={() => onCambio(Math.min(maximo, valor + 1))}
          disabled={valor >= maximo}
          style={[estilos.botonContador, valor >= maximo && { opacity: 0.35 }]}
          accessibilityRole="button"
          accessibilityLabel={`Más ${etiqueta}`}
        >
          <Text style={estilos.botonContadorTexto}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Linea({ texto, valor }: { texto: string; valor: string }) {
  return (
    <View style={[ui.fila, { marginBottom: 6 }]}>
      <Text style={{ color: colores.textoSuave, flex: 1, marginRight: 8 }}>{texto}</Text>
      <Text style={{ color: colores.texto }}>{valor}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  seccion: { padding: 16, gap: 6 },
  bloque: { marginHorizontal: 16, marginTop: 12 },
  meta: { color: colores.textoSuave, lineHeight: 20 },
  parrafo: { color: colores.texto, lineHeight: 21, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chipInfo: { backgroundColor: colores.primarioSuave, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipInfoTexto: { color: colores.primario, fontSize: 13 },
  filaFechas: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  campoFecha: {
    flex: 1,
    borderWidth: 1,
    borderColor: colores.borde,
    borderRadius: 8,
    padding: 10,
  },
  fechaTexto: { fontSize: 15, fontWeight: '600', color: colores.texto },
  tipo: { borderWidth: 1, borderColor: colores.borde, borderRadius: 10, padding: 12, marginBottom: 8, gap: 2 },
  tipoElegido: { borderColor: colores.primario, borderWidth: 2, backgroundColor: colores.primarioSuave },
  tipoNombre: { fontWeight: '700', color: colores.texto, fontSize: 15, flex: 1, marginRight: 8 },
  tipoPrecio: { fontWeight: '700', color: colores.primario },
  libres: { color: colores.exito, fontWeight: '600', marginTop: 2 },
  contador: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  botonContador: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colores.primario,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botonContadorTexto: { color: colores.primario, fontSize: 20, fontWeight: '700' },
  valorContador: { minWidth: 24, textAlign: 'center', fontSize: 17, fontWeight: '700', color: colores.texto },
  cotizando: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 6 },
  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colores.borde,
    paddingTop: 10,
    marginTop: 4,
  },
  totalTexto: { fontSize: 17, fontWeight: '700', color: colores.texto },
  totalValor: { fontSize: 19, fontWeight: '800', color: colores.primario },
});
