/**
 * Calendario para elegir entrada y salida en un solo lugar (IHC):
 *  - Prevención de errores: los días pasados están deshabilitados y la salida
 *    siempre queda al menos 1 noche después de la entrada.
 *  - Visibilidad del estado: el rango elegido se resalta y una ayuda dice qué
 *    fecha se está eligiendo ahora (entrada o salida).
 *  - Accesible: cada día anuncia su fecha y si está seleccionado o no disponible.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colores, espacio, radio } from '../config';
import { aFechaIso, MESES_LARGOS, sumarDias } from '../utils/fechas';

const DIAS_SEMANA = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const DIAS_SEMANA_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export default function CalendarioRango({
  checkIn,
  checkOut,
  minimo,
  onCambio,
}: {
  checkIn: Date;
  checkOut: Date;
  minimo: Date;
  onCambio: (entrada: Date, salida: Date) => void;
}) {
  const [mes, setMes] = useState(() => new Date(checkIn.getFullYear(), checkIn.getMonth(), 1));
  const [fase, setFase] = useState<'entrada' | 'salida'>('entrada');

  const isoIn = aFechaIso(checkIn);
  const isoOut = aFechaIso(checkOut);
  const isoMin = aFechaIso(minimo);
  const primerMesPermitido = new Date(minimo.getFullYear(), minimo.getMonth(), 1);
  const puedeRetroceder = mes > primerMesPermitido;

  const elegir = (dia: Date) => {
    if (fase === 'entrada' || aFechaIso(dia) <= isoIn) {
      onCambio(dia, sumarDias(dia, 1));
      setFase('salida');
    } else {
      onCambio(checkIn, dia);
      setFase('entrada');
    }
  };

  const desfase = mes.getDay();
  const diasDelMes = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
  const celdas: (Date | null)[] = [
    ...Array.from({ length: desfase }, () => null),
    ...Array.from({ length: diasDelMes }, (_, i) => new Date(mes.getFullYear(), mes.getMonth(), i + 1)),
  ];
  while (celdas.length % 7 !== 0) celdas.push(null);

  return (
    <View>
      <View style={estilos.cabecera}>
        <Pressable
          onPress={() => setMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))}
          disabled={!puedeRetroceder}
          style={[estilos.flecha, !puedeRetroceder && { opacity: 0.3 }]}
          accessibilityRole="button"
          accessibilityLabel="Mes anterior"
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={20} color={colores.texto} />
        </Pressable>
        <Text style={estilos.mes} accessibilityRole="header">
          {MESES_LARGOS[mes.getMonth()]} {mes.getFullYear()}
        </Text>
        <Pressable
          onPress={() => setMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))}
          style={estilos.flecha}
          accessibilityRole="button"
          accessibilityLabel="Mes siguiente"
          hitSlop={8}
        >
          <Ionicons name="chevron-forward" size={20} color={colores.texto} />
        </Pressable>
      </View>

      <View style={estilos.semana} importantForAccessibility="no-hide-descendants">
        {DIAS_SEMANA.map((d, i) => (
          <Text key={`${d}${i}`} style={estilos.diaSemana}>
            {d}
          </Text>
        ))}
      </View>

      <View style={estilos.grilla}>
        {celdas.map((dia, i) => {
          if (!dia) return <View key={`v${i}`} style={estilos.celda} />;
          const iso = aFechaIso(dia);
          const pasado = iso < isoMin;
          const esInicio = iso === isoIn;
          const esFin = iso === isoOut;
          const enRango = iso > isoIn && iso < isoOut;
          const marcado = esInicio || esFin;
          return (
            <View key={iso} style={estilos.celda}>
              <Pressable
                onPress={() => elegir(dia)}
                disabled={pasado}
                accessibilityRole="button"
                accessibilityLabel={`${DIAS_SEMANA_LARGOS[dia.getDay()]} ${dia.getDate()} de ${MESES_LARGOS[dia.getMonth()]}${
                  esInicio ? ', entrada' : esFin ? ', salida' : enRango ? ', dentro de tu estancia' : ''
                }${pasado ? ', no disponible' : ''}`}
                accessibilityState={{ selected: marcado, disabled: pasado }}
                style={[
                  estilos.dia,
                  enRango && estilos.diaRango,
                  marcado && estilos.diaMarcado,
                ]}
              >
                <Text
                  style={[
                    estilos.diaTexto,
                    pasado && estilos.diaPasado,
                    enRango && { color: colores.primarioOscuro, fontWeight: '600' },
                    marcado && { color: colores.blanco, fontWeight: '700' },
                  ]}
                >
                  {dia.getDate()}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>

      <View style={estilos.ayuda} accessibilityLiveRegion="polite">
        <Ionicons
          name={fase === 'salida' ? 'log-out-outline' : 'log-in-outline'}
          size={16}
          color={colores.primarioOscuro}
        />
        <Text style={estilos.ayudaTexto}>
          {fase === 'salida' ? 'Ahora toca el día de tu salida' : 'Toca un día para elegir tu entrada'}
        </Text>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: espacio.s },
  flecha: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  mes: { fontSize: 16, fontWeight: '700', color: colores.texto },
  semana: { flexDirection: 'row' },
  diaSemana: { width: `${100 / 7}%`, textAlign: 'center', color: colores.textoSuave, fontSize: 12, fontWeight: '600', paddingVertical: 4 },
  grilla: { flexDirection: 'row', flexWrap: 'wrap' },
  celda: { width: `${100 / 7}%`, aspectRatio: 1, padding: 2 },
  dia: { flex: 1, borderRadius: radio.s, alignItems: 'center', justifyContent: 'center' },
  diaRango: { backgroundColor: colores.primarioSuave },
  diaMarcado: { backgroundColor: colores.primario },
  diaTexto: { fontSize: 15, color: colores.texto },
  diaPasado: { color: '#ABA496', textDecorationLine: 'line-through' },
  ayuda: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: espacio.s },
  ayudaTexto: { color: colores.primarioOscuro, fontSize: 13, fontWeight: '600' },
});
