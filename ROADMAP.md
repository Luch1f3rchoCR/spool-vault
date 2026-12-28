# Checklist de Spool Vault

Este archivo refleja lo que existe en el producto, no solamente ideas futuras.

El contexto transversal y las decisiones recientes se consultan en [PROJECT_CONTEXT.md](./PROJECT_CONTEXT.md). Las hipótesis de marca, clientes y negocio están separadas de las funciones implementadas.

## Avance por frente · 2026-11-08

Los porcentajes cuentan hitos del alcance indicado, con el mismo peso por hito. Un borrador no cuenta como publicado. Beta, cotizaciones e idiomas se miden por separado.

### Beta operativa en español · 3/5 (60%)

- [x] Inventario, spools, compras e insumos publicados.
- [x] Proyectos, variantes, producción y costos publicados.
- [x] Invitaciones privadas, primer ingreso, perfil y feedback disponibles.
- [ ] Repetir el recorrido de invitación, correo, acceso, cuestionario, perfil y reingreso en el dominio definitivo. Producción confirma un onboarding completo histórico del 6 de octubre de 2026.
- [ ] Cerrar el criterio de piloto completado y alinear el momento de otorgar Founder Personal. Luego, ampliar a la cohorte de 8 activos y 2 suplentes.

### Cotizaciones V1 para WhatsApp · 5/6 (83%) en desarrollo

- [x] Aprobar el flujo secundario desde Proyectos, el PDF para el cliente y el envío manual por WhatsApp.
- [x] Preparar y probar versiones privadas, totales, permisos y recuperación de guardado.
- [x] Preparar y probar el formulario, partidas de varios proyectos, desglose interno e historial.
- [x] Preparar y comprobar la descarga del PDF de la versión guardada, con observaciones para el cliente, logo opcional del taller y exclusión del desglose interno.
- [x] Conectar **Agregar a cotización** desde Proyectos y verificar el recorrido con sesión simulada y proyectos en una base local aislada. Incluye acceso al historial desde Proyectos.
- [ ] Aplicar la migración en el entorno autorizado, publicar y probar el PDF compartido desde un teléfono.

El PDF incluye campos opcionales de contacto comercial del taller, entrega y forma de pago. El anticipo se habilita por cotización y queda guardado por versión. Las condiciones permiten aclarar alcance, garantía o impuestos aplicables como texto. Los costos internos se ingresan manualmente en este bloque. Descuentos, impuestos, envío como cargo separado, aceptación y conversión a pedido se siguen por fuera del primer corte.

### Español e inglés · 4/7 (57%) para habilitar el selector

