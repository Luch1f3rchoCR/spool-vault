# Proper — guía de trabajo

Esta carpeta contiene la aplicación real de Proper, la plataforma de gestión de impresión 3D.
El repositorio, URLs, infraestructura o identificadores técnicos aún pueden conservar el nombre histórico `spool-vault`; eso no cambia la marca comercial vigente del producto.

## Antes de cambiar algo

1. Aplicar `Lectura mínima por tarea` y `Context routing`; no hay documentos adicionales de lectura obligatoria para todas las tareas.
2. Revisar el estado de Git y conservar cualquier cambio ajeno a la tarea.
3. Buscar primero con `rg`; no releer archivos completos cuando una búsqueda dirigida sea suficiente.
4. Usar una rama corta por bloque estable. No trabajar directamente en `main`.

## Boleta de desarrollo y trazabilidad (obligatoria desde 2026-12-27)

Toda corrección, feature, mejora de UX, refactor, cambio de datos, configuración o documentación que cambie una regla del proyecto debe tener una boleta numerada en GitHub **antes de implementar**. El identificador oficial es `owner/repo#número-de-issue` (el consecutivo nativo del repositorio; no crear un contador paralelo). Un código de iniciativa como INV-REC-01 es opcional y no sustituye el número. Para una urgencia crear una boleta mínima y completar el detalle al resolverla.

- Buscar primero si el caso ya existe; reutilizarlo. Una boleta por resultado verificable, no una por archivo o commit. Una iniciativa amplia puede tener subtareas y vínculos con casos relacionados sin duplicarlos.
- Registrar tipo, título concreto, origen y fecha, problema/resultado esperado, alcance y límites, prioridad, criterio de aceptación, dependencias y responsable/estado si se conocen. Separar hechos, propuestas, decisiones, pendientes y autorizaciones. No incluir secretos, datos privados ni números inventados.
- Al iniciar, vincular rama o commit cuando exista, mantener el número en el título o cuerpo del PR y referirlo en commits relevantes (por ejemplo `fix: ajustar saldo (#101)`). En PR con varios casos, enumerar todos y explicar qué cubre cada uno; un PR parcial se referencia con `Refs #N` y el caso queda abierto. Usar `Closes #N` solo si el merge satisface el criterio completo del caso; si requiere verificar despliegue o aceptación posterior, usar `Refs #N` y cerrar manualmente al comprobarlos.
- El Issue es el registro operativo: actualizar estado, PR(s), SHA/versión, evidencia de pruebas, riesgos, autorizaciones, publicación y siguiente acción según corresponda. Distinguir registrado, autorizado/en curso, PR en revisión, integrado, publicado/verificado y bloqueado; no afirmar trabajo enviado o ejecutado cuando solo está preparado. Cerrar únicamente con el criterio de aceptación cumplido o resolución explícita y documentada; conservar histórico.
- Revisar al entregar que los cambios del diff estén cubiertos por las boletas indicadas. Si aparece otro cambio material, registrarlo antes de ampliar el alcance y solicitar autorización si corresponde. No convertir este control en un trámite pesado: aprovechar el Issue y el PR; no duplicar reportes, ni reconstruir masivamente casos históricos.
- Si no hay acceso a GitHub, indicar el bloqueo y preparar la boleta para registrar sin inventar un número. Retomar su trazabilidad al recuperar acceso.
- Plantillas: `.github/ISSUE_TEMPLATE/development_case.md` y `.github/pull_request_template.md`. Decisiones y roadmap continúan siendo fuentes complementarias, no sustitutos de la boleta.

## Contratos que no se pueden romper

- El inventario autenticado pertenece al usuario y está protegido con RLS.
- Los datos demo o locales nunca deben presentarse como inventario sincronizado.
- Las operaciones que modifican más de una tabla deben vivir en una función transaccional de Supabase.
- Reintentos del navegador no deben duplicar rollos, compras, consumos, spools, pesajes ni correcciones.
- Compras, correcciones, consumos y pesajes son históricos; no se reescriben ni eliminan desde el cliente.
- `filament_rolls.spool_id` y `spools.status` deben confirmar juntos una misma realidad física.
- El estado del rollo se deriva en la base desde peso inicial, disponible, umbral bajo y archivo explícito.
- Un spool físico solo puede pertenecer a una ficha de rollo a la vez, incluso si la ficha está archivada.
- No sumar monedas distintas ni recalcular silenciosamente costos o taras históricos.

