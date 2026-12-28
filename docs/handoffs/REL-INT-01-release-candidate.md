# REL-INT-01 · Runbook del release consolidado (#109)

**Estado:** CANDIDATO DEFINITIVO PROBADO EN AISLAMIENTO · 2026-12-27.

Este documento no autoriza ningún merge, migración alojada ni despliegue. Cada fase marcada **[GO]** necesita autorización explícita del fundador. Si se cumple un criterio de detención, se detiene ahí y no se avanza a la fase siguiente.

## 1. Identidad del candidato

- **Rama:** `release/109-rel-int-01`. **PR:** #110, en borrador.
- **Base:** `main` `43fb96d448be9cc129d2b5e9e88e83b5a48b4442`. Es lo que hoy está en producción (`dpl_7xdcJqbrdr8Y3iuxfaGwD4SarsyB`).
- **SHA exacto:** el head de la rama, registrado en el último comentario de #109 y en el cuerpo de #110. Antes de cada fase, comparar `git rev-parse origin/release/109-rel-int-01` con ese valor. Si no coincide, **detener**.

## 2. Matriz de boletas y PR incluidos

| Orden | Boleta | PR | Rama @ head incluido | Esquema |
|---|---|---|---|---|
| 1 | #104 DEV-TRACE-01 | #105 | `docs/104-dev-case-traceability` @ `df51812` | — |
| 2 | #101 INV-REC-01a | #106 | `feat/101-inv-rec-01a` @ `7f1d230` | `20261227160000_roll_weight_expected_balance` |
| 3 | #102 INV-REPL-01 | #107 | `feat/102-inv-repl-01` @ `cee58f5` (base #106) | — |
| 4 | #103 CONS-CTX-01 | #108 | `feat/103-cons-ctx-01` @ `9a6c270` (base #106) | `20261227170000_consumption_project_link` |
| 5 | SIP-01b | #94 | `feat/sip-01b-known-filament-card` @ `5794203` | — |
| 6 | #96 PROD-SAFE-01 | #99 | `feat/prod-safe-01` @ `2f85b40` | — (usa `complete_production_run_v4`) |

Commits propios de #109:
- La resolución del conflicto con #94.
- La prueba de navegador de #102 con #103.
- La prueba SQL conjunta `release_rel_int_01.sql`.
- Los scripts `REL-INT-01-verify.sql` y `REL-INT-01-rollback.sql`.
- Este runbook.

**Fuera del release:**
- INV-REC-01b.
- #97/#100, que sigue en discovery.
- #98, #87, #88, #91 y #92.
- #111/#112 (INV-WRITE-01, independiente).

## 3. Conflictos resueltos

- **#94 frente a #106:** «Comprar de nuevo» pasó a `reorderFromRoll()` en la ficha modal. Copia la línea comercial y el peso nominal solo si existe; nunca copia el precio.
- **#107 frente a #108:** el choque en `ROADMAP.md` se corrigió en #108.
- **#99:** entra sin conflictos. El selector de prueba que chocaba ya se corrigió en #108.
- **Pilas:** #107 y #108 están rebasados sobre el head actual de #106, sin commits duplicados.

## 4. Evidencia consolidada

Todo en PostgreSQL 17 aislado (`network none`, tmpfs, datos sintéticos).

**Migraciones y suites SQL**
- Pasan las 30 migraciones y todas las suites, incluidas `roll_weight_expected_balance.sql` y `consumption_project_link.sql`.
- `release_rel_int_01.sql` recorre el flujo conjunto:
  - 180 g repartidos 120 + 60 entre dos rollos del mismo perfil.
  - Un ajuste con saldo viejo se rechaza sin escribir.
  - El ajuste correcto queda como evento físico, no como consumo.
  - Un consumo de proyecto sin impresión queda vinculado por ID y no se duplica con producción.
  - Los reintentos de las tres operaciones devuelven el resultado original.
  - La disponibilidad agrupada es la suma de los rollos activos, y los rollos físicos siguen separados.
  - Cada cuenta queda aislada.
