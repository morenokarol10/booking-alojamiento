/**
 * Navegación mínima con native-stack (guía RDA3 §1.1 regla 4):
 * Catálogo → Detalle → Confirmación → Voucher, y "Mis reservas" en la cabecera.
 * Sin barra de pestañas ni secciones inventadas. "Login" se abre solo cuando
 * una acción del cliente necesita sesión (reservar o ver sus reservas).
 */
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colores } from '../config';
import type { Cotizacion, Reserva } from '../types';
import CatalogoScreen from '../screens/CatalogoScreen';
import ConfirmacionScreen from '../screens/ConfirmacionScreen';
import DetalleScreen from '../screens/DetalleScreen';
import LoginScreen from '../screens/LoginScreen';
import MisReservasScreen from '../screens/MisReservasScreen';
import VoucherQrScreen from '../screens/VoucherQrScreen';

export type RootStackParamList = {
  Catalogo: undefined;
  Detalle: { id: string; nombre: string };
  Confirmacion: {
    alojamientoId: string;
    alojamientoNombre: string;
    ciudad: string | null;
    tipoHabitacionCodigo: string;
    tipoHabitacionNombre: string;
    fechaCheckin: string;
    fechaCheckout: string;
    cantidadHabitaciones: number;
    numHuespedes: number;
    cotizacion: Cotizacion;
  };
  Voucher: { reserva: Reserva };
  MisReservas: undefined;
  Login: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function AppNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colores.primario },
        headerTintColor: colores.blanco,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: colores.fondo },
      }}
    >
      <Stack.Screen
        name="Catalogo"
        component={CatalogoScreen}
        options={({ navigation }) => ({
          title: 'Alojamientos',
          headerRight: () => (
            <Pressable
              onPress={() => navigation.navigate('MisReservas')}
              accessibilityRole="button"
              accessibilityLabel="Ver mis reservas"
              hitSlop={10}
              style={estilos.botonCabecera}
            >
              <Text style={estilos.textoCabecera}>Mis reservas</Text>
            </Pressable>
          ),
        })}
      />
      <Stack.Screen
        name="Detalle"
        component={DetalleScreen}
        options={({ route }) => ({ title: route.params.nombre })}
      />
      <Stack.Screen
        name="Confirmacion"
        component={ConfirmacionScreen}
        options={{ title: 'Confirmar reserva' }}
      />
      <Stack.Screen
        name="Voucher"
        component={VoucherQrScreen}
        options={{ title: 'Tu voucher', headerBackVisible: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name="MisReservas"
        component={MisReservasScreen}
        options={{ title: 'Mis reservas' }}
      />
      <Stack.Screen
        name="Login"
        component={LoginScreen}
        options={{ title: 'Tu cuenta', presentation: 'modal' }}
      />
    </Stack.Navigator>
  );
}

const estilos = StyleSheet.create({
  botonCabecera: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
  },
  textoCabecera: { color: colores.blanco, fontWeight: '600' },
});
