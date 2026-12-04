/**
 * Detalle del alojamiento (guía RDA3 §7 Alojamientos):
 *  - Check-in / Check-out: calendario de rango + DateTimePicker (salida ≥ entrada + 1 día).
 *  - noches = max(1, round((salida − entrada) / 1 día)).
 *  - Tipo de habitación construido con los tipos que devuelve la API; un tipo
 *    sin habitaciones libres para esas fechas queda deshabilitado.
 *  - Total estimado = noches × precio del tipo × habitaciones, y luego el total
 *    exacto (con IVA) que cotiza el backend. Nada de precios inventados.
 *
 * IHC: la acción principal ("Reservar") siempre visible en una barra fija con
 * el total; el resumen se actualiza en vivo (visibilidad del estado); límites
 * que impiden elegir combinaciones imposibles (prevención de errores).
 */
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cotizar, getAlojamiento, getDisponibilidad, mensajeDeError } from '../api/client';
import CalendarioRango from '../components/CalendarioRango';
import { Aviso, Boton, Esqueleto, EstadoVacio, Foto, NombreIcono, estilos as ui } from '../components/ui';
import { colores, espacio, fuentes, radio, sombraTarjeta } from '../config';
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

/** Ícono para cada servicio conocido; el resto lleva un check. */
function iconoServicio(servicio: string): NombreIcono {
  const s = servicio.toLowerCase();
  if (s.includes('wifi') || s.includes('internet')) return 'wifi';
  if (s.includes('desayuno')) return 'cafe-outline';
  if (s.includes('parque') || s.includes('garaje')) return 'car-outline';
  if (s.includes('piscina')) return 'water-outline';
  if (s.includes('24') || s.includes('recepci')) return 'time-outline';
  if (s.includes('gimnasio')) return 'barbell-outline';
  if (s.includes('mascota')) return 'paw-outline';
  if (s.includes('mar') || s.includes('playa')) return 'sunny-outline';
  return 'checkmark-circle-outline';
}

