# 04 · Mini game day de resiliencia (Semana 15)

Fechas: 6 y 7 de diciembre de 2026 · Sistema: Estadía (backend en Azure,
app Expo, Supabase, Booking).

Principios aplicados (Semana 15.4): **blast radius mínimo** (un solo flujo o un
solo cliente por experimento), **plan de rollback** definido antes de empezar
y **experimentos comunicados**, nunca sorpresas en producción.

Cada experimento indica si se verificó **en producción (Azure)**, **en el
celular** o **en un entorno de prueba**. La rúbrica pide evidencia empírica,
así que no se marca como verificado nada que solo se razonó.

| # | Experimento | Dónde | Resultado |
| :---: | :--- | :--- | :---: |
| E1 | Se cae la red del celular durante la reserva | Celular + Azure | ✅ Hipótesis confirmada |
| E2 | Ataque de fuerza bruta al login | Azure (producción) | ✅ Hipótesis confirmada |
| E3 | Archivo legado con datos corruptos | ETL contra Supabase real | ✅ Hipótesis confirmada |
| E4 | Despliegue que no llega a producción | Azure (incidente real) | ✅ Detectado y corregido |
| E5 | Booking Core caído (Circuit Breaker + dead-letter) | Entorno de prueba | ✅ En pruebas · ⏳ no en producción |

---

## E1 · Red caída durante la reserva (Idempotencia + Retry)

- **Hipótesis:** si la red falla justo al confirmar, la app reintenta sola con
  la misma `Idempotency-Key` y nunca se crean dos reservas.
- **Estado estable:** una reserva confirmada aparece una sola vez en "Mis reservas".
- **Blast radius:** un celular y una reserva de prueba.
- **Método:** abrir la confirmación → activar el **modo avión** → pulsar
  "Confirmar y pagar" → desactivar el modo avión → pulsar "Reintentar".
- **Rollback:** desactivar el modo avión; cancelar la reserva de prueba.
- **Observado:** la app mostró "Reintentando (intento N de 4)", luego el
  aviso de resultado incierto con "Reintentar" y "Revisar Mis reservas"; al
  reintentar con red se creó la reserva y en "Mis reservas" apareció **una sola**.
- **Patrones que lo sostuvieron:** Retry con backoff + jitter
  (`mobile_react_native/src/utils/reintentos.ts`) e idempotencia en el
  backend (`reservas_marketplace_idempotencia`).
- **Evidencia:** capturas del celular en cada paso.

## E2 · Fuerza bruta contra el login (Rate-limiting)

- **Hipótesis:** tras 10 intentos de login en un minuto desde la misma IP, el
  backend responde 429 sin llegar a Supabase Auth.
- **Estado estable:** con contraseña incorrecta el login responde 401.
- **Blast radius:** una IP (la del computador de prueba) durante 1 minuto.
- **Método:** 12 `POST /api/v1/auth/login` seguidos con un usuario inexistente.
- **Rollback:** esperar 60 s, cuando se reinicia la ventana.
- **Observado (Azure, 7/12/2026):** intentos 1–10 → **401**; intentos
  11–12 → **429**. Además, en una consulta normal, la respuesta trae
  `RateLimit-Limit: 300`, `RateLimit-Remaining: 299` y `X-Correlation-ID`.
- **Evidencia:** salida de PowerShell con los 12 códigos.

## E3 · Datos corruptos del sistema legado (Calidad + dead-letter)

- **Hipótesis:** los registros malos del CSV legado van a la dead-letter con su
  dimensión de calidad, y el pipeline termina sin detenerse ni cargar basura.
- **Estado estable:** las tarifas canónicas solo contienen datos válidos.
- **Blast radius:** tablas propias del pipeline (`etl_*`); no toca nada que
  usen el backend, la app o Booking.
- **Método:** `npm run etl:tarifas` con `data/legado/tarifas-channel-manager.csv`,
  que trae 10 filas con errores a propósito.
- **Rollback:** no hace falta; la carga es un upsert idempotente.
- **Observado (Supabase real, 7/12/2026):** leídos 35 (API) + 14 (legado);
  **39 cargados, 10 rechazados** (unicidad 1, completitud 2, exactitud 2,
  consistencia 4, actualidad 1) y la línea `ALERTA` en consola.
- **Evidencia:** salida de la terminal y consultas `v_etl_dead_letter_ultima`
  y `etl_ejecuciones`.

## E4 · Despliegue que nunca llegó (incidente real, observabilidad)

No fue un experimento planificado: ocurrió durante el trabajo y se documenta
porque es exactamente el tipo de problema que pide el Criterio 2.

- **Síntoma:** tras `git push`, el health de Azure seguía `GREEN`, pero
  `uptime_seconds` pasó de **1 779 945 a 1 783 426** en una hora: el servidor
  **no se había reiniciado**, así que la versión nueva no estaba desplegada.
- **Diagnóstico:** GitHub Actions no tenía ejecuciones nuevas desde el 16 de
  noviembre. Con `git branch --show-current` se vio que el trabajo estaba en
  `feature/mobile-react-native`, y el workflow solo despliega desde `main`.
- **Corrección:** `git merge origin/main` en la rama → pruebas, build y lint en
  verde (130 pruebas) → Pull Request #3 → merge a `main`.
- **Verificación:** el health mostró `uptime_seconds: 46` (versión nueva activa)
  con semáforo `GREEN`.
- **Lección:** un semáforo verde no prueba que el código nuevo esté desplegado;
  el uptime sí. Desde entonces cada despliegue se confirma con ese dato.

## E5 · Booking Core caído (Circuit Breaker, Bulkhead, dead-letter)

- **Hipótesis:** si Booking falla de forma sostenida, tras 5 fallos el circuito
  se abre 30 s, no se reclaman eventos de la Outbox ni se gastan reintentos, y
  un evento que falla 20 veces pasa a dead-letter con una alerta.
- **Dónde se verificó:** pruebas automáticas (`circuit-breaker.spec.ts`,
  `bulkhead.spec.ts`, `integration-stock-sync.service.spec.ts`,
  `reservations.booking-resilience.spec.ts`) y la migración
  `202612190001_outbox_resiliencia.sql`, aplicada en una base PostgreSQL de
  prueba con la Outbox real: las esperas salieron 1, 3, 7, 9 y 16 s (jitter) y
  al intento 20 el evento pasó a dead-letter sin bloquear a los demás.
- **Por qué no en producción:** apagar Booking no depende de este equipo, y
  apuntar el backend real a una URL falsa consumiría intentos de eventos reales
  de la Outbox. Ese blast radius no es mínimo, así que no se hizo.
- **Cómo se haría con blast radius mínimo:** coordinar con el equipo de Booking
  una ventana en su entorno de pruebas, o levantar una segunda instancia local
  con una base de Supabase separada.
