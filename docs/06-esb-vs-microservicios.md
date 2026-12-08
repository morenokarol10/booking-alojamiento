# 06 · ESB vs microservicios aplicado a Estadía (Semana 13)

La pregunta de la Semana 13 no es cuál arquitectura es mejor en abstracto.
Es cuál conviene **en este contexto**. Aquí se aplica el checklist de
decisión rápida (13.4) al proyecto real.

## 1. Checklist de decisión aplicado

| Pregunta del checklist | Respuesta en Estadía | Señal |
| :--- | :--- | :--- |
| ¿Hay sistemas legados heterogéneos que no se van a reescribir pronto? | Sí, en parte: Booking Core (de otro equipo, contrato fijo, REST o RabbitMQ) y el CSV del channel manager legado (pipeline ETL) | Hacia una **capa de integración** |
| ¿El equipo puede operar su servicio de punta a punta (código, despliegue, monitoreo)? | Sí: un repositorio, CI/CD propio en GitHub Actions, health y logs propios | Hacia **servicio autónomo** |
| ¿Hay auditoría regulatoria estricta o visibilidad de proceso para un ente externo? | No hay regulador, pero Booking necesita trazabilidad de cada orden | Hacia **orquestación explícita** de la reserva (Saga) |
| ¿Se priorizan despliegues frecuentes e independientes? | Sí: cada punto del Reto 3 se desplegó por separado vía Pull Request | Hacia **microservicios** |
| ¿Existe un equipo central fuerte de integración? (Ley de Conway) | No: el equipo es pequeño; Booking es otro equipo con su propio Gateway | En contra de un ESB corporativo |

## 2. Decisión: híbrido liviano ("ESB de bolsillo")

Las respuestas apuntan en direcciones distintas, que es el caso más común
según 13.4. La decisión fue:

- **Un servicio autónomo** (backend NestJS + app + Supabase), desplegado de
  forma independiente, en lugar de un ESB comercial (MuleSoft, IBM App
  Connect), cuyo costo de licencias y especialistas no se justifica.
- **Una capa de integración interna** en `src/modules/integration/` que cumple
  las funciones de un ESB **solo hacia Booking**: traducción al modelo
  canónico (contratos `/api/v2`), enrutamiento REST o AMQP, Outbox
  transaccional, idempotencia y feed de eventos.
- **Regla de diseño (Wrapper, Semana 2):** la capa de integración traduce y
  transporta; las reglas de negocio nuevas (precios, estados de reserva,
  limpieza) viven en `reservations/` y `accommodations/`, no en el "bus".

## 3. Limitaciones del ESB y cómo se mitigan aquí

| Limitación (13.2) | Riesgo en Estadía | Mitigación aplicada |
| :--- | :--- | :--- |
| Punto único de fallo | Si Booking o el broker caen, se pierde la sincronización de stock | **Outbox transaccional**: el evento se guarda en la misma transacción que la reserva y se reenvía después. **Circuit Breaker** (5 fallos → 30 s abierto), **dead-letter** a los 20 intentos con alerta. La web y la app siguen reservando con Booking caído |
| Cuello de botella de escalabilidad | Una llamada lenta a Booking podría agotar los recursos del backend | **Bulkhead** en el check-in (3 concurrentes, cola de 10) y Outbox asíncrona; las rutas del cliente no esperan a Booking |
| Despliegue acoplado | Un cambio en la integración obliga a redesplegar todo el backend | Aceptado conscientemente: con un solo equipo y un solo despliegue, separarlo costaría más de lo que ahorra. Los contratos versionados (`/api/v1` vs `/api/v2`) evitan que un cambio de producto rompa a Booking |
| Riesgo de "mini-monolito" | Ver sección 4 | Ver sección 4 |

Advertencia de la Semana 16: ningún patrón del lado del cliente sustituye la
redundancia que falta del lado del servidor. El Circuit Breaker protege a
Estadía, pero **no** vuelve redundante a RabbitMQ ni a Booking. Esa
redundancia depende de su proveedor y equipo.

## 4. Señales de "mini-monolito" (tabla de 13.2) revisadas en el código

| Señal temprana | ¿Aparece? | Evidencia y acción |
| :--- | :--- | :--- |
| Reglas con "casos especiales por cliente" | No | Un solo consumidor externo (Booking) con un contrato único |
| Un cambio obliga a probar flujos no relacionados | Parcial | `integration-catalog.service.ts` pesa **~39 KB** y mezcla catálogo, habitaciones, disponibilidad, calendario y cotizaciones. Las pruebas automáticas (130+) reducen el riesgo de probar a mano |
| Solo 2–3 personas entienden el flujo completo | Sí (equipo pequeño) | Mitigado con documentación: `docs/`, `src/modules/integration/README.md` y la guía de sustentación |
| El despliegue tarda semanas | No | Cada cambio llega a Azure en minutos tras el merge a `main` |
| Reglas agregadas "porque ya está conectado" | Vigilado | La lógica de reservas y check-in quedó en `reservations/`; el bus solo transporta |

**Acción propuesta (Strangler Fig, no "big bang"):** cuando
`integration-catalog.service.ts` necesite cambios, dividirlo de forma gradual
en `catalogo`, `disponibilidad` y `cotizaciones`, sin cambiar las rutas
`/api/v2` que usa Booking. No se hizo ahora para no arriesgar la integración
que ya funciona.

## 5. Coreografía vs orquestación (Semanas 6 y 13)

La misma decisión no se toma una sola vez para todo el sistema:

- **Reserva desde Booking:** orquestación (Saga en `integration-order.service.ts`
  con compensación e idempotencia), porque necesita un resultado claro por orden.
- **Sincronización de stock:** coreografía por eventos (Outbox → REST o
  RabbitMQ), porque Booking solo necesita enterarse, no responder dentro de la
  misma operación.
- **Pipeline ETL:** proceso por lotes que termina publicando el evento
  `pipeline.completado`.