export default function DetalleScreen({ route, navigation }: Props) {
  const { id, nombre } = route.params;
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [detalle, setDetalle] = useState<AlojamientoDetalle | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [fotoActual, setFotoActual] = useState(0);
  const [verMas, setVerMas] = useState(false);

  const hoy = useMemo(() => deFechaIso(hoyGuayaquil()), []);
  const [checkIn, setCheckIn] = useState(() => sumarDias(hoy, 1));
  const [checkOut, setCheckOut] = useState(() => sumarDias(hoy, 3));
  const [selector, setSelector] = useState<'entrada' | 'salida' | null>(null);
  const [claveCalendario, setClaveCalendario] = useState(0); // remonta el calendario al usar el selector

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
                : 'No hay habitaciones suficientes de este tipo para esas fechas. Prueba otras fechas u otro tipo.',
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

  const cambiarFechas = (entrada: Date, salida: Date) => {
    setCheckIn(entrada);
    setCheckOut(salida > entrada ? salida : sumarDias(entrada, 1));
  };

  const elegirConSelector = (fecha: Date) => {
    if (selector === 'entrada') {
      cambiarFechas(fecha, checkOut > fecha ? checkOut : sumarDias(fecha, 1));
    } else if (selector === 'salida') {
      cambiarFechas(checkIn, fecha);
    }
    setSelector(null);
    setClaveCalendario((n) => n + 1);
  };

  const alDeslizarFotos = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setFotoActual(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)));
  };

  const botonVolver = (
    <Pressable
      onPress={() => navigation.goBack()}
      style={[estilos.botonFlotante, { top: insets.top + espacio.s }]}
      accessibilityRole="button"
      accessibilityLabel="Volver al catálogo"
      hitSlop={6}
    >
      <Ionicons name="chevron-back" size={24} color={colores.texto} />
    </Pressable>
  );

  if (cargando && !detalle) {
    return (
      <View style={{ flex: 1, backgroundColor: colores.fondo }} accessibilityLabel="Cargando alojamiento">
        <Esqueleto estilo={{ height: 300, borderRadius: 0 }} />
        <View style={{ padding: espacio.l, gap: espacio.m }}>
          <Esqueleto estilo={{ height: 28, width: '75%' }} />
          <Esqueleto estilo={{ height: 16, width: '45%' }} />
          <Esqueleto estilo={{ height: 60 }} />
          <Esqueleto estilo={{ height: 220 }} />
        </View>
        {botonVolver}
      </View>
    );
  }
  if (!detalle) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top + 56 }}>
        <EstadoVacio
          mensaje={`No pudimos abrir ${nombre}`}
          detalle={error ?? 'No se encontró el alojamiento.'}
          esError
          onReintentar={reintentar}
        />
        {botonVolver}
      </View>
    );
  }

  const estimado = tipo?.precioNoche != null ? noches * tipo.precioNoche * habitaciones : null;
  const puedeReservar =
    !!cotizacion && cotizacion.estaDisponible && !cotizando && !errorCotizacion && !!tipo && !!codigo;
  const textoNoches = `${noches} ${noches === 1 ? 'noche' : 'noches'}`;
  const textoHuespedes = `${huespedes} ${huespedes === 1 ? 'huésped' : 'huéspedes'}`;

  return (
    <View style={{ flex: 1, backgroundColor: colores.fondo }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        {/* Galería */}
        <View>
          {detalle.imagenes.length > 0 ? (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={alDeslizarFotos}
              accessibilityLabel={`Galería de fotos, ${detalle.imagenes.length} fotos`}
            >
              {detalle.imagenes.map((url) => (
                <Foto key={url} uri={url} estilo={{ width, height: 300 }} etiqueta={detalle.nombre} />
              ))}
            </ScrollView>
          ) : (
            <Foto uri={null} estilo={{ width, height: 220 }} />
          )}
          {detalle.imagenes.length > 1 ? (
            <View style={estilos.contadorFotos}>
              <Text style={estilos.contadorFotosTexto}>
                {fotoActual + 1} / {detalle.imagenes.length}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Información */}
        <View style={estilos.hoja}>
          <Text style={estilos.nombre} accessibilityRole="header">
            {detalle.nombre}
          </Text>
          <View style={estilos.lugar}>
            <Ionicons name="location-outline" size={16} color={colores.textoSuave} />
            <Text style={estilos.meta}>{[detalle.direccion, detalle.ciudad].filter(Boolean).join(', ')}</Text>
          </View>
          {detalle.precio !== null ? (
            <Text style={estilos.precio}>
              Desde {formatoDinero(detalle.precio, detalle.moneda)}
              <Text style={estilos.porNoche}> /noche</Text>
            </Text>
          ) : null}
          {detalle.descripcion ? (
            <Pressable
              onPress={() => setVerMas((v) => !v)}
              accessibilityRole="button"
              accessibilityHint={verMas ? 'Muestra menos texto' : 'Muestra la descripción completa'}
            >
              <Text style={estilos.parrafo} numberOfLines={verMas ? undefined : 3}>
                {detalle.descripcion}
              </Text>
              {detalle.descripcion.length > 120 ? (
                <Text style={estilos.enlace}>{verMas ? 'Ver menos' : 'Ver más'}</Text>
              ) : null}
            </Pressable>
          ) : null}
          {detalle.servicios.length > 0 ? (
            <View style={estilos.servicios}>
              {detalle.servicios.map((s) => (
                <View key={s} style={estilos.servicio}>
                  <Ionicons name={iconoServicio(s)} size={16} color={colores.primarioOscuro} />
                  <Text style={estilos.servicioTexto}>{s}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* Fechas */}
        <View style={[ui.tarjeta, estilos.bloque]}>
          <Text style={ui.subtitulo} accessibilityRole="header">
            Selecciona tus fechas
          </Text>
          <CalendarioRango
            key={claveCalendario}
            checkIn={checkIn}
            checkOut={checkOut}
            minimo={hoy}
            onCambio={cambiarFechas}
          />
          <View style={estilos.filaFechas}>
            <CampoFecha
              etiqueta="Entrada · 14:00"
              valor={fechaIn}
              onPress={() => setSelector('entrada')}
            />
            <CampoFecha
              etiqueta="Salida · 11:00"
              valor={fechaOut}
              onPress={() => setSelector('salida')}
            />
          </View>
          {selector ? (
            <DateTimePicker
              value={selector === 'entrada' ? checkIn : checkOut}
              mode="date"
              minimumDate={selector === 'entrada' ? hoy : sumarDias(checkIn, 1)}
              onValueChange={(_evento, fecha) => elegirConSelector(fecha)}
              onDismiss={() => setSelector(null)}
            />
          ) : null}
        </View>

        {/* Habitación y huéspedes */}
        <View style={[ui.tarjeta, estilos.bloque]}>
          <Text style={ui.subtitulo} accessibilityRole="header">
            Elige tu habitación
          </Text>
          {detalle.tiposHabitacion.length === 0 ? (
            <Text style={estilos.meta}>Este alojamiento no informa tipos de habitación.</Text>
          ) : (
            <View accessibilityRole="radiogroup" style={{ gap: espacio.s }}>
              {detalle.tiposHabitacion.map((t) => {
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
                    accessibilityLabel={`${t.nombre}, ${t.precioNoche !== null ? `${formatoDinero(t.precioNoche)} por noche` : 'precio no disponible'}${agotado ? ', sin disponibilidad' : ''}`}
                    style={[estilos.tipo, elegido && estilos.tipoElegido, agotado && { opacity: 0.5 }]}
                  >
                    <Ionicons
                      name={elegido ? 'radio-button-on' : 'radio-button-off'}
                      size={22}
                      color={elegido ? colores.primario : colores.textoSuave}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={ui.fila}>
                        <Text style={estilos.tipoNombre}>{t.nombre}</Text>
                        <Text style={estilos.tipoPrecio}>
                          {t.precioNoche !== null ? formatoDinero(t.precioNoche, detalle.moneda) : '—'}
                        </Text>
                      </View>
                      <View style={estilos.tipoDatos}>
                        {t.descripcionCamas || t.camas ? (
                          <Dato
                            icono="bed-outline"
                            texto={t.descripcionCamas ?? `${t.camas} ${t.camas === 1 ? 'cama' : 'camas'}`}
                          />
                        ) : null}
                        {t.capacidadAdultos ? (
                          <Dato
                            icono="people-outline"
                            texto={`hasta ${t.capacidadAdultos} ${t.capacidadAdultos === 1 ? 'adulto' : 'adultos'}`}
                          />
                        ) : null}
                      </View>
                      {!disponibilidadLista ? (
                        <Text style={estilos.meta}>Consultando disponibilidad…</Text>
                      ) : disponibles ? (
                        <Text style={[estilos.libres, agotado && { color: colores.error }]}>
                          {agotado
                            ? 'Sin disponibilidad para estas fechas'
                            : `${libres} ${libres === 1 ? 'habitación libre' : 'habitaciones libres'}`}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={estilos.separador} />
          <Contador
            etiqueta="Habitaciones"
            ayuda={`Máximo ${maxHabitaciones}`}
            valor={habitaciones}
            minimo={1}
            maximo={maxHabitaciones}
            onCambio={setHabitaciones}
          />
          <Contador
            etiqueta="Adultos"
            ayuda={`Máximo ${maxHuespedes} con ${habitaciones} ${habitaciones === 1 ? 'habitación' : 'habitaciones'}`}
            valor={huespedes}
            minimo={1}
            maximo={maxHuespedes}
            onCambio={setHuespedes}
          />
        </View>

        {/* Resumen */}
        <View style={[ui.tarjeta, estilos.bloque]} accessibilityLiveRegion="polite">
          <Text style={estilos.resumenTitulo}>
            <Text style={{ fontWeight: '700' }}>Resumen de la reserva</Text>
            <Text style={estilos.meta}>  ·  {textoNoches}  ·  {textoHuespedes}</Text>
          </Text>
          {estimado !== null && tipo ? (
            <Linea
              texto={`${textoNoches} × ${formatoDinero(tipo.precioNoche, detalle.moneda)} × ${habitaciones} ${habitaciones === 1 ? 'hab.' : 'habs.'}`}
              valor={formatoDinero(cotizacion?.subtotal ?? estimado, detalle.moneda)}
            />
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
          {cotizando ? (
            <View style={estilos.cotizando}>
              <ActivityIndicator color={colores.primario} />
              <Text style={estilos.meta}>Calculando el precio final…</Text>
            </View>
          ) : null}
          {errorCotizacion ? <Aviso tipo="error" texto={errorCotizacion} /> : null}
          {detalle.politicaCancelacion ? (
            <View style={[estilos.lugar, { marginTop: espacio.m, alignItems: 'flex-start' }]}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colores.exito} />
              <Text style={[estilos.meta, { flex: 1 }]}>{detalle.politicaCancelacion}</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Barra fija: el total y la acción principal siempre a la vista */}
      <View style={[estilos.barraReserva, { paddingBottom: insets.bottom + espacio.m }]}>
        <View style={{ flex: 1 }}>
          {cotizando ? (
            <Text style={estilos.meta}>Calculando…</Text>
          ) : cotizacion && !errorCotizacion ? (
            <Text style={estilos.barraTotal}>{formatoDinero(cotizacion.total, cotizacion.moneda)}</Text>
          ) : (
            <Text style={[estilos.meta, { color: colores.error }]}>No disponible</Text>
          )}
          <Text style={estilos.meta}>
            {textoNoches} · {formatoFecha(fechaIn).split(' ').slice(1, 3).join(' ')}
          </Text>
        </View>
        <Boton
          titulo="Reservar"
          estilo={{ flex: 1 }}
          deshabilitado={!puedeReservar}
          accesibilidad={
            puedeReservar && cotizacion
              ? `Reservar por ${formatoDinero(cotizacion.total, cotizacion.moneda)}`
              : 'Reservar, no disponible todavía'
          }
          onPress={() => {
            if (!cotizacion || !tipo) return;
            navigation.navigate('Confirmacion', {
              alojamientoId: detalle.id,
              alojamientoNombre: detalle.nombre,
              ciudad: detalle.ciudad,
              imagenUrl: detalle.imagenes[0] ?? null,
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

      {botonVolver}
    </View>
  );
}

function CampoFecha({ etiqueta, valor, onPress }: { etiqueta: string; valor: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [estilos.campoFecha, pressed && { borderColor: colores.primario }]}
      accessibilityRole="button"
      accessibilityLabel={`${etiqueta}: ${formatoFecha(valor)}. Toca para cambiar`}
    >
      <View style={{ flex: 1 }}>
        <Text style={ui.etiqueta}>{etiqueta}</Text>
        <Text style={estilos.fechaTexto}>{formatoFecha(valor)}</Text>
      </View>
      <Ionicons name="calendar-outline" size={20} color={colores.textoSuave} />
    </Pressable>
  );
}

function Contador({
  etiqueta,
  ayuda,
  valor,
  minimo,
  maximo,
  onCambio,
}: {
  etiqueta: string;
  ayuda?: string;
  valor: number;
  minimo: number;
  maximo: number;
  onCambio: (v: number) => void;
}) {
  return (
    <View style={[ui.fila, { marginTop: espacio.m }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colores.texto, fontSize: 16, fontWeight: '600' }}>{etiqueta}</Text>
        {ayuda ? <Text style={{ color: colores.textoSuave, fontSize: 12 }}>{ayuda}</Text> : null}
      </View>
      <View style={estilos.contador} accessibilityRole="adjustable" accessibilityLabel={`${etiqueta}: ${valor}`}>
        <Pressable
          onPress={() => onCambio(Math.max(minimo, valor - 1))}
          disabled={valor <= minimo}
          style={[estilos.botonContador, valor <= minimo && { opacity: 0.35 }]}
          accessibilityRole="button"
          accessibilityLabel={`Quitar ${etiqueta.toLowerCase()}`}
        >
          <Ionicons name="remove" size={20} color={colores.primarioOscuro} />
        </Pressable>
        <Text style={estilos.valorContador}>{valor}</Text>
        <Pressable
          onPress={() => onCambio(Math.min(maximo, valor + 1))}
          disabled={valor >= maximo}
          style={[estilos.botonContador, valor >= maximo && { opacity: 0.35 }]}
          accessibilityRole="button"
          accessibilityLabel={`Agregar ${etiqueta.toLowerCase()}`}
        >
          <Ionicons name="add" size={20} color={colores.primarioOscuro} />
        </Pressable>
      </View>
    </View>
  );
}

function Dato({ icono, texto }: { icono: NombreIcono; texto: string }) {
  return (
    <View style={estilos.lugar}>
      <Ionicons name={icono} size={14} color={colores.textoSuave} />
      <Text style={[estilos.meta, { fontSize: 13 }]}>{texto}</Text>
    </View>
  );
}

function Linea({ texto, valor }: { texto: string; valor: string }) {
  return (
    <View style={[ui.fila, { marginBottom: 6, alignItems: 'flex-start' }]}>
      <Text style={{ color: colores.textoSuave, flex: 1, marginRight: espacio.s }}>{texto}</Text>
      <Text style={{ color: colores.texto, fontWeight: '600' }}>{valor}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  botonFlotante: {
    position: 'absolute',
    left: espacio.l,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colores.superficie,
    alignItems: 'center',
    justifyContent: 'center',
    ...sombraTarjeta,
  },
  contadorFotos: {
    position: 'absolute',
    right: espacio.l,
    bottom: 36,
    backgroundColor: 'rgba(42,41,37,0.75)',
    borderRadius: radio.total,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  contadorFotosTexto: { color: colores.blanco, fontSize: 12, fontWeight: '600' },
  hoja: {
    marginTop: -24,
    backgroundColor: colores.fondo,
    borderTopLeftRadius: radio.xl,
    borderTopRightRadius: radio.xl,
    padding: espacio.l,
    paddingTop: espacio.xl,
    gap: espacio.s,
  },
  nombre: { fontFamily: fuentes.titulo, fontSize: 28, lineHeight: 36, color: colores.texto },
  lugar: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { color: colores.textoSuave, lineHeight: 20 },
  precio: { fontSize: 18, fontWeight: '800', color: colores.texto },
  porNoche: { fontSize: 14, fontWeight: '400', color: colores.textoSuave },
  parrafo: { color: colores.texto, lineHeight: 22, fontSize: 15 },
  enlace: { color: colores.primario, fontWeight: '700', marginTop: 4 },
  servicios: { flexDirection: 'row', flexWrap: 'wrap', gap: espacio.s, marginTop: espacio.xs },
  servicio: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colores.primarioSuave,
    borderRadius: radio.total,
    paddingHorizontal: espacio.m,
    paddingVertical: 6,
  },
  servicioTexto: { color: colores.primarioOscuro, fontSize: 13, textTransform: 'capitalize' },
  bloque: { marginHorizontal: espacio.l, marginTop: espacio.m },
  filaFechas: { flexDirection: 'row', gap: espacio.s, marginTop: espacio.m },
  campoFecha: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderWidth: 1,
    borderColor: colores.borde,
    borderRadius: radio.s,
    paddingHorizontal: espacio.m,
    paddingVertical: espacio.s,
    backgroundColor: colores.fondo,
  },
  fechaTexto: { fontSize: 14, fontWeight: '700', color: colores.texto },
  tipo: {
    flexDirection: 'row',
    gap: espacio.m,
    borderWidth: 1,
    borderColor: colores.borde,
    borderRadius: radio.m,
    padding: espacio.m,
  },
  tipoElegido: { borderColor: colores.primario, borderWidth: 2, backgroundColor: colores.primarioSuave },
  tipoNombre: { fontWeight: '700', color: colores.texto, fontSize: 15, flex: 1, marginRight: espacio.s },
  tipoPrecio: { fontWeight: '800', color: colores.texto },
  tipoDatos: { flexDirection: 'row', flexWrap: 'wrap', columnGap: espacio.m, rowGap: 2 },
  libres: { color: colores.exito, fontWeight: '600', fontSize: 13 },
  separador: { height: 1, backgroundColor: colores.borde, marginTop: espacio.l },
  contador: { flexDirection: 'row', alignItems: 'center', gap: espacio.s },
  botonContador: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colores.borde,
    backgroundColor: colores.superficie,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valorContador: { minWidth: 28, textAlign: 'center', fontSize: 17, fontWeight: '700', color: colores.texto },
  resumenTitulo: { color: colores.texto, fontSize: 15, marginBottom: espacio.m },
  cotizando: { flexDirection: 'row', alignItems: 'center', gap: espacio.s, marginVertical: 6 },
  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colores.borde,
    paddingTop: espacio.m,
    marginTop: 4,
  },
  totalTexto: { fontSize: 17, fontWeight: '700', color: colores.texto },
  totalValor: { fontSize: 20, fontWeight: '800', color: colores.texto },
  barraReserva: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: espacio.m,
    paddingHorizontal: espacio.l,
    paddingTop: espacio.m,
    backgroundColor: colores.superficie,
    borderTopWidth: 1,
    borderTopColor: colores.borde,
    ...sombraTarjeta,
  },
  barraTotal: { fontSize: 20, fontWeight: '800', color: colores.texto },
});
