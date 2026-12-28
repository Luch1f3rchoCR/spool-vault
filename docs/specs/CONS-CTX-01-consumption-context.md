# CONS-CTX-01 — Consumo con proyecto o consumo individual (#103)

**Estado:** IMPLEMENTADO EN PR (borrador) · contrato aditivo preparado y probado en PostgreSQL aislado, **NO aplicado en Supabase**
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

## Contrato aditivo preparado (2026-12-27 · NO aplicado en Supabase)

Autorizado por Founder HQ solo para desarrollo y PostgreSQL aislado. Migración `supabase/migrations/20261227170000_consumption_project_link.sql`.

**Caso cubierto:** consumo de un proyecto sin impresión (purga, prueba de color, pieza suelta).

1. **Esquema:** `consumption_logs.project_id uuid` nulable, con FK compuesta del mismo dueño hacia `print_projects (id, user_id)` (índice único nuevo `print_projects_id_user_idx`) y `on delete set null (project_id)`. Requiere PostgreSQL 15 o superior. El histórico queda en NULL; no se infiere ningún vínculo por nombre.
2. **Función:** `record_consumption_v2(p_request_id uuid, p_values jsonb)`, SECURITY INVOKER, `execute` solo para `authenticated`.
   - Usa la misma clave consultiva y la misma búsqueda por `(user_id, request_id)` que v1: un `request_id` es una sola operación en ambas versiones (probado también con dos sesiones concurrentes).
   - Repetición idéntica: devuelve el resultado original. Con otros datos: `22023` «ya existe con datos diferentes» (el cliente lo trata como incierto). Una solicitud de v1 repetida por v2 se compara con lo que v1 guardó; v1 repitiendo una de v2 devuelve el resultado guardado (v1 sin cambios).
   - Con proyecto: valida dueño y que no esté archivado (bloqueo `for share` contra un borrado concurrente) y guarda el nombre del proyecto como instantánea, ignorando el texto del cliente. Sin proyecto: exige la descripción.
   - Rechaza rollo archivado, gramos ≤ 0, más de dos decimales o por encima del saldo, fecha futura y notas que imiten el marcador `production-run:`.
   - Costo congelado con la misma regla que v1.
3. **Contabilidad:** el consumo sin impresión no entra en ninguna corrida ni en `production_run_*`; `complete_production_run_v4` no cambia. Probado: corrida de 180 g + consumo vinculado de 12,5 g = una resta cada uno, sin duplicación.
4. **Archivo, renombrado y borrado:** archivar o renombrar el proyecto conserva el vínculo y la instantánea. Borrarlo pone `project_id` en NULL y conserva el log, su nombre y su costo (misma regla que `production_runs`). No hay cascada destructiva.
5. **Exportación:** `export_my_data` incluye `project_id` sin cambios en la función, solo para los logs propios.
6. **Cliente (PR #108):** uso individual y «Consumo sin impresión» del proyecto usan v2; «Lo imprimí» sigue por producción. **Orden de publicación:** aplicar la migración antes de desplegar este cliente. Revertir el cliente no requiere cambios en la base.
7. **Pruebas:** `supabase/tests/consumption_project_link.sql` y la carrera E de `tests/local-database-races.cjs`.

## Verificación

- `tests/consumption.test.cjs` (5 casos).
- `tests/consumption.browser.cjs`, a 320, 390 y 1280 px autenticado más modo local a 390 px. Cubre: validación, respuesta perdida, recarga, reintento exacto, cambio de cuenta durante la solicitud, proyecto por ID mediante producción, homónimos, receta sin el material, renombrado, una sola resta, ausencia de corridas falsas y consumo sin impresión vinculado por ID.
