# Auditoría de atomicidad y UX de Spool Vault

## Cotizaciones V1 · 2026-11-08

En rama de desarrollo. Cada versión privada guarda un snapshot en una sola inserción validada, con total calculado en unidades monetarias menores y sin escrituras de stock. La clave de solicitud recupera exactamente la versión original, incluso tras una revisión posterior. RLS por cuenta, proyectos propios y permisos sin UPDATE/DELETE para los clientes. La descarga usa solo campos de cara al cliente; el desglose interno se conserva en el historial y el respaldo privado de la cuenta. El flujo integrado desde Proyectos se verificó en navegador con sesión simulada y base local aislada. Falta publicar la migración y verificar el flujo en el entorno autorizado.

## Saldo conjunto de filamentos e insumos · 2026-10-25

`inventory_value_summary()` lee ambos saldos en una misma instantánea STABLE/invoker, con RLS por propietario. Filamentos reutiliza FIN-01A; insumos convierte cada entrada a su fecha de compra y descuenta el promedio histórico al consumir. Un ciclo agotado reinicia la valoración de la reposición. No escribe ni consulta BCCR al abrir; datos faltantes u orden cronológico ambiguo se muestran como parciales, sin cero ficticio ni tasa actual de reemplazo. Costos y consumos históricos quedan intactos.

`complete_supply_purchase_date` agrega una fecha ausente sin editar el movimiento, con bloqueo por solicitud/entrada, comparación del reintento y permisos append-only. Las solicitudes de tasas solo aceptan pendientes propios; snapshots permanecen inmutables. Guardado de fecha con clave persistida en la pestaña, confirmación de dueño/solicitud/entrada/fecha, espera máxima, doble envío y cierre bloqueados durante operación. Pruebas y límites en `docs/INVENTORY_VALUE_SUMMARY.md`; evidencia de publicación en su PR. No se modificaron datos reales de inventario durante los ensayos.

## Perfiles de impresión · 2026-10-24

`save_filament_print_profile` agrega una revisión por operación, con clave única de usuario/solicitud y bloqueo transaccional por perfil. Reintentos idénticos devuelven la revisión original incluso después de una edición posterior; contenido cambiado se rechaza. La versión esperada evita perder ediciones concurrentes. La tabla es append-only; trigger y RLS validan dueño del rollo e impresora, y la vista actual es invoker. El historial y exportación conservan cada revisión; no cambian inventario físico, compras ni costos productivos.

El modal conserva el intento en la pestaña antes del envío, bloquea doble envío/cierre durante la operación y congela valores tras errores inciertos. Solo confirma una respuesta que coincide con usuario, solicitud, perfil, versión y valores; las esperas de sesión/red vencen en 30 segundos. Demo/local no simula persistencia. Pruebas SQL aisladas: éxito, rechazo, replay original, payload cambiado, permisos, RLS, revisión obsoleta, impresoras inactivas, exportación y rollback. Pruebas de navegador con proveedor simulado a 320/390/1280 px: respuesta perdida y recarga sin duplicados, edición/historial y estados ocupados. Publicación y migración remota se registran en el PR; no se han creado datos de prueba en producción.

## Insumos + proyectos · 2026-09-29

Implementado en la migración aditiva `20260928030951_supply_stock_projects.sql` (publicación por confirmar en PR). Existencias derivadas de movimientos inmutables; entradas/ajustes reintentables con comparación de payload, saldo no negativo y RLS por usuario. Los costos de salida usan promedio ponderado por insumo/moneda. La producción bloquea los insumos en orden estable y sus triggers descuentan dentro de la misma transacción que filamentos/costos, incluso para versiones anteriores del RPC. Crear receta no consume. Componentes antiguos/manuales no cambian; históricos no se recalculan. Exportación incluye catálogo y movimientos.

Pruebas PostgreSQL 17 aislado: éxito, promedio, reintento, payload cambiado, entradas inválidas, aislamiento, inmutabilidad, faltante agregado y rollback de filamento, histórico tras reposición y concurrencia (dos retiros compiten; uno se rechaza sin saldo negativo). Diez pruebas unitarias/regresión de recetas y marca aprobadas; compilación aprobada. Interfaz sin sesión: acceso Insumos y aviso de autenticación; validación visual fina por el fundador. No se han creado insumos de prueba en producción ni enviado correos. Pendiente cerrar evidencia de migración/publicación en el PR.

