# MARKET-REPL-01 — Reposición contextual: dónde comprar el filamento faltante

**Estado:** DRAFT (discovery; no autoriza build)
**Tipo:** Feature (candidata)
**Ejecutor:** Sin asignar. Discovery preparado por Claude Code el 2026-12-22 (issue #97).
**Gate:** [DEC-2026-09-26](../decisions/DEC-2026-09-26-provider-validation-before-market.md). Validar con proveedores y makers reales antes de construir.

## Problema

Caso real de WayForge (paneles SKÅDIS, PLA negro). Cuando a una impresión le falta filamento y ni el rollo exacto ni una alternativa aceptable del inventario la cubren, el maker sale de Proper a buscar dónde comprar: compara tiendas a mano, sin saber si el producto es exactamente el mismo, si hay stock o cuándo se actualizó el precio. Es evidencia de una necesidad concreta del fundador, **no** validación de mercado.

## Objetivo

Decidir con evidencia si Proper debe ofrecer «Dónde comprar [filamento]» y, si conviene, con qué MVP. Para eso, esta spec define la propuesta, el experimento de validación en Costa Rica y los criterios para pasar a `READY`. No define una funcionalidad comercial lista para construir.

## Contexto relevante

- #96 / PR #99 (PROD-SAFE-01): calcula el **déficit** antes de imprimir, sugiere primero rollos exactos y luego alternativas explícitas. Es el único disparador previsto.
- `docs/specs/SIP-01-smart-inventory-purchasing.md` (FIL-01 `DRAFT`): hoy no existe una identidad persistente de filamento; la coincidencia se deriva de marca, material, línea, color y HEX. El SKU no identifica universalmente un producto (puede variar por peso, refill o spool).
- `ROADMAP.md` › *Ecosistema de proveedores / market*: entrevistas a 3–8 proveedores, scorecard y señales todavía pendientes.
- Hoy `suppliers` guarda los proveedores **personales** del maker (con `website_url`) y los rollos guardan `purchase_url`. Ninguno es un comercio publicado ni una oferta verificada.

## Propuesta de experiencia (para validar, no para construir todavía)

1. **Disparador.** Solo cuando la comprobación de #96 deja un déficit después de los rollos exactos, o cuando el maker decide mantener el color exacto en vez de usar una alternativa, se muestra la acción secundaria «Dónde comprar {filamento}». Nunca aparece como publicidad en otras pantallas.
2. **Lista separada por tipo de coincidencia.**
   - *Mismo producto*: solo con coincidencia verificada por una persona (marca, material, línea y color; presentación explícita).
   - *Alternativas compatibles*: en una sección aparte, con sus diferencias visibles, igual que en #96. Nunca se mezclan con las exactas.
3. **Cada oferta muestra:**
   - tienda;
   - presentación: peso, refill o con spool, diámetro si se conoce;
   - precio y moneda;
   - precio por kg como unidad comparable;
   - envío e impuestos solo si están confirmados; si no, «no verificado»;
   - disponibilidad con su fuente y la fecha y hora de verificación;
   - **enlace directo a la ficha del producto**.
4. **«Ver en tienda»** abre el sitio del comercio en otra pestaña. Proper no cobra, no procesa el pedido y no crea compras ni inventario. Si el maker compra, puede registrarlo después con el compositor de SIP-01.
5. **Sin ofertas verificadas o vencidas:** «Todavía no tenemos ofertas verificadas para este filamento». Nunca se inventan precio, stock ni coincidencias, ni se completan con datos estimados.
6. **Transparencia fija en el panel:** «Precios verificados manualmente el {fecha}; pueden haber cambiado. La compra ocurre en la tienda». Si en el futuro existe una relación comercial (referido, afiliación), se declara en la misma tarjeta.

## MVP de validación en Costa Rica

Las fases son secuenciales. Ninguna incluye checkout, pagos, scraping, APIs no autorizadas, catálogo integrado persistente ni contacto con tiendas sin autorización del fundador.

**Fase 0 · Preparación (sin código).**
- Ampliar el guion pendiente de entrevistas a proveedores con preguntas de reposición:
  - cómo mantienen catálogo, precios y stock;
  - si pueden dar un enlace estable por producto y color;
  - cada cuánto actualizan;
  - tiempos de entrega;
  - cómo informan impuestos y envío;
  - qué esperan a cambio y qué atribución aceptan.
- Definir con el fundador los umbrales de éxito *antes* de empezar.

**Fase 1 · Piloto concierge (manual, 4–6 semanas propuestas).**
- Participantes: WayForge y 2–4 makers del piloto. Fuentes: 3–8 proveedores accesibles en Costa Rica que acepten participar.
- Cuando un maker tenga un faltante real, una persona arma a mano 1–5 ofertas verificadas. Las fuentes son datos que aporta el proveedor o una consulta humana de su página pública, nunca scraping.
- Las ofertas se entregan por el canal que ya usa el maker, con la fecha de verificación y enlaces directos. No requiere cambios en Proper.
- Registro mínimo en una planilla privada del fundador:
  - el faltante (filamento y gramos);
  - las ofertas mostradas (exacta o compatible, precio, fecha);
  - si el maker abrió el enlace;
  - si compró (autodeclarado y opcional);
  - el tiempo de respuesta.
  Sin datos de makers compartidos con proveedores.

**Fase 2 · Prototipo en Proper (solo si la Fase 1 da señales y el fundador lo autoriza).**
- Ofertas curadas a mano con vencimiento. Lectura para usuarios autenticados y escritura solo de administración. Separadas de `suppliers` personal.
- Integración en un único punto: el déficit de #96.
- Medición agregada y respetuosa de la privacidad (aperturas del enlace). Los parámetros de atribución en la URL solo se usan si el proveedor los acepta.
- Esta fase necesita su propia spec `READY`: tablas, RLS, panel de curación, vencimiento y pruebas.

### Señales y umbrales (propuestos, a decidir por el fundador)

| Señal | Qué mide | Umbral propuesto (no decidido) |
| --- | --- | --- |
| Cobertura exacta | % de faltantes con al menos 1 oferta exacta verificada | ≥ 60 % |
| Utilidad | % de faltantes donde el maker abrió al menos 1 enlace | ≥ 50 % |
| Compra atribuible | Compras autodeclaradas dentro de 7 días tras ver ofertas | Registrar; sin umbral hasta tener base |
| Frescura | Ofertas vigentes (verificadas en ≤ 7 días) al momento de mostrarse | ≥ 90 % |
| Proveedor | Comparte catálogo o precios, mantiene datos durante el piloto, pide continuar | ≥ 2 de 3–8 |

«Suena interesante» no cuenta como señal (DEC-2026-09-26).

## Datos, seguridad y contratos

- **Persistencia:** ninguna en esta etapa. En la Fase 2, ofertas con `checked_at`, `expires_at`, fuente y tipo de coincidencia; no se relacionan con compras ni con inventario.
- **RLS / autorización:** en la Fase 2, lectura autenticada y escritura solo de administración. Nunca exponer `suppliers` personales de un maker a otro.
- **Monedas / costos:** no convertir ni sumar monedas sin una fuente de cambio identificada (FIN-01A). El precio de una oferta nunca se convierte en costo de inventario.
- **Privacidad:** no compartir faltantes, inventario ni identidad del maker con proveedores sin consentimiento explícito.
- **Legal / términos:** antes de mostrar precios de terceros dentro de Proper hacen falta los términos de responsabilidad sobre precio y stock y una política de anuncios (`ROADMAP.md` › *Antes de comercializar*).
- **Migraciones:** ninguna en esta spec.

## Criterios para pasar a `READY`

- [ ] Entrevistas con al menos 3 proveedores de Costa Rica, documentadas con el scorecard.
- [ ] Piloto concierge ejecutado, con las señales de la tabla medidas contra umbrales aprobados por el fundador.
- [ ] Decisión explícita del fundador entre no construir, seguir manual o pasar a la Fase 2, registrada como nueva DEC.
- [ ] Términos de responsabilidad sobre precio y stock definidos, si se mostrarán ofertas dentro de Proper.
- [ ] Definido cómo se identifica «mismo producto» (FIL-01 o curación manual) sin depender del SKU como identidad universal.

## Fuera de alcance

Checkout, pagos, comisiones, afiliación o pricing de proveedores; scraping o APIs no autorizadas; stock en tiempo real; catálogo canónico global; Supplier Connect; crear compras o inventario automáticamente al visitar una tienda; anuncios o posiciones patrocinadas; contacto con tiendas sin autorización del fundador; datos comerciales ficticios presentados como reales.

## Dependencias y bloqueos

- PR #99 (PROD-SAFE-01) como disparador del déficit.
- DEC-2026-09-26: entrevistas y piloto antes de cualquier build.
- FIL-01 para una identidad de filamento persistente (opcional en las Fases 0–1).

## Estimación orientativa

- **Fases 0–1:** sin desarrollo; coordinación del fundador y 1–2 h por semana de curación manual.
- **Fase 2:** del orden de 1–2 semanas de un agente: esquema con RLS y vencimiento, panel de curación, integración en #96, pruebas SQL y de navegador. Se reestima en la spec `READY`.

## Preguntas abiertas para el fundador

1. ¿Qué makers y qué proveedores de Costa Rica invitar al piloto concierge, y quién hace la curación?
2. ¿Qué umbrales aprobás para la tabla de señales y qué duración tendrá el piloto?
3. ¿Una alternativa compatible del inventario (#96) resuelve el faltante o se muestra siempre «Dónde comprar» cuando hay déficit del color exacto?
4. ¿Se aceptarán enlaces con parámetros de atribución durante el piloto, o solo enlaces limpios?
5. ¿Se incluyen tiendas con venta solo por redes sociales o WhatsApp, sin ficha de producto con URL estable?