## Supabase

- Proyecto de producción: `xbeqmfgiekcyoqevlypi`.
- Todo cambio de esquema va en una migración nueva y aditiva dentro de `supabase/migrations/`.
- No modificar una migración que ya fue aplicada; crear otra que avance o corrija.
- Validar la migración dentro de una transacción revertida antes de aplicarla cuando sea posible.
- Probar éxito, rechazo y reintento con datos temporales o transacciones que terminen en rollback.
- Después de DDL, revisar los asesores de seguridad y rendimiento.
- Nunca guardar claves privadas, tokens o secretos en el repositorio.

## Interfaz

- Mantener español claro, tono amigable y diseño móvil primero.
- Los modales deben cerrar únicamente después de una confirmación real.
- Durante una escritura crítica, bloquear el doble envío y mostrar el estado en curso.
- No afirmar éxito cuando el resultado sea incierto; recuperar por la clave de idempotencia.
- Conservar compatibilidad con el modo local/demo sin confundirlo con datos reales.

## Verificación y publicación

1. Aplicar `Verificación proporcional` y ejecutar `git diff --check`.
2. Añadir al commit solo las rutas del bloque actual; no usar `git add .` ni variantes globales.
3. Subir la rama y abrir un PR borrador contra `main`.
4. Revisar diff, comentarios y controles automáticos; fusionar únicamente cuando estén verdes.
5. Sincronizar la copia local con `main` y verificar el despliegue exacto de Vercel.
6. Hacer una prueba de humo en `https://spool-vault.vercel.app/` y comprobar la consola.
7. Aplicar cambios en Supabase solo cuando el bloque realmente los requiera.

### Verificación proporcional

No toda tarea requiere crear una nueva suite de regresión. El objetivo es proporcionalidad al riesgo, no reducir pruebas necesarias para operaciones críticas.

- Cambios localizados de presentación, copy, orden o jerarquía visual: verificación dirigida del componente o flujo afectado, TypeScript/lint relevante, `git diff --check` y smoke visual cuando aporte valor.
- No crear un nuevo test E2E/browser dedicado salvo que cambie comportamiento, exista un riesgo real de regresión o el acceptance lo exija. Si una prueba existente puede ampliarse razonablemente, preferir esa ampliación a crear otra suite.
- Cambios funcionales: pruebas dirigidas al comportamiento afectado.
- Cambios de datos o transacciones: pruebas de éxito, rechazo, reintento y consistencia según corresponda, conservando los contratos de seguridad y las reglas específicas de Proper.
- Build completo (`npm run build`): una sola vez al final cuando corresponda; repetir únicamente si un fallo o una modificación posterior lo justifica. Los cambios exclusivamente documentales no requieren build de la aplicación.

## Uso eficiente del contexto

- Cerrar un bloque visible antes de empezar otro: implementar, verificar y publicar. No volver a generar mockups ya aprobados.
- Para continuidad, leer primero el punto de continuación de `PROJECT_CONTEXT.md` y el diff actual; consultar solo referencias del bloque. Reportar por separado implementado, probado y publicado.
- Mantener actualizaciones de documentación breves y ligadas al cambio; no reconstruir el historial ni repetir comprobaciones aprobadas si su código no cambió.
- Continuar desde el último commit y el checklist; no reconstruir decisiones ya documentadas.
- Agrupar comprobaciones de solo lectura independientes.
- Preferir cambios pequeños y terminados a ramas grandes con varios objetivos.
- Usar subagentes solo para trabajos realmente independientes, como auditorías separadas de seguridad, UX móvil o costos. Paralelizar puede acelerar, pero normalmente aumenta los tokens totales.
- Actualizar `ROADMAP.md` y `ATOMICITY_AUDIT.md` cuando una decisión material quede implementada.

### Protocolo de ejecución acotada