- [x] Catálogo ES/EN y formatos comunes.
- [x] Inicio, navegación, cuenta, impresoras y primer ingreso preparados en ambos idiomas.
- [x] Compras e insumos preparados en ambos idiomas.
- [x] Editor de filamentos, perfiles y valoraciones preparados en ambos idiomas.
- [ ] Revisar y publicar Proyectos, registro de impresión y Spools (#82 y #83).
- [x] PROD-SAFE-01 (#96): comprobar material antes de imprimir, sugerir reparto entre rollos del mismo filamento, alternativas explícitas y gramos reales por rollo al cerrar; sin migración.
- [ ] Completar la pantalla principal de Inventario y los mensajes restantes.
- [ ] Conectar y guardar la preferencia global, y probar el cambio completo de idioma.

El alcance y las condiciones para ampliar el piloto se mantienen en [Clientes y Piloto](docs/ROADMAP.md#clientes-y-piloto). El detalle de traducciones se mantiene en el [checklist de idiomas](docs/LANGUAGE_SUPPORT.md).

## MVP operativo

- [x] Inventario real conectado a Supabase con autenticación y RLS.
- [x] Alta de filamentos con marca, material, línea, color, compra y costos.
- [x] Edición segura de la ficha del filamento sin reescribir compras, consumos ni pesajes históricos.
- [x] Historial de compras y precios por rollo.
- [x] Corrección trazable de compras desde modal, conservando el registro original.
- [x] Registro de consumo con costo calculado y descuento de inventario.
- [x] QR y respaldo NFC cuando el navegador lo permite.
- [x] Separación entre filamento y spool físico reutilizable.
- [x] Registro, edición, asignación y liberación de spools.
- [x] Inactivación y reactivación de spools sin eliminar su historial.
- [x] Operaciones atómicas para asignar, liberar, inactivar y reactivar spools.
- [x] Estados claros para inventario real, local, demo y error de conexión.
- [x] Datos demo visualmente marcados para que no parezcan inventario real.
- [x] Unificar + Agregar: nuevo filamento, crear spool y asignar spool; administración de spools desde el mismo acceso.
- [x] Separar creación, asignación e inventario de spools en vistas que conservan borradores mientras el modal está abierto.

## Integridad, atomicidad y UX segura

- [x] Auditar las escrituras actuales y separar operaciones atómicas de flujos de varios pasos.
- [x] Confirmar que el inventario real no contiene compras huérfanas, rollos sin historial esperado ni spools con estados cruzados.
- [x] Mantener consumo + descuento del rollo dentro de una sola transacción mediante trigger.
- [x] Crear rollo, resolver/crear proveedor y registrar compra en una sola función transaccional.
- [x] Agregar idempotencia a la creación de rollos/compras y al registro de consumos.
- [x] Extender idempotencia a altas/ediciones de spools y al historial de pesajes.
- [x] Bloquear temporalmente los botones de alta, consumo y peso, mostrando el estado en curso.
- [x] Eliminar los éxitos parciales del alta de rollos y recuperar operaciones cuyo resultado era incierto.
- [x] Guardar pesaje + actualización del saldo del rollo en una sola transacción.
- [ ] INV-REPL-01 (#102, PR en borrador apilado sobre #101): «Por comprar» agrupado por perfil exacto (knownFilamentKey), total de rollos activos equivalentes, umbral máximo sin sumar, tarjetas «Necesitás reponer» / «Con respaldo», historial del perfil y proyectos vinculados por ID (solo lectura); «Dónde comprar» queda como punto de entrada inactivo hasta #97. Sin cambios de esquema.
- [ ] INV-REC-01a (#101, PR en borrador): «Actualizar saldo» desde la tarjeta (gramos o balanza) y ficha del filamento en modal, con saldo esperado comparado en servidor (`record_roll_weight_v2`, migración aditiva sin aplicar); 01b (conciliación múltiple) pendiente de propuesta de concurrencia.
- [ ] CONS-CTX-01 (#103, PR en borrador apilado sobre #101): modal único «Registrar consumo»: uso individual con descripción explícita o proyecto elegido por ID que continúa en su producción (una sola resta). Consumo de un proyecto sin impresión vinculado por ID con `record_consumption_v2` (migración aditiva preparada, sin aplicar).
- [x] Corregir una compra + actualizar el costo vigente del rollo en una sola transacción idempotente.
- [x] Impedir desde la base de datos que `filament_rolls.spool_id` y el estado del spool puedan quedar desincronizados.
- [x] Centralizar en la base de datos el estado derivado del rollo según gramos y umbral bajo.
- [x] Servir reportes financieros desde una vista consistente y protegida por RLS, evitando lecturas parciales entre varias tablas.
- [x] Revocar ejecución pública innecesaria de funciones internas y resolver esos avisos del asesor de seguridad.
- [x] Agregar índices faltantes para las relaciones de consumos, compras y proveedores.

## Experiencia móvil y PWA

- [x] Navegación inferior móvil.
- [x] Accesos rápidos a inventario, pesaje y cuenta.
- [x] Bandeja rápida de pesaje desde navegación móvil, con selección de rollo, tara y resultado previo.
- [x] Manifest, service worker e instalación como PWA.
- [x] Icono y favicon propios de Spool Vault.
- [x] Login compacto en la franja superior.
- [x] Base de perfil y membresía futura.
- [x] Escáner QR móvil desde la barra inferior para seleccionar rollo.
- [x] Decoder QR por canvas para iPhone cuando `BarcodeDetector` no existe.
- [x] Fallback manual si cámara o permisos fallan.
- [x] Acciones post-escaneo: ver ficha, pesar, registrar consumo y copiar link.
- [x] Crear rollo desde QR no registrado y vincular la etiqueta escaneada.
- [x] Reconocer etiquetas por payload guardado, no solamente por ID interno.
- [x] Copiar el contenido exacto de la etiqueta desde la ficha del rollo.
- [ ] Validar flujo QR -> ficha -> Pesar en iPhone y Android reales.
- [ ] Prueba final de instalación en iPhone y Android reales.
- [ ] Splash e iconos PNG optimizados para cada plataforma.

## Probadores fundadores

- [x] Licencia personal `founder_personal_v1`, gratuita, sin vencimiento y separada del perfil editable.
- [x] Administración privada por cuenta autorizada; sin acceso al inventario de otros usuarios.
- [x] Formulario de probadores con nombre, correo, país, impresoras, dispositivo, experiencia y enfoque de prueba.
- [x] Reserva atómica de licencia y registro de bienvenida; activación por correo verificado en Tu espacio.
- [x] Compartir ideas y errores, consultar estado y responder desde administración.
- [x] Mis datos: respaldo JSON consistente de la cuenta, sin truncar en 1.000 registros; no incluye archivos binarios ni restauración automática.
- [x] Vista previa de bienvenida y apertura en el correo del administrador como alternativa manual.
- [x] Envío automático preparado para Resend con remitente previsto `Spool Vault <hello@stonecollective.dev>`.
- [x] Pruebas de permisos, reintentos, errores de envío, exportación y pantalla móvil/escritorio.
- [x] Cuenta de Resend creada por el propietario (confirmado el 7 de septiembre de 2026).
- [x] `stonecollective.dev` figura Verified en Resend y API key creada (confirmado por el propietario).
- [x] Variables de correo cargadas por el propietario en Vercel Production y redeploy Ready confirmado por captura; valores privados no inspeccionados. Seguimiento de entrega en `RESEND_SETUP.md`.
- [x] Tu espacio como panel lateral, con vistas independientes para ideas, datos, probadores, facturación y tarifas; regreso al menú sin perder borradores durante la sesión del panel.
- [x] Implementar confirmación visible de invitaciones: limpiar el formulario solo tras éxito confirmado y enfocar la ficha guardada; conservar borrador ante respuesta incierta. Regresión simulada aprobada en 320/390/1280 px; publicación rastreable mediante el PR de `fix/invitation-confirmation`.
- [x] Confirmar recepción real de una bienvenida: el fundador la recibió en Gmail/spam el 7 de septiembre.
- [ ] Probar enlace/activación de esa bienvenida e investigar llegada a spam antes de ampliar invitaciones.
- [ ] Configurar correo de autenticación de Supabase para resolver los límites del remitente predeterminado.
- [x] Confirmar alcance comercial del beneficio founder-v1 para el piloto personal: Proper Founder Personal, gratuita y lifetime para el alcance personal incluido; no enterprise ni futuros servicios/planes adicionales. Ver `docs/decisions/DEC-2026-09-26-founder-personal-beta.md`.
- [ ] Alinear el momento de otorgamiento de Founder Personal con la política del piloto: hoy PR #23 activa `founder_personal_v1` en el primer ingreso; la decisión vigente exige otorgarlo después de completar razonablemente los 14 días.
- [ ] Preparar y ejecutar la primera cohorte estructurada de 8 testers activos + 2 suplentes solo después de cerrar el recorrido real end-to-end y definir el gating/revisión de cumplimiento.

## Peso y tara

- [x] Tara configurable por spool.
- [x] Pesaje rápido: peso total menos tara.
- [x] Acceso móvil de un toque para pesar sin buscar el formulario dentro del detalle.
- [x] Vista previa del filamento calculado antes de guardar.
- [x] Referencia Bambu Lab de 254 g editable (213 g de spool + 41 g de cartón/NFC).
- [x] Ajuste manual disponible para casos especiales.
- [x] Guardar por separado peso del spool y peso del cartón/NFC.
- [x] Registrar historial de pesajes y margen de variación de la balanza.
- [x] Marcar explícitamente rollos incorporados con saldo inicial.

## Catálogo de tipos de spool

- [x] Crear tipos de spool reutilizables con fabricante, modelo, material, fotografía y notas.
- [x] Separar peso del spool, insert/cartón/RFID/NFC y tara total.
- [x] Registrar fuente y confianza de la tara: Verificada, Estimada o Desconocida.
- [x] Incluir como referencias iniciales Bambu Lab 254 g verificada, Pritonic plástico 250 g estimada y Pritonic cartón 170 g estimada.
- [x] Asociar cada spool físico con un tipo de spool sin perder la tara manual actual.
- [x] Conservar en cada pesaje una copia de la tara utilizada; editar el catálogo solo afectará pesajes futuros.
- [ ] Ofrecer una recalculación histórica únicamente como acción explícita, nunca automática.

## Pesajes confiables

- [x] Registrar peso bruto de balanza, tara aplicada, filamento calculado y confianza.
- [x] Mostrar claramente que el peso bruto incluye spool e insert y no equivale a filamento disponible.
- [x] Crear historial de pesajes por rollo.
- [x] Aplicar límites seguros para evitar resultados negativos o superiores al peso inicial del rollo.

## Compras, proveedores y costos

- [x] Separar la compra/orden de sus productos mediante encabezado y partidas.
- [x] Mostrar compras agrupadas como tarjetas de encabezado y abrir sus líneas y cargos congelados en un modal de detalle.
- [x] Guardar envío/express y otros cargos en la compra, no directamente en el filamento.
- [x] Prorratear envío por unidad, por valor o manualmente; usar por unidad como valor inicial.
- [x] Marcar confianza del costo como Real, Estimado o Incompleto.
- [x] Permitir el supuesto histórico visible de ₡3.000 por orden y ₡1.000 por rollo cuando falte el express.
- [x] Mantener historial de proveedor y precio por compra, aunque el mismo filamento cambie de proveedor o costo.
- [x] Mantener el historial de compras inmutable desde el cliente.
- [x] Diseñar una corrección financiera trazable sin reescribir el registro original.
- [x] Permitir registrar una compra faltante para un rollo ya creado, sin inventar ni reescribir historial.
- [x] Exponer “Corregir compra” y “Registrar compra faltante” desde el detalle del filamento.
- [x] Marcar visiblemente los rollos cuyo costo está incompleto y guiarlos a su corrección.
- [x] SIP-01a: cantidad de rollos por línea, precio por rollo y subtotal; cada unidad sigue siendo un rollo físico independiente.
- [x] SIP-01a: reutilizar un filamento conocido (derivado de rollos y compras) y «Comprar de nuevo» desde el rollo, sin copiar precios.
- [x] SIP-01a: recuperar una orden sin confirmar tras recarga o cambio de cuenta, sin duplicarla.
- [x] SIP-01b: tarjeta compacta de características recuperadas (filamento conocido y «Comprar de nuevo»); sin inventar línea «Genérico».
- [ ] FIL-01: catálogo personal de filamentos (perfil reutilizable, familias, procedencia del HEX) — `DRAFT` en `docs/specs/SIP-01-smart-inventory-purchasing.md`.

## Multimoneda y perfil

- [ ] Agregar selección persistente de idioma; traducir interfaz, validaciones, fechas y números sin cambiar datos históricos (solicitud 2026-09-26).
- [ ] Hacer más visible la selección de moneda en Configuración. El selector CRC/USD/EUR y su persistencia ya existen en Perfil → Moneda y facturación; revisar presentación, no duplicar la preferencia.
- [x] Agregar moneda base al perfil; usar CRC como preferencia inicial.
- [x] Conservar monto y moneda originales, monto y moneda realmente pagados y su relación cambiaria.
- [x] Guardar tipo de cambio, fecha, fuente y clase: Real, Histórico, Actual, Manual o Estimado.
- [x] Dar prioridad al monto realmente pagado sobre una conversión calculada.
- [x] Evitar cualquier suma directa entre CRC y USD.
- [x] Mostrar totales separados por moneda o un total convertido claramente identificado.
- [x] Mantener fijo el costo histórico aunque cambie el tipo de cambio actual.
- [x] FIN-01A: congelar tipos BCCR históricos por fecha para valorar filamento restante en CRC y USD desde una vista con RLS; interfaz pendiente.

## Color y procedencia

- [ ] Guardar fuente del HEX como Oficial, Estimada o Personalizada.
- [ ] No presentar colores estimados desde fotografías como oficiales.
- [ ] Permitir corregir el HEX conservando su procedencia.

## Estados y valor de inventario

- [x] Derivar estados por gramos y porcentaje: disponible, bajo, casi agotado, residual y agotado.
- [ ] Preparar umbrales configurables por usuario.
- [x] Separar valor de compra original de valor consumible restante.
- [ ] Indicar conversiones estimadas, costos incompletos y nivel de confianza sin falsa precisión.

## Reportería

- [x] Crear el reporte “Saldo de filamentos” con inventario, tara, compra, proveedor, moneda, ubicación y etiquetas QR/NFC.
- [ ] Mostrar valores originales y convertidos como columnas separadas.
- [x] Preparar exportación CSV como primer formato, con protección contra fórmulas maliciosas.
- [ ] Agregar posteriormente exportación Excel y PDF.

## Migración segura del inventario existente

- [x] Implementar únicamente migraciones aditivas en las primeras fases.
- [x] No volver a insertar automáticamente el inventario usado como referencia durante el levantamiento.
- [x] Mantener compatibilidad temporal con `purchase_history`, `tare_weight_g` y los formularios actuales.
- [ ] Respaldar la tara y el costo utilizados históricamente antes de introducir catálogos o conversiones.
- [x] Probar políticas RLS y permisos de cada tabla y función nueva.
- [x] Ejecutar build, pruebas locales y humo en producción en cada fase cerrada.

## Orden incremental recomendado

- [x] Fase 0: cerrar permisos internos, índices, idempotencia y la creación atómica de rollo + compra.
- [x] Fase 1: catálogo de tipos de spool, pesajes históricos y tara congelada por medición.
- [x] Fase 2: compras con partidas, express prorrateado, confianza de costos y multimoneda.
- [ ] Fase 3: fuente HEX, moneda base, estados derivados y reporte de saldo.
- [ ] Fase 4: retomar experiencia de producto y módulos de crecimiento.

## Experiencia y módulos siguientes

- [x] Aprobar Proper V1 como working brand visible, con Stone Collective como endorsement secundario; ver `docs/BRAND_STATUS.md` y `docs/brand/proper-v1/`.
- [x] Preparar contexto portátil e instrucciones para proyecto propio de ChatGPT en `docs/chatgpt/`.
- [ ] Crear el proyecto privado Spool Vault, cargar fuentes y abrir chats de Dirección, Marca, Clientes, Marketing, Negocio y Desarrollo/QA.
- [x] Congelar wordmark `Proper.`, app icon 02, tagline, promesa, posicionamiento, paleta y límites de implementación. Clearance legal/comercial sigue pendiente.
- [ ] Validar cliente inicial mediante entrevistas y tareas del piloto, sin dar los segmentos propuestos por confirmados.
- [ ] Comparar modelos de negocio y costos antes de fijar precios o integrar cobros.
- [x] Configurar presencia social inicial de Proper: Instagram `@properformakers` y Facebook `Proper · 3D Print Management`, conectados en Meta Business Suite; `properformakers` es namespace digital, no nombre de marca.
- [ ] Revisar/aprobar e ingerir de forma durable el Proper Social Kit V1 antes de tratarlo como fuente oficial de Marketing.
- [ ] Producir y aprobar 3–4 publicaciones fundacionales basadas en funciones reales antes de abrir reclutamiento beta.
- [ ] Definir y aprobar la política de idioma de Marketing. Propuesta pendiente: Spanish-first mientras app y piloto sean Spanish-first, con tagline en inglés y traducción selectiva.
- [ ] Abrir reclutamiento beta orgánico solo cuando Clientes/Piloto cierre criterios, formulario y onboarding; optimizar por aplicaciones cualificadas, no por volumen ni por Founder Personal.
- [ ] Mantener Maker Faire San José 2027 como oportunidad a monitorear; no asumir participación, fechas ni gasto sin convocatoria oficial verificada.
- [ ] Diseñar e implementar la calculadora de costo de impresión.
- [x] Agregar parámetros configurables de electricidad, máquina, fallos y mano de obra.
- [x] Crear proyectos/impresiones y asociar consumos reales.
- [x] Agregar impresoras y costo por hora. Publicado en PR #23, con moneda explícita y costos históricos preservados.

Continuidad Mac · 9 de septiembre: PR #23 fusionado como `a431c42`, Vercel Production confirmado y copia local sincronizada. El respaldo anterior sigue en stash. Las migraciones `printer_cost_safety` y `tester_first_visit` están aplicadas. Se corrigió el descuento duplicado entre producción y el trigger de consumos, sin modificar saldos históricos. Humo sin sesión y consola aprobados; falta el primer ingreso real por correo.

- [x] Primer ingreso de probadores: cuestionario único tras verificar correo, con experiencia, hobby/profesional, uso y múltiples impresoras. Publicado; validación SQL y navegador simulado aprobadas.
- [x] Separar motivo y enfoque de invitación (solo administración) de respuestas del invitado.
- [x] Administrar las mismas impresoras desde Perfil → Mis impresoras; sin conexión ni consumo automático todavía.
- [ ] Completar un alta real de punta a punta con el primer invitado antes de convocar al resto.
- [x] Validar localmente desde cero las migraciones, permisos, reintentos y corrección del doble descuento, sin datos personales.
- [x] Aplicar las migraciones nuevas y publicar el bloque de primer ingreso antes de enviar la primera invitación.
- [x] Publicar filamentos nuevos desde las líneas de una orden, además de vincular compras existentes. PR #26 fusionado como `741a7d9`, Supabase y Vercel Production confirmados el 11 de septiembre. SQL aislado, navegador 320/390/1280 px y humo de producción sin guardar aprobados. La orden, rollos, partidas, historial y pago se confirman juntos; los reintentos no crean otra operación aunque cambie el borrador.

## Ecosistema de proveedores / market

**Gate vigente:** validar antes de construir. La decisión del 2026-09-26 reabrió “comparador + referral” como modelo fijo. Ver `docs/decisions/DEC-2026-09-26-provider-validation-before-market.md`.

### Descubrimiento y validación — primero

- [ ] Definir scorecard y guion de entrevista para proveedores.
- [ ] Identificar y entrevistar 3–8 proveedores accesibles en Costa Rica con diversidad de categoría y operación.
- [ ] Documentar cómo venden, adquieren clientes, mantienen catálogo/stock/precios y manejan recurrencia, logística, pagos y devoluciones.
- [ ] Validar qué valor real puede aportar Proper al proveedor y al maker sin asumir que “más exposición” sea suficiente.
- [ ] Definir señales de interés comercial real y umbrales antes de ejecutar un piloto.
- [ ] Decidir con evidencia entre no construir, piloto manual, reposición/referral, leads/directorio, marketplace u otra combinación.

### Candidatos de producto — no comprometidos

- [ ] Separar proveedores personales de cualquier comercio publicado si se construye una capa comercial.
- [ ] Evaluar catálogo canónico y comparación de variantes solo si la validación lo justifica.
- [ ] Evaluar “Dónde comprar”, enlaces referidos y atribución respetuosa de la privacidad como hipótesis.
- [ ] Evaluar portal, CSV/API o actualización manual según la capacidad real de los proveedores.
- [ ] Definir monetización solo después de validar incentivos y economía.
- [ ] Evaluar checkout dentro de Proper únicamente después de validar volumen y resolver pagos, facturación, impuestos, garantías, devoluciones, contracargos, stock, fulfillment, privacidad y soporte.

## Impresoras y AMS

- [x] Registrar impresoras, modelo, boquilla, ubicación y costo por hora. Publicado en PR #23; no implica integración AMS.
- [ ] Diseñar un conector local seguro para la P1S; nunca guardar la clave LAN ni credenciales Bambu en texto plano en Supabase.
- [ ] Implementar primero sincronización de solo lectura: estado de impresión, archivo/tarea, tiempo y bandejas AMS.
- [ ] Mapear cada bandeja AMS a un rollo real de Spool Vault, incluyendo filamentos sin RFID o recargas.
- [ ] Conciliar el consumo reportado por el trabajo con el saldo del rollo sin descontar dos veces.
- [ ] Mantener el pesaje como fuente de verdad cuando el remanente del AMS sea desconocido o estimado.
- [ ] Posponer comandos de control y escritura del AMS hasta validar compatibilidad, permisos y cambios de firmware.

## Proyectos, producción y utilidad

- [x] Publicar guardado de variantes con receta precargada y conservar Registrar impresión como acción principal. UI-03/UI-04: PR #28, Vercel Production confirmado el 21 de septiembre; evidencia en `docs/UI_DELIVERY.md`.
- [x] Publicar UI-01A: primera capa gráfica aprobada, preservando formularios y navegación existentes. PR #29, merge `cc036d7`, Vercel Production `6589383039` confirmado el 22 de septiembre.
- [x] Implementar Proper V1 con tokens/assets suministrados, sin rediseñar formularios ni infraestructura. Ver `docs/brand/proper-v1/IMPLEMENTATION.md`; publicación autorizada el 26 de septiembre y evidencia final en el PR del bloque.
- [ ] Recibir SVG oficial de Stone Collective para incorporar el endorsement sin recrearlo.
- [x] Validar invitación, recepción de correo, acceso, cuestionario único y reingreso con una cuenta interna nueva en el dominio definitivo. Ver [entrada al piloto](docs/PILOT_ENTRY.md).
- [ ] Publicar el enlace oficial de bienvenida y comprobar un correo generado por esa versión.
- [ ] Implementar cotizaciones como flujo secundario; separar aprobación de mockups de publicación real.
- [ ] Cotizaciones PDF para compartir por WhatsApp (canal confirmado 2026-09-29): partir de proyecto/variante, congelar cantidades y precio, incluir todos los rubros, vigencia y datos del cliente. No enviar mensajes automáticamente ni descontar inventario al cotizar.
- [ ] Perfiles de impresión por filamento (solicitado 2026-09-29): guardar configuraciones por impresora/boquilla y laminador, temperaturas, flujo y notas; permitir varias configuraciones sin sobrescribir históricos. No asumir que existe un perfil universal ni inventar parámetros del fabricante.
- [x] Alcance de «otras piezas» confirmado 2026-09-29: piezas compradas e insumos, dentro del mismo módulo; no inventario de productos impresos terminados en este bloque.
- [ ] Enlace público con Proper en Vercel, autorizado 2026-09-27: comprobar disponibilidad, conservar enlace técnico anterior y actualizar redirecciones de acceso/correos antes de promover la nueva dirección; sin compra de dominio todavía.

- [x] Crear proyectos con nombre, versión, archivo STL/3MF privado, licencia y notas.
- [ ] Agregar imagen de portada por proyecto.
- [x] Definir una receta por proyecto con filamentos, colores, gramos previstos y tiempo.
- [x] Registrar insumos adicionales como imanes, pines, tornillos, luces, pintura y empaque con cantidad y costo.
- [ ] Publicar Insumos + proyectos: implementado en `feat/supply-stock-projects`, con categorías, entradas/ajustes, existencias, costo promedio ponderado, historial y selector de receta. Descuento de insumos/filamento en una transacción; historial congelado y reintentos seguros. Uso autenticado; los extras manuales siguen en modo local. Pruebas SQL (incluida concurrencia) y compilación aprobadas; falta cierre de publicación.
- [x] Agregar línea PLA Pro al catálogo compartido de alta, edición y compras (implementado 2026-09-29; publicación junto con Insumos).
- [x] Incluir Elegoo en las marcas de filamento, sin alterar datos existentes (bloque Proper V1, 2026-09-26).
- [x] Validar existencias antes de cerrar una impresión.
- [ ] Sugerir ofertas del market cuando falte material.
- [x] Crear corridas de producción con fecha, cantidad, resultado y duración.
- [ ] Incorporar la impresora utilizada y congelarla en cada corrida. Pendiente de validar y publicar.
- [ ] Registrar desperdicio separado del consumo útil.
- [x] Asociar cada consumo real al rollo utilizado y descontarlo atómicamente al cerrar la corrida.
- [x] Congelar en la corrida los costos de material y extras según el lote realmente usado.
- [x] Agregar electricidad, máquina, mano de obra y fallos al costo congelado.
- [x] Permitir precio de venta y utilidad básica sin mezclar monedas ni inventar costos incompletos.
- [ ] Incorporar comisiones, envío, impuestos y margen final.
- [ ] Dar recomendaciones accionables: precio insuficiente, inventario bajo, exceso de desperdicio y necesidad de reposición.

## Antes de comercializar

- [ ] Diseñar workspaces, miembros, roles y aislamiento por workspace.
- [ ] Migrar el inventario personal existente a un workspace sin perder datos.
- [ ] Revisar los avisos pendientes del asesor de seguridad de Supabase.
- [ ] Activar protección contra contraseñas filtradas si se incorpora login con contraseña.
- [ ] Definir planes y límites antes de integrar una pasarela de pago.
- [ ] Implementar respaldos, exportación y eliminación de cuenta.
- [ ] Definir términos para proveedores, política de anuncios y responsabilidad sobre precio/stock mostrado.
- [ ] Revisar con asesoría local facturación, protección al consumidor, privacidad y tratamiento de pagos antes de ofrecer checkout nativo.
