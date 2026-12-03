/**
 * URL base del backend desplegado en Azure (sin "/api" al final).
 * Se lee de EXPO_PUBLIC_API_URL (.env en desarrollo, eas.json en el APK).
 */
const AZURE_URL =
  'https://alojamiento-karol-puce-c7dcf7f9fhcncrak.spaincentral-01.azurewebsites.net';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || AZURE_URL).replace(
  /\/+$/,
  '',
);

/** Colores de la app (azul Booking para cabecera y QR). */
export const colores = {
  primario: '#003580',
  primarioSuave: '#e8eef8',
  acento: '#febb02',
  texto: '#1a1a1a',
  textoSuave: '#5f6670',
  borde: '#d9dde3',
  fondo: '#f4f6f9',
  blanco: '#ffffff',
  exito: '#1e7b34',
  exitoSuave: '#e3f4e7',
  error: '#b3261e',
  errorSuave: '#fdeceb',
  aviso: '#8a5a00',
  avisoSuave: '#fff4dc',
};
