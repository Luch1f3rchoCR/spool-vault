# SIP-01 — Smart Inventory & Purchasing V1

**Estado:** SIP-01a en `main` (PR #93, aceptación en producción) · SIP-01b tarjeta de características `VERIFYING` · FIL-01 (catálogo) `DRAFT`
**Tipo:** Feature
**Ejecutor:** Claude Code (SIP-01a). FIL-01 sin asignar.
**Origen:** discovery READ-ONLY 2026-12-15 sobre `main` `e866bfc`; alcance SIP-01a aprobado por el fundador el 2026-12-15.

## Problema

1. Recomprar un filamento conocido obliga a reescribir marca, material, línea, nombre del color y HEX (caso: Bambu Lab PLA Basic Sakura Pink).
2. Varios rollos iguales exigen una línea completa por rollo (caso: PLA Basic Black × 2).

## Objetivo

Registrar una compra con varios filamentos y cantidades, reutilizando filamentos conocidos, sin perder que cada rollo es una unidad física independiente (ID, saldo, costo, estado, consumos, pesajes, QR/NFC y spool propios).

## Contexto relevante

- `AGENTS.md`, sección de compras en `ATOMICITY_AUDIT.md`, `docs/PURCHASE_LINE_COMPOSER.md`.
- `supabase/migrations/20260910135214_purchase_order_new_filaments.sql` (`create_purchase_order_v3`) y `20260829183000_purchase_orders.sql` (prorrateo).
- `components/purchase-orders-modal.tsx`, `createPurchaseOrder` en `app/page.tsx`, `lib/purchase-order-groups.ts`.

## Hallazgos del discovery (AS-IS en `e866bfc`)

- La identidad del material se copia como texto en cada rollo, compra e ítem; no existe catálogo persistente. Marca, material, línea y colores de ejemplo son listas estáticas en `app/page.tsx`. `filamentPurchaseKey()` agrupa por marca, material, línea y nombre, pero **sin HEX**.
- `filament_rolls` no tiene diámetro, acabado ni SKU. `spool_types` es el precedente catálogo/instancia; `filament_print_profiles` sigue atado a rollo + impresora.
- v3 crea un rollo + compra por cada elemento de `new_rolls` y prorratea **por compra, es decir, por rollo físico**. El límite de 100 cuenta compras existentes + rollos nuevos; el payload admite hasta 100 KB.
- Riesgo existente: con muchos rollos y un cargo muy pequeño, el redondeo `per_unit`/`by_value` puede dejar un residuo negativo en la última partida, y el servidor rechaza la orden completa (sin escribir nada).
- Brecha existente, resuelta en SIP-01a: el intento de guardado vivía solo en memoria; tras recargar se perdían el borrador y la clave de idempotencia.
- Smart Restock existe solo como nota de Founder HQ (2026-11-27); Product Experience & Onboarding V1 no tiene documentación formal. Ninguno condiciona SIP-01a.

## Decisiones cerradas

- **Compras múltiples:** la cantidad vive solo en el borrador. El cliente expande cada línea comercial en N rollos con `line_id` estables, generados al cambiar la cantidad y nunca al guardar, y llama a v3 sin cambios. Se descartan la expansión en servidor (v4) y los grupos comerciales persistentes, porque no hay necesidad comprobada: el grupo se reconstruye desde `purchase_order_items`.
- **Precio:** se escribe por rollo; el subtotal se calcula y no se edita. El último precio pagado se muestra como referencia identificada y nunca se copia.
- **Reparto manual:** se escribe por línea visible y se divide entre sus rollos al céntimo exacto (partes ≥ 0, diferencia máxima de ₡0,01; el residuo va a los primeros rollos).
- **Filamento conocido (SIP-01a):** se deriva de rollos y compras propios, identificado por marca, material, línea, nombre y HEX. No se crea ningún catálogo persistente provisional.
- **Recuperación:** el intento exacto (`request_id` + payload) se guarda en `sessionStorage` por usuario antes de enviar, siguiendo el precedente de Insumos y Perfiles. Se resuelve solo cuando la orden ya aparece cargada (`purchase_orders.request_id`) y no se mezcla entre cuentas.
- **Intento inmutable (hardening 2026-12-15):** mientras el resultado sea incierto, el intento guardado no se sobrescribe. Solo se reenvía su `request_id` y payload originales. El borrador que lo produjo queda fijado, y cualquier otro borrador («Nueva orden», «Comprar de nuevo») se puede preparar pero no guardar hasta resolverlo.
- **Rechazo definitivo frente a incierto:** solo un error de validación del servidor (HTTP 4xx con SQLSTATE de validación o restricción, `classifyOrderFailure`) libera el intento y permite corregir y guardar como una operación nueva. La red, timeouts, 5xx, sesión o permisos, respuestas vacías o incompletas, y «ya existe con datos diferentes» (que implica que la orden se guardó) se tratan como inciertos.
- **«Dejar de seguir en este dispositivo»:** solo olvida el seguimiento local, previa confirmación. No cancela nada en el servidor; si la orden se guardó, aparece al recargar.
- **Tarjeta de características (SIP-01b, 2026-12-17):** al elegir un filamento conocido o usar «Comprar de nuevo», marca, material, línea, nombre, HEX y peso nominal se muestran en una tarjeta compacta, junto con la referencia de la última compra. El formulario pide solo cantidad, precio por rollo, presentación y ubicación. «Editar características» abre los campos ya precargados y «Cambiar filamento» limpia solo la identidad. La tarjeta se deriva de la identidad de la línea, así que también aparece al editar una línea incluida. Se recupera solo lo registrado: un filamento sin línea comercial queda «Sin línea» (null) y ya no se inventa «Genérico». Precio, costo de spool, presentación, proveedor y ubicación nunca se copian.
- **Cuenta activa:** el estado «Guardando» y el resultado pertenecen a la cuenta que inició el guardado. Si la cuenta cambia durante la solicitud, la respuesta no se muestra ni se mezcla, y la cuenta original la recupera por `request_id`.

## Alcance SIP-01a

- Cantidad de rollos por línea, peso y precio por rollo, subtotal de línea; contador «N líneas · M rollos físicos».
- Varias líneas con cantidades distintas; editar o quitar antes de guardar; el límite de 100 se cuenta en rollos físicos.
- Buscador «Buscar filamento conocido» en el editor de línea (marca, material, línea, color, HEX), y «Comprar de nuevo» en el detalle del rollo.
- Aviso «Hay una orden sin confirmar» con «Reintentar guardado» (misma operación) o «Descartar» (con confirmación).
- Aviso previo cuando el redondeo dejaría un residuo negativo.

## Fuera de alcance

Catálogo persistente (FIL-01), familias de color, procedencia del HEX, acabado, diámetro, SKU, catálogo global, APIs de proveedores, Smart Restock, cambios de RPC, migraciones o datos de producción.

## Datos, seguridad y contratos

- Persistencia y migraciones: sin cambios. `create_roll_with_purchase`, `create_purchase_order_v3`, `update_filament_roll`, `record_roll_weight`, `save_filament_print_profile`, `complete_production_run_v4` y `export_my_data` quedan intactos.
- RLS: sin cambios. La recuperación usa la clave `proper-purchase-order-pending:<user_id>`; si la cuenta cambia durante el guardado, el resultado no se mezcla con la cuenta activa.
- Idempotencia: el mismo `request_id` y payload hace *replay*; cualquier cambio se rechaza en el servidor (22023).
- Historial: no se reescribe. Cada rollo tiene su propia compra y su ítem inmutable.
- Local/demo: la expansión funciona igual; no hay recuperación porque no hay escritura remota.

## Criterios de aceptación SIP-01a

- [x] Seleccionar un filamento conocido sin reintroducir sus características; el precio queda vacío.
- [x] Dos rollos iguales con cantidad 2 generan exactamente dos rollos, compras e ítems independientes.
- [x] Múltiples filamentos con cantidades diferentes en una orden.
- [x] Prorrateo por unidad, por valor y manual por rollo físico; las sumas cuadran al céntimo.
- [x] El fallo de una unidad revierte toda la orden.
- [x] Respuesta perdida, recarga y reintento sin duplicados; un cambio de cuenta no expone ni reutiliza el intento.
- [x] Las compras de una sola unidad conservan exactamente el payload previo.
- [x] Escritorio y móvil (320, 390 y 1280 px) sin desbordes.

## Evidencia de cierre SIP-01a

- Rama `feat/sip-01a-multi-unit` desde `e866bfc`. PR en borrador; ver su descripción para SHA y resultados.
- `node --test tests/*.test.cjs` (incluye `purchase-order-groups.test.cjs`, 8 casos).
- `node tests/local-database.cjs` en PostgreSQL 17 aislado (`--network none`): `purchase_order_new_filaments.sql` cubre ×2, 2+3 por valor, reparto manual dividido, *replay*, IDs regenerados rechazados, fallo de unidad, ID repetido, 101 unidades, residuo negativo con 0,60 entre 100 rollos, 100 unidades aceptadas y aislamiento entre cuentas.
- `tests/order-new-filaments.browser.cjs` (320/390/1280): regresión de una unidad más el escenario multi-unidad (conocido, 3 + 2, reparto manual, respuesta perdida con y sin commit, recarga, cambio de cuenta, reintento exacto, «Comprar de nuevo»). `tests/add-purchase-navigation.browser.cjs` sin cambios y en verde.
- Hardening: `runPendingSafety` a 390 y 1280 px.
  - Rechazo P0001 → corrección → operación nueva.
  - Respuesta perdida tras commit → borrador fijado e intento idéntico byte a byte tras cerrar, «Comprar de nuevo», otro borrador y «Conservar».
  - Cambio de cuenta en vuelo por `BroadcastChannel`, sin recargar: B no ve datos, mensajes ni estado «Guardando», y A recupera su orden sin una solicitud nueva.
  - Una mutación que quitaba la guarda `activeUserId` hizo fallar la prueba («A's order never reaches B»).
- SIP-01b (rama `feat/sip-01b-known-filament-card` desde `43fb96d`): `purchase-order-groups.test.cjs` suma el caso de línea vacía (11 casos). `runMultiUnit` cubre tarjeta, ausencia de campos de identidad, «Editar características», «Cambiar filamento» (conserva cantidad y precio), «Comprar de nuevo» con referencia de última compra, y un rollo sin línea ni compra («Sin línea», «Sin compra registrada»). Sin cambios en SQL ni en el payload.
- Preview de Vercel: las variables de Supabase existen solo para `production`. `/api/supabase-config` del Preview responde sin URL ni clave, así que corre en modo local/demo y no toca ninguna base.

## Siguiente incremento · FIL-01 Filament Catalog (`DRAFT`)

Se evalúa después de usar SIP-01a en compras reales. Propuesta, no aprobada:

- Tabla `filament_profiles` por usuario (marca, material, línea, nombre comercial, HEX + `hex_source` oficial/estimada/personalizada/desconocida, familias, acabado, diámetro, peso nominal, URL opcional) y `filament_rolls.profile_id` opcional, con trigger del mismo propietario. El rollo conserva su snapshot de texto.
- El SKU identifica una presentación (peso, refill o con spool, región), no el material: va en la compra o en una futura «presentación».
- Vinculación progresiva y asistida: candidatos por `filamentPurchaseKey` + HEX, confirmación de ambigüedades y nada de fusionar rollos. Los perfiles derivados nacen con `hex_source = unknown`.
- Requiere migración aditiva, RPC idempotente, inclusión en `export_my_data` y pruebas de RLS. Es la base natural de Smart Restock y de la sección «Color y procedencia» del roadmap.

## Preguntas abiertas (FIL-01)

- ¿Se permiten dos perfiles con el mismo nombre y distinto HEX? ¿Las familias de color son una lista cerrada o libre?
- ¿El perfil se crea solo dentro de una orden (sin perfiles huérfanos) o también por separado?
- ¿El autocompletado derivado de SIP-01a alcanza en el uso real?
