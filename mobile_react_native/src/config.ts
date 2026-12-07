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

/** Nombre de la marca (el mismo de la página web). */
export const MARCA = 'estadía';

/**
 * Paleta "Estadía": crema, verde oliva y tarjetas claras.
 * Todos los textos cumplen contraste WCAG AA (≥ 4.5:1) sobre su fondo:
 *  - primario #5F6E4F con texto blanco ........ 5.5:1
 *  - texto #2A2925 sobre fondo #F4F1EA ......... 13:1
 *  - textoSuave #66615A sobre fondo #F4F1EA .... 5.3:1
 */
export const colores = {
  fondo: '#F4F1EA',
  superficie: '#FFFDF8',
  borde: '#E2DCD0',
  texto: '#2A2925',
  textoSuave: '#66615A',
  primario: '#5F6E4F',
  primarioOscuro: '#4A5740',
  primarioSuave: '#E8ECDF',
  blanco: '#FFFFFF',
  exito: '#3D6A37',
  exitoSuave: '#E2EDD9',
  error: '#A2362C',
  errorSuave: '#F8E2DE',
  aviso: '#785811',
  avisoSuave: '#F5EAD0',
  info: '#3F5873',
  infoSuave: '#E3EAF2',
  sombra: '#3B3528',
};

/** Tipografía: Playfair Display (serif) para títulos; la del sistema para el texto. */
export const fuentes = {
  titulo: 'PlayfairDisplay_600SemiBold',
  tituloMedio: 'PlayfairDisplay_500Medium',
  tituloItalica: 'PlayfairDisplay_500Medium_Italic',
};

/** Escala de espacios (múltiplos de 4) y radios, para mantener consistencia. */
export const espacio = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 };
export const radio = { s: 8, m: 12, l: 16, xl: 24, total: 999 };

/** Sombra suave de tarjeta (iOS) + elevación (Android). */
export const sombraTarjeta = {
  shadowColor: colores.sombra,
  shadowOpacity: 0.08,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 3 },
  elevation: 2,
};
