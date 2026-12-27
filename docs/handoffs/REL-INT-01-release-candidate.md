# REL-INT-01 · Candidato de release consolidado (#109)

**Estado:** CANDIDATO PREPARADO Y PROBADO EN AISLAMIENTO · 2026-12-27. No es una autorización de merge, de migración alojada ni de despliegue. Cada paso de la sección «Orden de publicación» requiere la autorización del fundador.

## Contenido del candidato

Rama `release/109-rel-int-01`, construida desde `main` `43fb96d` fusionando los PR en este orden:

| Orden | Boleta | PR | Rama | Base del PR | Esquema |
|---|---|---|---|---|---|
| 1 | #104 | #105 | `docs/104-dev-case-traceability` | `main` | — |
| 2 | #101 | #106 | `feat/101-inv-rec-01a` | `main` | `20261227160000_roll_weight_expected_balance` |
| 3 | #102 | #107 | `feat/102-inv-repl-01` | rama de #106 | — |
| 4 | #103 | #108 | `feat/103-cons-ctx-01` | rama de #106 | `20261227170000_consumption_project_link` |
| 5 | SIP-01b | #94 | `feat/sip-01b-known-filament-card` | `main` | — |

Commits propios del candidato (#109): la resolución del conflicto con #94 y una prueba de integración de #102 con #103.

## Fuera del candidato (decisión explícita pendiente)

- **#99 PROD-SAFE-01 (#96):** compatible. Fusión local con el candidato (sin publicar): sin conflictos, TypeScript, build, SQL aislado y navegador de #99, #101, #102 y #103 en verde. Solo hizo falta un selector de prueba en #108, ya corregido allí.
- **#98 PROJ-EDIT-01 (#95), #100 MARKET-REPL-01 (#97, discovery), #87, #88:** se fusionan sin conflictos con el candidato; quedan independientes hasta su aceptación.
- **#91 y #92:** un conflicto de una línea en `tests/local-database.cjs` (las dos ramas agregan su prueba al final). Se resuelve conservando ambas líneas. #92 sigue apilado sobre #91.

## Conflictos resueltos

- **#94 frente a #106 (`app/page.tsx`):** #94 ajustaba «Comprar de nuevo» dentro del panel lateral que #106 reemplazó por la ficha modal. Se conserva la ficha y la semántica de #94 pasa a `reorderFromRoll()`: línea comercial tal como está registrada y peso nominal solo si existe; nunca precio ni presentación. Cubre la ficha, sus acciones y «Comprar de nuevo» de reposición.
- **#107 frente a #108 (`ROADMAP.md`):** corregido en #108; ya no se solapan.
- **Pilas:** #107 y #108 se rebasaron sobre el nuevo head de #106 (sin commits duplicados). Al fusionar #106 por merge commit, GitHub reapunta #107 y #108 a `main`.

## Orden de publicación propuesto (con rollback)

1. **Migraciones en Supabase alojado** (con autorización aparte), las dos son aditivas y no rompen el cliente actual: `20261227160000` y luego `20261227170000` (requiere PostgreSQL 15 o superior). Después, revisar los asesores, confirmar permisos (`authenticated` sí, `anon` no) y confirmar que ningún registro existente cambió (las columnas nuevas quedan en NULL).
   - *Rollback:* no hace falta para el cliente actual, que sigue usando v1. Si se quiere retirar, primero hay que verificar que no existan filas escritas por v2; luego se eliminan las funciones v2, la FK, el índice y las columnas nuevas. No hacerlo si ya hay vínculos reales.
2. **Merge de los PR en orden:** #105 → #106 → #107 → #108 → #94, o el candidato como un solo PR. Recomiendo los PR individuales para conservar la trazabilidad por boleta.
3. **Despliegue de producción** (rama `main` → Vercel), solo después del paso 1. **Si el cliente se publica sin las migraciones, «Actualizar saldo» y «Registrar consumo» fallan**: el servidor rechaza la llamada y no se escribe nada.
   - *Rollback:* promover el despliegue anterior en Vercel. v1 sigue intacta y los datos escritos por v2 siguen siendo legibles por el cliente anterior.
4. **Humo autenticado** con una cuenta de prueba, nunca sobre el inventario de WayForge: 36→0, conflicto de saldo, consumo individual y consumo de proyecto sin impresión. Revisar la consola.

## Disparadores verificados (solo lectura, 2026-12-27)

- Vercel: proyecto `spool-vault`, rama de producción `main`, sin deploy hooks y sin comando para ignorar builds. Las variables de Supabase, Resend y BCCR solo existen para Production; los Preview funcionan en modo local/demo y no tocan ninguna base.
- GitHub: sin workflows de Actions ni webhooks de repositorio. Publicar ramas o PR en borrador solo genera Preview.

## Evidencia del candidato

- SQL en PostgreSQL 17 aislado (`network none`): todas las migraciones, todas las suites y las nuevas `roll_weight_expected_balance.sql` y `consumption_project_link.sql`, más las carreras A–E de `tests/local-database-races.cjs` entre dos sesiones reales. Las dos migraciones también se reaplicaron dentro de una transacción revertida.
- 15 suites unitarias, TypeScript, `next build`, `git diff --check`.
- 13 suites de navegador a 320, 390 y 1280 px, más modo local donde aplica.
- Mutaciones: al desactivar la comparación de saldo o la del proyecto en el replay, las pruebas fallan.

## Riesgos residuales

- La RLS de `filament_rolls` y `consumption_logs` todavía permite al dueño actualizar o borrar directamente por fuera de las funciones. Ya era así antes de este candidato; no se amplía aquí.
- 01b (conciliación de varios rollos) sigue sin implementarse.
- No hay prueba autenticada contra Supabase real; los checks de Preview no prueban persistencia.
