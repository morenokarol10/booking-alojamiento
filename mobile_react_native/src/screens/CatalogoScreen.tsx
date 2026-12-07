/**
 * Catálogo (guía RDA3 §6.D): FlatList + pull-to-refresh, sondeo silencioso
 * cada 12 s mientras la pantalla está enfocada y los cuatro estados
 * (cargando, error, vacío, datos). Refleja en vivo lo que existe en Azure.
 *
 * IHC: jerarquía visual clara (marca → título → buscador → resultados),
 * esqueletos mientras carga, contador de resultados y búsqueda que se puede
 * limpiar con un toque.
 */
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getCatalogo, mensajeDeError } from '../api/client';
import { Esqueleto, EstadoVacio, Foto } from '../components/ui';
import { colores, espacio, fuentes, MARCA, radio, sombraTarjeta } from '../config';
import type { RootStackParamList } from '../navigation/AppNavigator';
import type { ServicioItem } from '../types';
import { formatoDinero } from '../utils/fechas';

type Props = NativeStackScreenProps<RootStackParamList, 'Catalogo'>;

const TIPOS: Record<string, string> = { hotel: 'Hotel', departamento: 'Departamento', villa: 'Villa' };

export default function CatalogoScreen({ navigation }: Props) {
  const [items, setItems] = useState<ServicioItem[]>([]);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ciudad, setCiudad] = useState('');
  const [ciudadBuscada, setCiudadBuscada] = useState(''); // para mostrar en pantalla
  const ciudadAplicada = useRef(''); // para el sondeo, sin recrear `cargar`
  const enCurso = useRef(false);

  const cargar = useCallback(async (silencioso = false) => {
    if (enCurso.current) return; // no solapar peticiones
    enCurso.current = true;
    try {
      const datos = await getCatalogo(ciudadAplicada.current);
      setItems(datos);
      setError(null);
    } catch (e) {
      // En el sondeo se conserva lo último real; en carga explícita se informa.
      if (!silencioso) setError(mensajeDeError(e));
    } finally {
      enCurso.current = false;
      setCargando(false);
    }
  }, []);

  // Carga al entrar y sondeo cada 12 s; se detiene al salir de la pantalla.
  useFocusEffect(
    useCallback(() => {
      void cargar();
      const id = setInterval(() => void cargar(true), 12_000);
      return () => clearInterval(id);
    }, [cargar]),
  );

  const onRefresh = useCallback(async () => {
    setRefrescando(true);
    try {
      await cargar();
    } finally {
      setRefrescando(false);
    }
  }, [cargar]);

  const buscar = (texto = ciudad) => {
    ciudadAplicada.current = texto.trim();
    setCiudadBuscada(texto.trim());
    setCargando(true);
    void cargar();
  };

  const limpiar = () => {
    setCiudad('');
    buscar('');
  };

  const cargaInicial = cargando && items.length === 0 && !error;

  const cabecera = (
    <View>
      <View style={estilos.barra}>
        <Text style={estilos.marca} accessibilityRole="header">
          {MARCA}
        </Text>
        <Pressable
          onPress={() => navigation.navigate('MisReservas')}
          style={({ pressed }) => [estilos.botonReservas, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityLabel="Ver mis reservas"
          hitSlop={6}
        >
          <Ionicons name="calendar-outline" size={18} color={colores.primarioOscuro} />
          <Text style={estilos.botonReservasTexto}>Mis reservas</Text>
        </Pressable>
      </View>

      <Text style={estilos.antetitulo}>TU PRÓXIMA HISTORIA EMPIEZA AQUÍ</Text>
      <Text style={estilos.titulo} accessibilityRole="header">
        Encuentra tu próximo <Text style={estilos.tituloItalica}>alojamiento</Text>
      </Text>

      <View style={estilos.buscador}>
        <Ionicons name="location-outline" size={20} color={colores.textoSuave} />
        <TextInput
          value={ciudad}
          onChangeText={setCiudad}
          onSubmitEditing={() => buscar()}
          placeholder="¿A qué ciudad vas?"
          placeholderTextColor={colores.textoSuave}
          returnKeyType="search"
          accessibilityLabel="Ciudad de destino"
          style={estilos.input}
        />
        {ciudad ? (
          <Pressable onPress={limpiar} hitSlop={10} accessibilityRole="button" accessibilityLabel="Borrar búsqueda">
            <Ionicons name="close-circle" size={20} color={colores.textoSuave} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => buscar()}
          style={({ pressed }) => [estilos.botonBuscar, pressed && { backgroundColor: colores.primarioOscuro }]}
          accessibilityRole="button"
          accessibilityLabel="Buscar alojamientos"
        >
          <Text style={estilos.botonBuscarTexto}>Buscar</Text>
        </Pressable>
      </View>

      <View style={estilos.seccion}>
        <Text style={estilos.seccionTitulo} accessibilityRole="header">
          {ciudadBuscada ? `Estancias en ${ciudadBuscada}` : 'Estancias que inspiran'}
        </Text>
        {!cargaInicial && items.length > 0 ? (
          <Text style={estilos.contador}>
            {items.length} {items.length === 1 ? 'alojamiento' : 'alojamientos'}
          </Text>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colores.fondo }} edges={['top']}>
      <FlatList
        data={cargaInicial ? [] : items}
        numColumns={2}
        keyExtractor={(item, i) => item.id || String(i)}
        columnWrapperStyle={estilos.columnas}
        contentContainerStyle={[estilos.lista, items.length === 0 && { flexGrow: 1 }]}
        refreshControl={
          <RefreshControl
            refreshing={refrescando}
            onRefresh={onRefresh}
            colors={[colores.primario]}
            tintColor={colores.primario}
          />
        }
        ListHeaderComponent={cabecera}
        ListEmptyComponent={
          cargaInicial ? (
            <View style={[estilos.columnas, { flexDirection: 'row' }]} accessibilityLabel="Cargando alojamientos">
              {[0, 1].map((n) => (
                <View key={n} style={estilos.tarjeta}>
                  <Esqueleto estilo={{ height: 130, borderRadius: 0 }} />
                  <View style={{ padding: espacio.m, gap: 8 }}>
                    <Esqueleto estilo={{ height: 14, width: '80%' }} />
                    <Esqueleto estilo={{ height: 12, width: '50%' }} />
                    <Esqueleto estilo={{ height: 14, width: '60%' }} />
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <EstadoVacio
              mensaje={
                error
                  ? 'No pudimos cargar los alojamientos'
                  : ciudadBuscada
                    ? `No hay alojamientos disponibles en "${ciudadBuscada}"`
                    : 'No hay alojamientos disponibles en este momento'
              }
              detalle={error ?? (ciudadBuscada ? 'Prueba con otra ciudad o borra la búsqueda.' : undefined)}
              esError={error !== null}
              onReintentar={() => {
                setCargando(true);
                void cargar();
              }}
            />
          )
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => navigation.navigate('Detalle', { id: item.id, nombre: item.nombre })}
            style={({ pressed }) => [estilos.tarjeta, pressed && { transform: [{ scale: 0.98 }] }]}
            accessibilityRole="button"
            accessibilityLabel={`${item.nombre}${item.ciudad ? `, ${item.ciudad}` : ''}, ${
              item.precio !== null ? `${formatoDinero(item.precio)} por noche` : 'precio no disponible'
            }`}
            accessibilityHint="Abre el detalle para elegir fechas y reservar"
          >
            <Foto uri={item.imagenUrl} estilo={estilos.foto} etiqueta={item.nombre} />
            <View style={estilos.cuerpo}>
              <Text style={estilos.nombre} numberOfLines={2}>
                {item.nombre}
              </Text>
              <View style={estilos.lugar}>
                <Ionicons name="location-outline" size={13} color={colores.textoSuave} />
                <Text style={estilos.meta} numberOfLines={1}>
                  {[item.ciudad, item.tipo ? (TIPOS[item.tipo] ?? item.tipo) : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text style={estilos.precio}>
                {item.precio !== null ? (
                  <>
                    {formatoDinero(item.precio)}
                    <Text style={estilos.porNoche}> /noche</Text>
                  </>
                ) : (
                  'Precio no disponible'
                )}
              </Text>
              {item.cuposDisponibles !== null ? (
                <Text style={[estilos.cupos, item.cuposDisponibles === 0 && { color: colores.error }]}>
                  {item.cuposDisponibles === 0
                    ? 'Sin habitaciones'
                    : `${item.cuposDisponibles} ${item.cuposDisponibles === 1 ? 'habitación' : 'habitaciones'}`}
                </Text>
              ) : null}
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const estilos = StyleSheet.create({
  lista: { paddingHorizontal: espacio.l, paddingBottom: espacio.xxl },
  barra: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: espacio.s,
    paddingBottom: espacio.l,
  },
  marca: { fontFamily: fuentes.tituloMedio, fontSize: 26, color: colores.texto },
  botonReservas: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radio.total,
    backgroundColor: colores.primarioSuave,
  },
  botonReservasTexto: { color: colores.primarioOscuro, fontWeight: '700' },
  antetitulo: { color: colores.textoSuave, fontSize: 12, letterSpacing: 1.2, fontWeight: '600' },
  titulo: { fontFamily: fuentes.titulo, fontSize: 30, lineHeight: 38, color: colores.texto, marginTop: 4 },
  tituloItalica: { fontFamily: fuentes.tituloItalica, color: colores.primario },
  buscador: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espacio.s,
    marginTop: espacio.l,
    paddingLeft: espacio.m,
    padding: 6,
    backgroundColor: colores.superficie,
    borderRadius: radio.m,
    borderWidth: 1,
    borderColor: colores.borde,
    ...sombraTarjeta,
  },
  input: { flex: 1, minHeight: 44, color: colores.texto, fontSize: 16 },
  botonBuscar: {
    minHeight: 44,
    paddingHorizontal: espacio.l,
    borderRadius: radio.s,
    backgroundColor: colores.primario,
    justifyContent: 'center',
  },
  botonBuscarTexto: { color: colores.blanco, fontWeight: '700', fontSize: 15 },
  seccion: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: espacio.xl,
    marginBottom: espacio.m,
  },
  seccionTitulo: { fontFamily: fuentes.titulo, fontSize: 20, color: colores.texto, flexShrink: 1 },
  contador: { color: colores.textoSuave, fontSize: 13 },
  columnas: { gap: espacio.m, marginBottom: espacio.m },
  tarjeta: {
    flex: 1,
    maxWidth: '48.5%',
    backgroundColor: colores.superficie,
    borderRadius: radio.l,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colores.borde,
    ...sombraTarjeta,
  },
  foto: { width: '100%', height: 130 },
  cuerpo: { padding: espacio.m, gap: 3 },
  nombre: { fontSize: 15, fontWeight: '700', color: colores.texto, lineHeight: 20 },
  lugar: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  meta: { color: colores.textoSuave, fontSize: 13, flexShrink: 1 },
  precio: { fontSize: 15, fontWeight: '800', color: colores.texto, marginTop: 4 },
  porNoche: { fontSize: 13, fontWeight: '400', color: colores.textoSuave },
  cupos: { color: colores.exito, fontSize: 12, fontWeight: '600' },
});