- Las carreras A–E se corrieron con dos sesiones reales.
- Mutaciones: si se quita la comparación de saldo o de proyecto en el replay, las pruebas fallan.

**Equivalencia con producción**
- La huella del esquema `public` alojado, leída en modo solo lectura, coincide con la de `main` en las 8 categorías: columnas, restricciones, 54 funciones, permisos, índices, políticas, RLS y triggers.
- Los 25 timestamps distintos son solo del historial de migraciones. Los objetos son idénticos.

**Reversión**
- Ciclo probado: aplicar → negarse a revertir con datos v2 → revertir dos veces → esquema igual a `main` → reaplicar → esquema igual al candidato.

**Cliente**
- Pasan las pruebas unitarias, TypeScript, `next build` y `git diff --check`.
- Navegador a 320, 390 y 1280 px y en modo local; el detalle está en el comentario de #109.

## 5. Punto de recuperación

**Hallazgo:** la organización de Supabase está en el plan **Free**. Supabase solo hace backups diarios en Pro, Team y Enterprise, y PITR es un add-on pago. **Hoy no existe ningún punto de recuperación de la plataforma.**

Antes de migrar se necesitan tres cosas:

1. **Backup lógico tomado por el fundador** con su sesión de la CLI. Contiene inventario privado, así que no lo toma el agente.
   - Comandos: `supabase db dump --linked -f roles.sql --role-only`, luego `-f schema.sql` y luego `-f data.sql --use-copy --data-only`.
   - Guardarlo cifrado y fuera del equipo, anotando fecha, hora y tamaños.
2. **Prueba de restauración** del dump en un PostgreSQL 17 local aislado, hecha por el fundador o con su autorización expresa. Comparar los conteos por tabla.
3. **Reversión de esquema ya probada:** `docs/handoffs/REL-INT-01-rollback.sql`. Solo sirve mientras no existan datos v2; si ya existen, se niega a correr. En ese caso el esquema no se revierte: es aditivo y v1 sigue funcionando.

Restaurar el dump completo es el último recurso. Reemplaza todo lo que pasó después del dump, incluidos los cambios de WayForge.

## 6. Fases

### F0 · Preflight, solo lectura (sin GO)

1. Confirmar el SHA del candidato (§1).
2. Correr `docs/handoffs/REL-INT-01-verify.sql` en el SQL Editor: deben salir las 8 huellas **BEFORE**.
3. Confirmar en `list_migrations` que no figuran `roll_weight_expected_balance` ni `consumption_project_link`.
4. Confirmar en Vercel que el despliegue de producción vigente es `dpl_7xdcJqbrdr8Y3iuxfaGwD4SarsyB` (`43fb96d`, READY) y que es candidato a rollback.

### F1 · Backup [GO del fundador]

Puntos 1 y 2 de §5.

### F2 · Migraciones [GO]

1. Aplicar **una por una**, con `apply_migration` (MCP) o el SQL Editor: primero `20261227160000_roll_weight_expected_balance`, después `20261227170000_consumption_project_link`.
2. **No** usar `supabase db push` ni `migration repair`. Con 25 versiones distintas, la CLI tomaría migraciones antiguas como pendientes.
3. Impacto: las tablas pesan entre 64 y 184 kB. Agregar las columnas nulas y los dos índices toma milisegundos, y la FK se valida sobre columnas nulas.
4. Entre F2 y F4 el cliente actual sigue usando v1, que es compatible.

### F3 · Verificación de contratos (sin GO; detiene si falla)

1. `REL-INT-01-verify.sql` debe devolver las 8 huellas **AFTER**. Eso confirma:
   - que las v1 no cambiaron;
   - que las v2 tienen `def=false`, `search_path=''`, `anon=false` y `auth=true`;
   - que permisos y políticas no cambiaron.
2. Los asesores de seguridad y rendimiento no muestran hallazgos nuevos atribuibles a las migraciones.
3. Por metadatos, `consumption_logs.project_id` y `weighing_events.request_payload` existen y están nulos en todas las filas.

