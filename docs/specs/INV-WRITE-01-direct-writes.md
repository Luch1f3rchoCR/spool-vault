# INV-WRITE-01 — Escrituras directas de rollos y consumos

**Estado:** GRILLING
**Tipo:** Bug (integridad de historial)
**Ejecutor:** Jean-Claude
**Boleta:** #111 · independiente del release #109/#110

## Problema

El Data API permite que cada cuenta modifique **sus propios** rollos y consumos por fuera de las RPC transaccionales. No hay fuga entre cuentas: RLS y los privilegios lo impiden. El riesgo es que el historial propio se puede reescribir sin dejar rastro, ya sea por un cliente modificado, un script o un error.

## Inventario verificado

El esquema alojado coincide con el de `main` 43fb96d: en todas las categorías la huella del esquema público, permisos incluidos, es idéntica (comprobado el 2026-12-27 con lectura de metadatos). Las pruebas se hicieron en PostgreSQL 17 aislado, con datos sintéticos.

| Operación directa (rol `authenticated`, filas propias) | Hoy | Tras 01a | Propuesta 01b |
|---|---|---|---|
| UPDATE de saldo, costos, compra, spool o request ids del rollo | **Permitido**, sin evento | Permitido (residual) | Rechazado salvo escritura marcada por el servidor |
| UPDATE de metadatos del rollo (QR, NFC, ubicación, notas) | Permitido | Permitido | Permitido (el cliente escribe `qr_payload` directo) |
| DELETE de rollo | Bloqueado: no hay privilegio de tabla aunque exista la política | Igual | Igual |
| Cambiar `user_id` del rollo | Bloqueado por RLS (with check) | Igual | Igual |
| UPDATE de gramos o costo de un consumo | **Permitido**; el trigger mueve el saldo | **Rechazado** (42501) | Rechazado |
| DELETE de un consumo (también de producción) | **Permitido**; el saldo vuelve y la línea de producción queda huérfana | **Rechazado** (42501) | Rechazado |
| INSERT de consumo con costo arbitrario | **Permitido** (fuera de la RPC) | Permitido (residual) | Rechazado salvo escritura marcada |
| Cualquier escritura sobre filas de otra cuenta | Bloqueado | Igual | Igual |
| Cualquier escritura como `anon` | Bloqueado | Igual | Igual |

**Dependencias.** Todas las RPC son SECURITY INVOKER: necesitan los privilegios de tabla del usuario.

- **UPDATE de rollos:** `record_roll_weight` y `record_roll_weight_v2`, `update_filament_roll`, `register_missing_purchase`, `assign_spool_to_roll`, `release_spool_from_roll`, `set_spool_retired`, y los triggers `sync_roll_after_consumption` (consumo y producción) y `sync_roll_after_purchase_correction`.
- **INSERT de consumos:** `record_consumption` y `record_consumption_v2`, y `complete_production_run*`.
- **UPDATE o DELETE de consumos:** ninguna RPC los usa. Solo las cascadas de FK, que corren como dueño de la tabla.

Por eso revocar UPDATE de rollos o INSERT de consumos rompería los flujos legítimos. La prueba de concepto lo confirma: con la guardia instalada sin marca, fallan las 5 RPC probadas.

**F6, hallazgo anterior a este trabajo:** el borrado administrativo de una cuenta que tiene consumos falla. La cascada dispara `sync_roll_after_consumption`, que exige `auth.uid()`. La app no tiene borrado de cuenta, pero cualquier baja hecha por soporte queda bloqueada. Está fijado en `inventory_direct_writes.sql` y no se corrige aquí.

## Propuesta

### 01a, preparada en esta rama (migración aditiva, sin cambios de funciones)

Migración `20261228120000_consumption_logs_append_only`: revoca `UPDATE` y `DELETE` de `consumption_logs` a `authenticated` y `anon`, y elimina sus dos políticas. El historial de consumos queda append-only para el API.

- No cambia funciones, columnas ni filas.
- Las cascadas de dueño (proyecto borrado → `project_id` a null en #103, roll o cuenta) siguen funcionando.
- **Reversión:** `grant update, delete on public.consumption_logs to authenticated` y recrear las dos políticas de `schema.sql`.
- Es compatible con `main` y con el candidato #110: las suites SQL y las carreras A–E pasan combinadas.

### 01b, solo diseño y prueba de concepto (requiere decisión)

Un trigger `BEFORE UPDATE` en `filament_rolls` rechaza cambios en las columnas de saldo y costo, salvo que la transacción tenga la marca local `proper.ledger_write = on`.

- La marca solo la ponen las funciones del servidor, con `set_config(..., true)`, que vive en `pg_catalog` y el Data API no expone. Dura solo hasta el final de la transacción.
- Lo mismo aplicaría a `INSERT` en `consumption_logs`.
- No usa SECURITY DEFINER ni revoca privilegios globales.
- **Costo:** agregar una línea a cada función escritora (unas 12, incluidas las v2 del candidato) y una prueba de catálogo que falle si una función nueva escribe en esas tablas sin marca.
- `roll_ledger_guard_proof.sql` demuestra cuatro cosas: rechaza la edición directa, permite metadatos, una función con marca pasa, y el mapa de dependencias queda fijado.

## Fuera de alcance

- Aplicar 01a o 01b en Supabase alojado.
- Corregir F6.
- Cambiar la UI.
- Incorporar esta boleta al release #109.

## Criterios de aceptación

- [x] Inventario verificable de permisos y dependencias, que distinga política de privilegio efectivo.
- [x] Casos reproducibles en PostgreSQL aislado que cubran éxito, rechazo, reintento, aislamiento y cascadas.
- [x] Propuesta 01a con reversión; diseño 01b con prueba de concepto y lista de dependencias.
- [ ] Validación de seguridad y aceptación de Founder HQ antes de cualquier cambio en producción.

## Verificación

- `node tests/local-database.cjs`: todas las suites, incluidas `inventory_direct_writes.sql` y `roll_ledger_guard_proof.sql`.
- Mutación: sin el `revoke`, la suite falla con `logs UPDATE still granted`.
- Combinado con el candidato #110 (fusión local descartable, no publicada): suites SQL y carreras A–E en verde.

## Preguntas abiertas

1. ¿01a se aplica después del release #109 o junto con él?
2. ¿01b se implementa completo, con la marca en cada función y la prueba de catálogo?
3. ¿F6 se registra como boleta propia?
