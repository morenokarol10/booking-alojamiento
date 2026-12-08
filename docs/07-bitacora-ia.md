# 07 · Bitácora de uso crítico de IA (Criterio 3, 20 %)

La rúbrica pide que la IA se use para acelerar el ensamblaje y para auditar,
**con decisiones propias documentadas y no aceptación ciega**. Esta bitácora
registra qué propuso el agente, qué se verificó con evidencia propia y qué
se corrigió o decidió.

Niveles de IA usados (según los talleres del curso): **Nivel 2, borrador**
(la IA escribe la primera versión y el equipo la verifica) y **Nivel 3,
revisor** (la IA audita lo existente y el equipo decide qué hacer con cada
hallazgo).

## 1. Registro por entrega

| Entrega | Nivel | Qué hizo la IA | Cómo se verificó | Resultado |
| :--- | :---: | :--- | :--- | :--- |
| Auditoría Reto 2 → Reto 3 | 3 | Comparó el código con la teoría (Semanas 1–11) y listó faltantes | Se revisó cada faltante contra el código | Base de `02-auditoria-retos.md` |
| Normalización 3FN | 2 | Escribió la migración | Ejecutada en Supabase real | ❌ **Falló dos veces** (ver sección 2) y se corrigió |
| Revisión de teoría 12–16 | 3 | Propuso un plan de 6 puntos | Se aprobó y se ejecutó **punto por punto** | Cada punto se cerró antes de abrir el siguiente |
| P1 · Circuit Breaker, Bulkhead, DLQ | 2 | Código y pruebas | `npm test` (130 pruebas), build, lint 0; migración aplicada | ✅ |
| P2 · Reintentos y estados en la app | 2 | Código de la app | Prueba del caos con modo avión en el celular | ✅ Una sola reserva |
| P3 · JSON-LD y HAL | 2 | Negociación por `Accept` | Consultas reales contra Azure | ✅ |
| P4 · Rate-limit y correlation-id | 2 | Middlewares | 12 logins en Azure: 401×10, 429×2 | ✅ |
| P5 · Pipeline ETL | 2 | Pipeline, CSV legado y migración | Ejecución contra Supabase real: 39 cargados, 10 rechazados | ✅ |
| P6 · Auditoría de rutas | 3 | Extrajo rutas y protecciones del código | Comparación con los controladores | Hallazgo H1 abierto (`05-auditoria-rutas.md`) |

## 2. Casos donde la IA se equivocó y la verificación lo detectó

Estos casos son la evidencia más fuerte para la rúbrica: la propuesta parecía
correcta, pero la base real demostró lo contrario.

**Caso 1 · Tabla `proveedores` ya existente.** La IA creó la tabla con
`CREATE TABLE IF NOT EXISTS proveedores` sin saber que en Supabase ya había
una tabla con ese nombre y otro esquema. Al ejecutar apareció
`null value in column "codigo_proveedor" of relation "proveedores"`.
**Corrección:** renombrar a `proveedores_alojamiento` en toda la migración.
**Lección:** `IF NOT EXISTS` oculta conflictos en lugar de evitarlos.

**Caso 2 · Columna `servicios` asumida como arreglo.** La IA supuso que
`servicios` era `TEXT[]`, pero en la base real es JSON, y apareció
`malformed array literal`. **Corrección:** función
`normalizar_lista_texto(jsonb)`, probada con columnas TEXT[], JSONB y texto
JSON. **Lección:** el esquema real manda sobre el que se supone desde el código.

**Caso 3 · "Verde" no significaba "desplegado".** Después de varios `git push`,
el health seguía en `GREEN`, pero `uptime_seconds` no se reiniciaba: el
código estaba en la rama `feature/mobile-react-native` y Azure solo despliega
`main`. Se diagnosticó con `git branch` y el historial de GitHub Actions, y
se resolvió con un Pull Request. Detalle en `04-game-day.md`, E4.

**Caso 4 · Errores encontrados por las propias pruebas.** Durante la escritura,
las pruebas detectaron una condición de carrera en el Bulkhead (se corrigió
con entrega directa del cupo) y un error de orden de claves foráneas en el
ETL (ahora la ejecución se registra primero como `EN_CURSO`).

## 3. Decisiones tomadas por la estudiante (no por la IA)

- Ejecutar el plan **punto por punto**, verificando cada uno en su máquina y en
  Azure antes de avanzar.
- Integrar siempre por **Pull Request** a `main`, sin subir directo.
- Pausar el punto 6 para atender primero la prueba pedida por el equipo de
  Booking (alojamiento "MOVIL PRUEBA KAROL", $40 por noche), creada desde el
  panel de administración.
- No ejecutar en producción el experimento "Booking caído" (E5), porque su
  blast radius afectaba eventos reales de la Outbox.

> ✏️ **Por completar por la estudiante:** decisión sobre el hallazgo H1 de
> `05-auditoria-rutas.md` (límite propio para `POST /api/v2/alojamientos/availability`)
> y una reflexión breve en sus propias palabras sobre qué aprendió de los
> casos 1 a 3.

## 4. Reglas que se siguieron con la IA

1. Nada se considera hecho hasta verlo funcionar fuera del agente: terminal,
   Supabase, Azure o el celular.
2. Las migraciones se prueban en la base real antes de documentarlas como aplicadas.
3. Los secretos (claves de Supabase, API Keys de Booking) nunca se pegan en el chat.
4. La documentación solo registra resultados observados; lo no verificado se
   marca como pendiente (por ejemplo E5 en el game day).