### F4 · Integración y publicación única [GO]

1. Cambiar la base de #107 y #108 a `main`. Es solo metadato y no despliega nada.
2. Quitar «NO FUSIONAR» del título de #110 y marcarlo listo.
3. Hacer **un único merge** de #110 con *merge commit*, nunca squash ni rebase, para que `main` contenga exactamente los heads de §2.
   - Esto dispara **un solo** despliegue de producción.
   - GitHub debería marcar #105, #106, #107, #108, #94 y #99 como fusionados. El que no quede marcado se cierra con un comentario que apunte al SHA del merge.
4. Esperar a que Vercel quede en READY con el SHA del merge.

### F5 · Humo autenticado (sin GO adicional; detiene si falla)

Con una cuenta de prueba dedicada (`*@example.invalid` o la cuenta de tester que defina el fundador), nunca con el inventario de WayForge:

1. Crear 2 rollos iguales (PLA Basic Black): uno de 120 g y otro de 1000 g.
2. Planificar una producción de 180 g: debe advertir el agotamiento y proponer 120 + 60. Cerrarla.
3. Ajustar el saldo de 940 a 930: sin conflicto.
4. Repetir ese ajuste desde una segunda pestaña con el saldo viejo: aparece el aviso de conflicto y no se escribe nada.
5. Registrar un consumo de proyecto sin impresión (12.5 g): aparece en el historial y en «Proyectos vinculados».
6. Registrar un consumo individual.
7. «Por comprar» agrupa los dos rollos, y «Comprar de nuevo» precarga sin precio.
8. La consola no muestra errores y la exportación incluye `project_id`.

**No borrar la cuenta de prueba después.** Por el hallazgo F6 de #111, el borrado administrativo de una cuenta con consumos falla. Dejarla archivada o identificada.

### Rollback de aplicación

- **Cuándo:** si falla F5, aparecen errores en producción o lo decide el fundador.
- **Cómo:** Vercel → *Instant Rollback* a `dpl_7xdcJqbrdr8Y3iuxfaGwD4SarsyB`.
- **Qué queda:** el cliente anterior usa v1, que no cambió. Los datos escritos por v2 siguen siendo legibles; para ese cliente son columnas nulas.
- **Código:** revertir el merge en `main` con un PR nuevo, sin force-push.
- **Esquema:** solo con decisión expresa (§5.3).

## 7. Criterios de detención

- El SHA del candidato no coincide.
- Las huellas BEFORE no coinciden, o alguna de las dos migraciones ya figura como aplicada.
- No hay un backup lógico verificado (F1).
- Cualquier error al aplicar una migración: la transacción de esa migración se revierte sola y no se aplica la siguiente.
- Las huellas AFTER no coinciden, o los asesores muestran un hallazgo de seguridad nuevo.
- El build de producción falla o el despliegue no queda en READY.
- Falla cualquier paso de F5, o aparece un error en la consola o en los logs de Supabase durante F5.

## 8. Riesgos residuales

- **Sin backups de plataforma (plan Free):** la recuperación depende del dump manual de F1.
- **Escrituras directas sobre los datos propios (#111):** el dueño todavía puede editar el saldo y los costos de un rollo, e insertar consumos, por fuera de las RPC. #112 propone 01a (consumos append-only) y 01b (guardia del ledger); ninguno está en este release.
- **F6:** el borrado administrativo de cuentas con consumos falla. Es un problema anterior a este trabajo.
- Hasta F5 no hay ninguna prueba autenticada contra el Supabase real. Los Preview funcionan en modo demo porque las variables de Supabase solo existen en Production.
- INV-REC-01b (conciliación de varios rollos) sigue pendiente.

## 9. Disparadores verificados (solo lectura, 2026-12-27)

- **Vercel:** la rama de producción es `main`; no hay deploy hooks ni comando para ignorar builds. Supabase, Resend y BCCR solo existen en Production.
- **GitHub:** no hay workflows de Actions ni webhooks. Publicar ramas o PR en borrador solo genera Preview.