Última actualización: 11 de septiembre de 2026. La matriz recoge revisiones incrementales, no una nueva auditoría integral de todos los flujos.

## Qué significa “atómica” en Spool Vault

Una acción es atómica cuando todos sus cambios se confirman juntos o ninguno se guarda. También debe ser idempotente: si el navegador reintenta la misma solicitud, no puede duplicar el resultado.

Actualización de navegación: + Agregar centraliza accesos, pero cada alta/asignación conserva su operación transaccional existente. Las vistas de spools se bloquean durante escrituras y conservan los formularios al cambiar de sección. El detalle de compra es de solo lectura: muestra las partidas congeladas de la orden, no reconstruye costos desde el rollo actual. El importe del spool ya forma parte del producto; no se vuelve a sumar. No se agregan impuestos ni números de factura ficticios.

Ejemplo: al agregar un rollo con proveedor y precio, el resultado correcto es que se guarden las tres piezas o que no se guarde ninguna. No debe existir un estado permanente de “rollo guardado, historial pendiente”.

## Resultado de la revisión actual

| Flujo | Estado actual | Riesgo | Acción recomendada |
| --- | --- | --- | --- |
| Asignar spool a rollo | Atómico | Bajo | Mantener la función transaccional y sus bloqueos de filas. |
| Liberar spool | Atómico | Bajo | Mantener la función transaccional. |
| Inactivar/reactivar spool | Atómico | Bajo | Mantener la función transaccional y validaciones. |
| Consistencia entre rollo y spool | Invariante diferida en base de datos | Bajo | La transacción solo se confirma si un spool `in_use` pertenece exactamente a un rollo y todo rollo asignado apunta a un spool `in_use`. |
| Registrar consumo y descontar gramos | Atómico e idempotente | Bajo | Mantener la función transaccional y probar reintentos en cada cambio del flujo. |
| Comprobación de material y reparto entre rollos (PROD-SAFE-01) | Planificación sin escritura; cierre atómico e idempotente | Bajo | «Comprobar material» solo calcula (gramos, % del saldo, saldo restante, sugerencia del mismo filamento) y no escribe. El cierre envía una entrada por rollo y requisito a `complete_production_run_v4` sin cambios: el contrato ya admitía varias entradas por requisito, valida el saldo agregado por rollo, congela el costo de cada rollo y revierte todo si una entrada falla (`supabase/tests/production_multi_roll.sql`). Sin migración. La respuesta que llega tras un cambio de cuenta no se mezcla con la cuenta activa. Pendiente previo, sin cambios: el intento de cierre vive en memoria y no se recupera tras recargar. |
| Agregar spool vacío | Atómico e idempotente | Bajo | Mantener `create_spool` como único punto de escritura y conservar la clave durante reintentos. |
| Registrar consumo contextual (#103 · CONS-CTX-01) | Atómico e idempotente; cliente endurecido | Bajo | Un solo modal. Uso individual por `record_consumption` con descripción explícita; payload exacto guardado por cuenta (`proper-consumption-pending:<uid>`), reintento solo del original, rechazo definitivo libera la edición, se resuelve al cargar el log con su `request_id`, guarda de cuenta tras el await. Proyecto impreso por ID vía `complete_production_run_v4` (una sola resta). Uso individual y consumo de un proyecto sin impresión por `record_consumption_v2` (aditivo, `20261227170000`): `project_id` con FK del mismo dueño, compara el payload al repetir, comparte la clave de idempotencia con v1 y nunca entra en una corrida. **Aplicar la migración antes de desplegar el cliente.** Detalle en `docs/specs/CONS-CTX-01-consumption-context.md`. |
| Editar spool | Atómico e idempotente | Bajo | Mantener `update_spool`, bloqueo de fila y estado pendiente. |
| Agregar rollo, proveedor e historial de compra | Atómico e idempotente | Bajo | Mantener la función `create_roll_with_purchase` como único punto de escritura del formulario. |
| Editar ficha del filamento | Atómico e idempotente | Bajo | Mantener `update_filament_roll`; no reescribir compras, consumos ni pesajes desde este modal. |
| Corregir proveedor, fecha o costo de una compra | Atómico, trazable e idempotente | Bajo | Mantener `correct_purchase`, la revisión append-only y la sincronización del costo vigente del rollo. |
| Crear orden, partidas y prorratear cargos | Atómico, inmutable e idempotente | Bajo | Mantener `create_purchase_order`; la orden solo se confirma si sus partidas y cargos asignados cuadran completamente. |
| Crear orden y registrar pago multimoneda | Atómico, inmutable e idempotente | Bajo | Mantener `create_purchase_order_v2`; monto original, pago real y relación cambiaria se confirman juntos o ninguno se guarda. |
| Crear orden con filamentos nuevos y compras existentes | Atómico e idempotente; publicado en PR #26 | Bajo | `create_purchase_order_v3` compone las funciones existentes en una transacción, con registro del payload por usuario/operación. Rechaza reintentos cambiados y devuelve saldos actuales, no pesos iniciales antiguos. SQL aislado y navegador con pérdida de respuesta aprobados; RLS y permisos verificados tras aplicar la migración. |
| Crear orden con cantidades por línea (SIP-01a) | Atómico e idempotente; sin cambio de contrato | Bajo | El cliente expande cada línea en N rollos con `line_id` estables y reutiliza `create_purchase_order_v3`; el límite de 100 cuenta rollos físicos. El intento exacto se guarda por usuario en `sessionStorage` antes de enviar, es inmutable mientras sea incierto (solo se reenvía el original) y se resuelve por `request_id` tras recargar; solo un rechazo de validación del servidor permite corregirlo como operación nueva. No se mezcla entre cuentas, ni siquiera con la solicitud en vuelo. Avisa antes de un residuo de redondeo negativo. Ver `docs/specs/SIP-01-smart-inventory-purchasing.md`. |
| Guardar perfil financiero y tarifas productivas | Atómico e idempotente | Bajo | Mantener `save_user_profile_v2`, RLS por propietario y CRC como valor inicial sin recalcular historia. |
| Agregar, editar o inactivar impresora | Atómico e idempotente; publicado | Bajo | `save_printer_v2` conserva registro persistente de reintentos y moneda por tarifa. |
| Guardar pesaje e historial | Atómico e idempotente | Bajo | Mantener `record_roll_weight`; cada evento congela tara, tipo, fuente y confianza. |
| Actualizar saldo (#101 · INV-REC-01a) | Atómico, idempotente y con saldo esperado en servidor | Medio | Gramos netos o balanza usan el mismo `record_roll_weight` y nunca registran consumo. El payload exacto se guarda por cuenta antes de enviar (`proper-roll-balance-pending:<uid>`): con resultado incierto solo se reintenta el original; un rechazo de validación libera la edición; se resuelve al cargar un `weighing_event` con ese `request_id`. Usa `record_roll_weight_v2` (aditivo, `20261227160000`): compara el saldo que vio el usuario con el registrado bajo el bloqueo del rollo, después de cualquier consumo o cierre de producción concurrente; si difiere, rechaza sin evento ni cambio y el cliente muestra el saldo actual (una nueva medición es otra operación). Un reintento idéntico ya confirmado devuelve su resultado aunque el saldo cambiara después; uno con otros datos se rechaza. v1 sigue igual para clientes anteriores y comparte la clave de idempotencia. Rollos archivados rechazados también en servidor. Probado con carreras reales entre dos transacciones (`tests/local-database-races.cjs`). Riesgo residual: la política RLS de `filament_rolls` sigue permitiendo al dueño actualizar el saldo directamente por fuera de las funciones. **Aplicar la migración antes de desplegar el cliente.** |
| Crear proyecto, receta e insumos | Atómico e idempotente | Bajo | Mantener `create_print_project`; el archivo privado se carga antes con una ruta estable y puede reintentarse sin duplicar el proyecto. |
| Guardar variante (UI-03/UI-04) | Publicado en PR #28; Vercel confirmado 2026-09-21 | Bajo | Precarga un borrador independiente; confirma mediante `create_print_project`, sin escrituras sobre el proyecto fuente, inventario o históricos. No copia archivos implícitamente. Guardado bloqueado contra doble envío inmediato. Sin migración nueva; no se ejecutó una nueva escritura autenticada en producción. UI-01A solo cambia presentación; conserva estos contratos y todos los formularios. |
| Cerrar corrida, congelar costos y descontar varios rollos | Corrección aplicada y probada | Bajo | Se eliminó la segunda resta en `complete_production_run`; el trigger conserva el descuento único. Reintentos y rollback probados en PostgreSQL 17 local. No se recalculan saldos históricos. |
| Derivar estado del rollo | Regla central en base de datos | Bajo | `Nuevo`, `Abierto`, `Bajo` y `Agotado` se recalculan desde pesos y umbral; `Archivado` continúa siendo explícito. |
| Cargar dashboard desde varias tablas | Lecturas separadas | Bajo hoy | Mantener estas lecturas solo para la interfaz operativa. |
| Reporte de saldo financiero | Vistas consistentes con RLS | Bajo | `filament_balance_report` conserva originales; `filament_inventory_valuation` usa snapshots BCCR inmutables para CRC/USD sin sumar monedas directamente. |

La revisión de producción no encontró compras huérfanas, rollos con precio sin historial esperado ni spools en uso sin su rollo correspondiente. La primera corrección atómica fue aplicada sin modificar los registros reales existentes y verificada con operaciones temporales dentro de una transacción revertida.

Las órdenes de compra se agregaron de forma aditiva sobre `purchase_history`: los registros históricos siguen intactos y ahora pueden agruparse bajo un encabezado inmutable. La función segura bloquea la selección durante la operación, valida usuario, proveedor y moneda, distribuye envío y otros cargos, y rechaza la transacción completa si el total asignado no coincide con el encabezado. Un UUID estable permite recuperar el mismo resultado ante reintentos.

Bloque local del 11 de septiembre: una línea nueva equivale a un rollo físico con peso inicial completo. No se escribe inventario al agregar/quitar líneas del borrador. Precio de producto y costo del spool se conservan en su compra; envío y otros cargos se congelan en las partidas de la orden según el modelo existente, sin reescribir costos históricos. No se crea ni asigna automáticamente un spool físico. Validación SQL: falla en segundo filamento/pago/reparto revierte todo, compras ya agrupadas y de otra cuenta se rechazan, reintento no duplica y conserva consumo posterior. El formulario bloquea todos los campos durante el guardado y conserva el identificador de operación hasta confirmar; errores y éxito quedan dentro del modal. Producción aún no modificada.

El pago real vive en una tabla inmutable separada del monto original. Cada registro congela moneda pagada, tipo de cambio, fecha, clase y fuente; cambiar la moneda base del perfil solo altera la presentación futura y nunca reescribe una compra. La conversión calculada se muestra como referencia, mientras el monto realmente pagado conserva prioridad.

FIN-01A separa el tipo de cambio de pago de la valoración estándar del inventario. El servidor consulta BCCR solo cuando falta el snapshot exacto de fecha/moneda y guarda indicadores 318/333, valores crudos, fechas efectivas y tasas derivadas en `historical_fx_snapshots`. La tabla es append-only, su RPC solo es ejecutable por `service_role` y los usuarios leen únicamente sus snapshots mediante RLS. `filament_inventory_valuation` usa costo landed para partidas de orden, costo histórico del rollo para legado, excluye archivados e insumos y nunca consulta una tasa actual como reemplazo.

Si una corrección append-only cambia fecha, moneda o costo consumible respecto de una partida de orden ya congelada, la valoración reporta `corrected_order_mismatch`: no combina el costo corregido con cargos históricos ni reutiliza la fecha o moneda obsoletas de la orden.

FIN-01A publicado el 22 de octubre mediante PR #33, commit `25e70c1`, Vercel Production `6RuxXMWYSoLq2qhKRvCjqXL2CzEg`. La migración `20260930120000_fin01a_historical_fx.sql` quedó registrada en producción como `20261022164723` (`fin01a_historical_fx`); no reaplicarla por la diferencia de timestamp. Se verificaron RLS, vista/RPC invoker y permisos append-only, incluidos los de `service_role`, después de aplicar. Pasaron regresiones SQL aisladas, build y smoke público; el endpoint rechaza consultas sin sesión. No se cambiaron compras ni inventario. Sigue pendiente la primera consulta BCCR autenticada en producción; configurar el token no prueba su funcionamiento.

FIN-01B · primer tramo publicado en PR #48, commit `43723e7`, Vercel Production `5dEoKhyABSX4v8LU7omsmBChNDcJ`: Saldo de filamentos lee la vista de valoración mediante el cliente autenticado, sin crear snapshots ni modificar datos al abrir/exportar. Presenta originales y valores históricos CRC/USD separados, exporta procedencia y motivos de incompletitud, excluye archivados de los subtotales históricos y nunca reemplaza una tasa faltante por cero. Los filtros se aplican también a subtotales y CSV. Saldo y valoración son lecturas separadas, no una instantánea transaccional conjunta: si cambió usuario, estado o peso, se omite la valoración de esa fila. Las correcciones de costo concurrentes sin cambio físico siguen requiriendo reabrir el reporte; no se promete una instantánea conjunta. El modo local/demo no consulta ni fabrica tasas. `ROADMAP.md` se conserva sin editar por solapamiento con PR #45.

Segundo tramo · 23 de octubre, en rama: consulta explícita de una fecha/moneda pendiente desde el reporte, deduplicada según los filtros, mediante el endpoint autenticado existente. Se informa que el snapshot beneficia a todos los rollos de esa fecha/moneda del usuario. No se modifica schema, backend, compras ni costos originales; no hay consultas automáticas o masivas. Se bloquea doble envío/cierre durante la operación, con límite de espera y cancelación al desmontar/cambiar de contexto. La unicidad existente permite reintentar resultados inciertos sin duplicar snapshots. Solo se muestra éxito tras confirmación válida y recarga; si la tasa se confirma pero falla la lectura, se ofrece reintentar únicamente la lectura sin afirmar que la pantalla está actualizada. Se reutiliza ModalFrame para bloqueo, foco y teclado. Pendientes: publicación de este tramo, consulta real autenticada BCCR en producción e integración del dashboard.

Verificación del primer tramo: 12 pruebas unitarias (BCCR + presentación/lectura), TypeScript, build y `git diff --check` correctos. Prueba de navegador con respuestas simuladas y tráfico externo bloqueado en 320/390/1280 px: subtotales parciales, filtros, CSV, error/reintento, ausencia de escrituras y de desbordamiento del modal; modo local sin consultas FX. No sustituye una prueba autenticada real contra producción. Se corrigió únicamente el padding del reporte, cuyo encabezado sobresalía a 320 px.

Verificación del segundo tramo: 16 pruebas unitarias, TypeScript, build y diff check correctos. Browser aislado en 320/390/1280 px: ninguna consulta FX antes del clic, filtros, POST por fecha/moneda, bloqueo en curso, fallo/reintento, respuesta confirmada con recarga fallida y recuperación solo de lectura, foco/teclado y subtotales actualizados. Local/demo sin botón ni consultas FX. Se ampliaron las suites existentes; no se consultó BCCR ni se escribieron snapshots reales durante la prueba. Tres builds: inicial y dos repeticiones por ajustes de foco y legibilidad móvil detectados en la verificación.

Desde el 29 de agosto, la base también valida la relación rollo-spool al confirmar cada transacción. Las funciones pueden cambiar ambas tablas juntas, pero una escritura parcial se rechaza. Un índice único impide reutilizar el mismo spool físico en otra ficha, incluso si una de las fichas está archivada; además, el cliente autenticado ya no puede borrar directamente rollos o spools.

La misma revisión centralizó el estado operativo del rollo. Se corrigieron diez etiquetas antiguas de `new` a `open` sin cambiar sus gramos, compras, consumos ni pesajes. Desde entonces, cualquier modificación de peso, peso inicial o umbral pasa por un trigger y los límites físicos también están protegidos por una restricción de tabla.

El 1 de septiembre se agregó el módulo mínimo de proyectos y producción. La receta y sus insumos se crean en una sola operación reintentable; los STL/3MF viven en un bucket privado y se abren con enlaces temporales. Al cerrar una corrida, la base bloquea todos los rollos implicados en orden estable, valida el saldo agregado, congela el costo por gramo del lote utilizado, crea los consumos y descuenta el inventario dentro de la misma transacción. Los registros de producción solo permiten lectura e inserción desde el cliente para evitar reescribir resultados históricos.

El 2 de septiembre se extendió ese cierre transaccional con costos operativos. El perfil conserva las tarifas actuales de electricidad, potencia promedio, máquina y mano de obra; cada corrida guarda una copia inmutable de esas tarifas, su tiempo laboral y el costo declarado de fallos. El cálculo histórico no depende de preferencias futuras y el cliente autenticado solo puede leer o insertar la copia mediante la operación transaccional.

El catálogo de impresoras está publicado mediante PR #23 (`a431c42`). La migración `printer_cost_safety` se aplicó el 9 de septiembre: moneda explícita por tarifa, recuperación de costos congelados antes de consultar preferencias actuales y rechazo de impresoras inactivas. En PostgreSQL 17 local pasaron reintentos, costos congelados tras editar tarifas, moneda distinta, impresora inactiva, RLS, rollback y consumo único. No se repitió la prueba bloqueada en producción; no quedaron usuarios de prueba en el laboratorio.

El primer ingreso publicado guarda respuestas, impresoras y activación en una sola función con bloqueo de membresía. Cuentas ya activadas no repiten el formulario. Pasaron permisos, rollback cuando falla la segunda impresora, reintento sin duplicados, notas administrativas privadas y preservación de respuestas iniciales. Migraciones aplicadas y humo de producción aprobado; pendiente el alta real por correo. La revisión posterior confirmó RLS y permisos restringidos. Asesores: advertencia previa de [protección de contraseñas filtradas desactivada](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection), sin nuevos avisos de seguridad; [índices sin uso](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index) informativos. No se cambiaron ajustes de autenticación.

## Riesgos transversales

### Doble clic, reintento y pérdida de conexión

Una transacción evita datos parciales, pero no evita por sí sola que la misma acción se ejecute dos veces. Las altas, compras, consumos y pesajes deben enviar una clave estable de idempotencia. La interfaz debe desactivar el botón mientras espera.

Si la conexión se corta, la aplicación debe consultar el resultado por esa clave antes de volver a crear el registro.

### Historial inmutable

Los registros históricos deben conservar los valores usados en el momento de la acción:

- tara aplicada al pesaje;
- tipo y confianza de la tara;
- precio y moneda originales;
- costo realmente pagado;
- tipo de cambio histórico;
- express asignado y método de prorrateo;
- fuente y confianza del dato.

Editar un tipo de spool, un HEX o un tipo de cambio no debe recalcular silenciosamente el pasado.

### Invariantes de base de datos

La base debe impedir que un cliente o una actualización futura pueda:

- asignar el mismo spool activo a dos rollos;
- marcar un spool como vacío mientras sigue asignado;
- asociar un `spool_id` a un rollo sin actualizar el estado del spool;
- guardar gramos negativos;
- guardar una moneda sin el monto correspondiente;
- sumar monedas distintas como si fueran equivalentes;
- modificar o eliminar historia financiera sin dejar trazabilidad.

## Contrato de UX para operaciones críticas

Cada acción crítica tendrá cuatro estados visibles:

1. **Lista:** el formulario puede enviarse.
2. **Guardando:** botón bloqueado y progreso visible.
3. **Confirmada:** todos los cambios se guardaron y la UI muestra el resultado final.
4. **No confirmada:** no se afirma éxito; la app comprueba la clave de operación antes de permitir reintentar.

Mensajes recomendados:

- Éxito: “Rollo y compra guardados correctamente”.
- Reversión: “No se guardó ningún cambio. Podés intentarlo de nuevo”.
- Resultado incierto: “Estamos comprobando si se guardó. No cerrés esta ventana todavía”.
- Reintento ya aplicado: “Esta operación ya estaba guardada; recuperamos su resultado”.

## Plan incremental

### Fase 0 — Cerrar los riesgos actuales

1. [Completado] Crear una operación atómica e idempotente para proveedor + rollo + historial de compra.
2. [Completado] Incorporar idempotencia en consumos y altas.
3. [Completado] Agregar estados pendientes y protección contra doble envío en esos flujos.
4. [Completado] Cerrar permisos innecesarios de funciones internas y agregar índices de relaciones.
5. [Completado] Probar RLS, reversión completa, reintentos y compilación.
6. [Completado] Extender el mismo contrato al catálogo de spools y al historial de pesajes.
7. [Completado] Proteger en base de datos la consistencia entre `filament_rolls.spool_id` y `spools.status`.
8. [Completado] Derivar el estado operativo del rollo desde sus pesos y umbral en un único punto de la base.

### Fase 1 — Tara y pesajes históricos

1. [Completado] Crear catálogo reutilizable de tipos de spool.
2. [Completado] Mantener `tare_weight_g` actual durante la transición.
3. [Completado] Crear historial de pesajes con tara y confianza congeladas por evento.
4. [Completado] Guardar pesaje + saldo resultante en una sola transacción idempotente.

### Fase 2 — Compras y multimoneda

1. [Completado] Crear encabezados de compra y partidas sin eliminar `purchase_history`.
2. [Completado] Agregar express, otros cargos, prorrateo y confianza del costo.
3. [Completado] Conservar moneda original, moneda pagada y conversión histórica.
4. [Parcial] Los datos existentes quedan disponibles para agrupar con confianza explícita y el supuesto histórico opcional; no se inventaron facturas ni cargos.
5. [Completado] Permitir correcciones append-only del registro actual mientras se diseña el modelo de órdenes y partidas.

### Fase 3 — Color, perfil y reportes

1. Agregar procedencia del HEX.
2. [Completado] Configurar CRC como moneda base inicial del perfil.
3. Derivar estados por gramos y porcentaje.
4. [Parcial] FIN-01A ya expone valoración histórica de filamento en CRC/USD con snapshots BCCR; falta integrar esta fuente en reporte y dashboard.

## Licencias y bienvenida de probadores

- `reserve_tester_details` guarda licencia y registro de bienvenida en una transacción. El correo normalizado es único; un reintento recupera el registro original.
- La licencia se activa únicamente con el correo actual confirmado de `auth.users`; `user_metadata` y el campo editable `user_profiles.membership_status` no autorizan beneficios ni administración.
- El envío externo ocurre después del commit. Nunca se informa una reserva como correo entregado.
- El servidor verifica sesión y administrador antes de usar la clave privada. Destinatario, contenido y remitente quedan congelados antes del primer intento.
- Resend recibe una clave de idempotencia estable por bienvenida. Los intentos inciertos de más de 23 horas requieren revisión para no duplicar tras la ventana de 24 horas del proveedor.
- Cancelar una invitación pendiente bloquea su envío; una vez iniciado el envío o activada la licencia no se permite esa cancelación rápida.
- Los clientes no pueden preparar envíos ni falsificar su aceptación. La aceptación del proveedor no equivale a recepción en la bandeja del destinatario.
- Verificado con `supabase/tests/founder_testers.sql`, `supabase/tests/tester_welcome.sql`, pruebas del endpoint y pruebas de navegador con servicios simulados. Primera bienvenida real recibida por el fundador en Gmail/spam el 7 de septiembre; entregabilidad y prueba del enlace pendientes.
- La navegación lateral de Tu espacio conserva los borradores al volver al menú y bloquea regreso/cierre durante escrituras. No cambia los contratos de persistencia, permisos ni envío.
- Corrección UI en `fix/invitation-confirmation`: el resultado de guardar/enviar vive junto a la ficha del invitado y recibe foco; solo se limpian los campos después de confirmar la reserva y, si se solicitó, la aceptación del envío. Ante error se enfoca el aviso y se conserva el borrador. Sin reenvío automático ni cambios de esquema. Regresión simulada en 320/390/1280 px: respuesta perdida al reservar y al enviar, recuperación de la misma invitación, un solo envío aceptado y confirmación visible. No se envían correos reales durante las pruebas.

## Criterio de terminación por fase

Una fase solo se marca completa cuando incluye migración aditiva, políticas RLS, pruebas de éxito y reversión, compilación del proyecto, validación local y prueba de humo en producción.