- Al revisar Git, confirmar rama, `git status` y HEAD; aplicar el contexto enrutado en `Context routing`. No hacer una auditoría general del repositorio salvo que la tarea lo pida.
- Localizar primero los símbolos, rutas y componentes implicados; empezar la implementación cuando haya contexto suficiente.
- Si tras la inspección inicial no se puede explicar qué archivos cambiar y cuál es la solución probable, detener la exploración y reportar la incertidumbre y la información que falta.
- Pedir permiso antes de ampliar el alcance a módulos, contratos o migraciones no incluidos en la tarea.
- Ejecutar primero las verificaciones dirigidas al cambio, conforme a `Verificación proporcional`.
- Para cerrar los bloques pequeños indicados arriba, priorizar un cambio verificable; si no puede cerrarse, dejar un handoff breve con lo comprobado, lo modificado, lo pendiente, el bloqueo exacto y la siguiente acción. No continuar con investigación general que no acerque el cierre.
- No narrar cada búsqueda o comando; comunicar solo descubrimientos que cambien la implementación, el alcance, el riesgo o una decisión.

### Lectura mínima por tarea

Después de `AGENTS.md`, no existe documentación adicional obligatoria para todas las tareas. Usar `Context routing` para decidir qué otra fuente hace falta.

- Leer `ROADMAP.md` únicamente cuando sea necesario confirmar alcance, estado o continuidad del bloque.
- Leer `ATOMICITY_AUDIT.md` únicamente para datos, transacciones, inventario, costos, historial financiero, idempotencia o concurrencia.
- Leer documentación de marca/UI únicamente cuando la tarea requiera decisiones visuales o de diseño.
- No cargar documentación por completitud.
- No cargar una skill si el acceptance y el código localizado ya contienen suficiente información para ejecutar correctamente.

## Context routing

Leer únicamente el contexto que haga falta según `Lectura mínima por tarea`; este listado no es un checklist de lecturas obligatorias.

- Continuidad del producto y estado actual:
  `PROJECT_CONTEXT.md`

- Alcance, trabajo planificado y estado de bloques:
  sección relevante de `ROADMAP.md`

- Datos, transacciones, inventario, costos, historial financiero, idempotencia o concurrencia:
  sección relevante de `ATOMICITY_AUDIT.md`

- Decisiones visuales o de diseño de UI/UX o marca:
  `docs/BRAND_STATUS.md`
  `docs/UI_DELIVERY.md`

- Supabase, esquema, migraciones o base de datos local:
  `supabase/README.md`

- Feature con una especificación aprobada:
  leer únicamente la spec correspondiente dentro de `docs/specs/`, si existe.

- Contexto histórico o estratégico profundo:
  empezar por `docs/chatgpt/00_EMPEZAR_AQUI.md` y consultar únicamente los archivos necesarios.
  No cargar `docs/chatgpt/` completo por defecto.



## Agent skills

- Las skills instaladas complementan las reglas del repositorio; `AGENTS.md`, las specs aprobadas y los contratos del producto tienen prioridad.
- Una skill puede descubrir o recomendar otras skills, pero no debe instalar, actualizar ni eliminar skills sin aprobación explícita.
- Preferir instalaciones a nivel de proyecto. No instalar skills globales salvo indicación explícita.
- Las skills de diseño pueden cuestionar y mejorar la ejecución de UI/UX, pero no deben cambiar silenciosamente identidad de marca, contratos de producto ni decisiones cerradas.
- Las skills técnicas son guías especializadas, no autoridad sobre contratos propios de Proper. Si una recomendación entra en conflicto con `AGENTS.md`, una spec aprobada, `ATOMICITY_AUDIT.md` u otro contrato explícito del repo, prevalece el contrato de Proper.

- Para `ui-ux-pro-max` en OpenCode, ejecutar su buscador desde
  `.agents/skills/ui-ux-pro-max/scripts/search.py`.
  No depender de `${CLAUDE_PLUGIN_ROOT}`, que corresponde a instalaciones tipo Claude Plugin.

- Los resultados de búsqueda de `ui-ux-pro-max`, incluidos los específicos de stack,
  son recomendaciones. No deben provocar migraciones arquitectónicas, cambios de contratos
  o refactors transversales fuera del alcance de la tarea sin una decisión/spec explícita.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
