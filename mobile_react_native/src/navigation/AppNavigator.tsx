/**
 * Navegación mínima con native-stack (guía RDA3 §1.1 regla 4):
 * Catálogo → Detalle → Confirmación → Voucher, y "Mis reservas" en la cabecera.
 * Sin barra de pestañas ni secciones inventadas. "Login" se abre solo cuando
 * una acción del cliente necesita sesión (reservar o ver sus reservas).
 */
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { colores, fuentes } from '../config';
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
    imagenUrl: string | null;
    tipoHabitacionCodigo: string;
    tipoHabitacionNombre: string;
    fechaCheckin: string;
    fechaCheckout: string;
    cantidadHabitaciones: number;
    numHuespedes: number;
    cotizacion: Cotizacion;
  };
  Voucher: { reserva: Reserva; imagenUrl?: string | null; recienCreada?: boolean };
  MisReservas: undefined;
  Login: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function AppNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colores.fondo },
        headerTintColor: colores.texto,
        headerTitleStyle: { fontFamily: fuentes.titulo, fontSize: 20 },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colores.fondo },
      }}
    >
      <Stack.Screen name="Catalogo" component={CatalogoScreen} options={{ headerShown: false, title: 'Explorar' }} />
      <Stack.Screen name="Detalle" component={DetalleScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Confirmacion" component={ConfirmacionScreen} options={{ title: 'Confirma tu reserva' }} />
      <Stack.Screen
        name="Voucher"
        component={VoucherQrScreen}
        options={{ title: 'Tu reserva', headerBackVisible: false, gestureEnabled: false }}
      />
      <Stack.Screen name="MisReservas" component={MisReservasScreen} options={{ title: 'Historial de reservas' }} />
      <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false, presentation: 'modal' }} />
    </Stack.Navigator>
  );
}
