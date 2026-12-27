# CONS-CTX-01 — Consumo con proyecto o consumo individual (#103)

**Estado:** IMPLEMENTADO EN PR (borrador) · propuesta de contrato aditivo en DRAFT
**Tipo:** Feature
**Ejecutor:** JC

## Problema

«Registrar consumo» pedía un nombre de proyecto en texto libre. `record_consumption` solo recibe `p_project_name text` y `consumption_logs` no tiene `project_id`. Por eso, elegir un proyecto de una lista y copiar su nombre crearía una asociación aparente, no real, que falla con proyectos homónimos o renombrados.

## Auditoría (2026-12-27)

| Ruta | Contrato | ¿Vincula por ID? | Resta y costo |
|---|---|---|---|
| Consumo manual | `record_consumption(p_request_id, p_roll_id, p_project_name, p_grams_used, p_consumed_at, p_notes)` | No: guarda solo texto | Una resta, con bloqueo de fila y costo congelado por gramo |
| Producción | `complete_production_run_v4(p_request_id, p_values)` | Sí: `production_runs.project_id`, más una línea por rollo en `production_run_filaments` | Una resta por línea; crea `consumption_logs` con la nota `production-run:<id>` |

Fallos encontrados en el flujo anterior, todos corregidos en este PR:

1. **Payload modificado tras un error incierto.** El `request_id` se reutilizaba por rollo. Si el usuario corregía los gramos y reenviaba, el servidor repetía el resultado del primer intento y la UI decía «ya estaba registrado».
2. **Sin aislamiento entre cuentas.** La respuesta de la cuenta A podía aplicarse al estado de la cuenta B.
3. **Sin recuperación tras recargar.** El intento pendiente vivía solo en memoria.
4. **Vínculo aparente.** El texto libre del proyecto se presentaba como si fuera un vínculo real.

## Decisiones implementadas (sin cambios de contrato)

- **Un único modal «Registrar consumo».** Se abre desde la tarjeta, desde la ficha (acción rápida y pestaña Movimientos) y desde el escaneo QR. Sustituye al formulario en línea.
- **Uso individual.** Va por `record_consumption` sin cambios. El campo de texto obligatorio recibe una descripción explícita, por ejemplo «Uso individual · Prueba o calibración · torre de temperatura», nunca un nombre de proyecto.
  - Validación sin ajustes silenciosos: gramos mayores que cero, como máximo dos decimales, no más que el saldo, fecha no futura y tipo de uso obligatorio.
  - Muestra antes de guardar el costo histórico del rollo y el saldo resultante.
- **Intento pendiente.** Sigue el patrón de #101, con la clave `proper-consumption-pending:<uid>`.
  - Si el resultado es incierto, solo se puede reintentar el payload original con el mismo `request_id`.
  - Un rechazo definitivo libera la edición.
  - El intento se resuelve solo cuando aparece un `consumption_log` con ese `request_id`.
  - Descartar borra solo el estado local; no cancela nada en el servidor.
  - Si la cuenta cambia mientras se guarda, la respuesta no se aplica a la cuenta nueva.
- **Para un proyecto.** El proyecto se elige por ID: buscador de proyectos activos de la cuenta, y los homónimos se distinguen por fecha y un código corto del ID.
  - El consumo continúa en el registro de producción de ese proyecto (`complete_production_run_v4`), con el rollo precargado en la línea de receta que le corresponde: primero el filamento exacto, luego el mismo material. La receta guardada no se modifica.
  - Si la receta no usa el material del rollo, se bloquea con una explicación; no se inventa un vínculo.
  - Resultado: queda vinculado por `project_id` y se descuenta una sola vez.
- **Saldo físico aparte.** «Actualizar saldo» y los pesajes (#101) siguen siendo operaciones separadas; un ajuste no es un consumo.

## Propuesta de contrato aditivo (DRAFT · NO aplicada)

**Caso no cubierto:** consumo complementario de un proyecto sin corrida, por ejemplo una pieza reimpresa o un soporte fallido que el usuario quiere imputar al proyecto sin registrar una impresión.

**Propuesta mínima** (una migración nueva y aditiva):

1. `alter table public.consumption_logs add column project_id uuid null`, con una FK compuesta del mismo dueño hacia `print_projects (id, user_id)` mediante una restricción única `(id, user_id)`. El valor es nulo en todo el histórico, que no se reescribe.
2. Una función nueva `record_consumption_v2(p_request_id, p_roll_id, p_project_id uuid null, p_description text, p_grams_used, p_consumed_at, p_notes)`, con SECURITY INVOKER:
   - Toma el mismo bloqueo consultivo y de fila que v1.
   - Valida que el proyecto pertenezca a `auth.uid()` y no esté archivado.
   - Guarda `project_name` como instantánea del nombre en ese momento y `project_id` como vínculo real.
   - Compara el payload al repetir con el mismo `request_id`; si difiere, lo rechaza, en lugar de devolver otro resultado.
   - `record_consumption` (v1) queda intacta.
3. **Semántica de costo y contabilidad:** el consumo complementario es un costo adicional del proyecto, no de una corrida. Los reportes de producción no lo suman a ninguna corrida, y `project_id` permite mostrarlo en la ficha del proyecto sin contarlo dos veces.
4. **Pruebas en PostgreSQL aislado:** éxito, rechazo por proyecto ajeno o archivado, repetición idéntica, repetición con payload distinto, aislamiento por RLS y exportación (`export_my_data`).

Requiere autorización del fundador antes de crear la migración y antes de cualquier aplicación en Supabase alojado.

## Verificación

- `tests/consumption.test.cjs` (4 casos).
- `tests/consumption.browser.cjs`, a 320, 390 y 1280 px autenticado más modo local a 390 px. Cubre: validación, respuesta perdida, recarga, reintento exacto, cambio de cuenta durante la solicitud, proyecto por ID mediante producción, homónimos, receta sin el material, renombrado, una sola resta y ausencia de corridas falsas.
