/**
 * Catálogo (guía RDA3 §6.D): FlatList + pull-to-refresh, sondeo silencioso
 * cada 12 s mientras la pantalla está enfocada y los cuatro estados
 * (cargando, error, vacío, datos). Refleja en vivo lo que existe en Azure.
 */
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { getCatalogo, mensajeDeError } from '../api/client';
import { EstadoVacio } from '../components/ui';
import { colores } from '../config';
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

  const buscar = () => {
    ciudadAplicada.current = ciudad.trim();
    setCiudadBuscada(ciudad.trim());
    setCargando(true);
    void cargar();
  };

  if (cargando && items.length === 0 && !error) {
    return <ActivityIndicator style={{ flex: 1 }} size="large" color={colores.primario} />;
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(item, i) => item.id || String(i)}
      contentContainerStyle={items.length === 0 ? { flexGrow: 1 } : estilos.lista}
      refreshControl={
        <RefreshControl refreshing={refrescando} onRefresh={onRefresh} colors={[colores.primario]} />
      }
      ListHeaderComponent={
        <View style={estilos.buscador}>
          <TextInput
            value={ciudad}
            onChangeText={setCiudad}
            onSubmitEditing={buscar}
            placeholder="Buscar por ciudad (ej. Quito)"
            placeholderTextColor={colores.textoSuave}
            returnKeyType="search"
            accessibilityLabel="Ciudad"
            style={estilos.input}
          />
          <Pressable onPress={buscar} style={estilos.botonBuscar} accessibilityRole="button">
            <Text style={estilos.botonBuscarTexto}>Buscar</Text>
          </Pressable>
        </View>
      }
      ListEmptyComponent={
        <EstadoVacio
          mensaje={
            error ??
            (ciudadBuscada
              ? `No hay alojamientos disponibles en "${ciudadBuscada}".`
              : 'No hay alojamientos disponibles en este momento.')
          }
          esError={error !== null}
          onReintentar={() => {
            setCargando(true);
            void cargar();
          }}
        />
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => navigation.navigate('Detalle', { id: item.id, nombre: item.nombre })}
          style={({ pressed }) => [estilos.tarjeta, pressed && { opacity: 0.9 }]}
          accessibilityRole="button"
          accessibilityLabel={`${item.nombre}, ${item.ciudad ?? ''}`}
        >
          {item.imagenUrl ? (
            <Image source={{ uri: item.imagenUrl }} style={estilos.foto} resizeMode="cover" />
          ) : (
            <View style={[estilos.foto, estilos.sinFoto]}>
              <Text style={{ color: colores.textoSuave }}>Sin foto</Text>
            </View>
          )}
          <View style={estilos.cuerpo}>
            <Text style={estilos.nombre} numberOfLines={2}>
              {item.nombre}
            </Text>
            <Text style={estilos.meta}>
              {[item.tipo ? (TIPOS[item.tipo] ?? item.tipo) : null, item.ciudad]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <View style={estilos.pie}>
              <Text style={estilos.precio}>
                {item.precio !== null ? `${formatoDinero(item.precio)} / noche` : 'Precio no disponible'}
              </Text>
              {item.cuposDisponibles !== null ? (
                <Text style={estilos.cupos}>
                  {item.cuposDisponibles}{' '}
                  {item.cuposDisponibles === 1 ? 'habitación' : 'habitaciones'}
                </Text>
              ) : null}
            </View>
          </View>
        </Pressable>
      )}
    />
  );
}

const estilos = StyleSheet.create({
  lista: { paddingBottom: 24 },
  buscador: { flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 4 },
  input: {
    flex: 1,
    minHeight: 46,
    backgroundColor: colores.blanco,
    borderWidth: 1,
    borderColor: colores.borde,
    borderRadius: 8,
    paddingHorizontal: 12,
    color: colores.texto,
  },
  botonBuscar: {
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: colores.primario,
    justifyContent: 'center',
  },
  botonBuscarTexto: { color: colores.blanco, fontWeight: '700' },
  tarjeta: {
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: colores.blanco,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colores.borde,
  },
  foto: { width: '100%', height: 170, backgroundColor: colores.primarioSuave },
  sinFoto: { alignItems: 'center', justifyContent: 'center' },
  cuerpo: { padding: 14, gap: 4 },
  nombre: { fontSize: 17, fontWeight: '700', color: colores.texto },
  meta: { color: colores.textoSuave },
  pie: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  precio: { fontSize: 16, fontWeight: '700', color: colores.primario },
  cupos: { color: colores.exito, fontWeight: '600' },
});
