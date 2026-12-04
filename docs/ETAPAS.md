# Roadmap de etapas — Cabaña El Símbol & Vito

Cada etapa se entrega, se prueba y **requiere aprobación** antes de continuar.

| # | Módulo | Estado |
|---|--------|--------|
| 0 | Arquitectura y decisiones | ✅ Aprobada |
| 1 | Fundamentos (monorepo, DB, health) | ✅ Aprobada |
| 2 | Autenticación, usuarios y permisos | ✅ Aprobada |
| 3 | Marcas, catálogo y productos | ✅ Aprobada |
| 4 | Inventario (WAC, lotes, mermas) | ✅ Aprobada |
| 5 | Sándwiches (recetas) | ✅ Aprobada |
| 6 | POS (ventas, pagos, tickets) | ✅ Aprobada |
| 7 | Caja completa (movimientos, arqueo, cierre) | ✅ Aprobada |
| 8 | Clientes y cuentas corrientes | ✅ Aprobada |
| 9 | Compras y proveedores | ✅ Aprobada |
| 10 | Pedidos | ✅ Aprobada |
| 11 | Gastos | ❌ Retirada (gastos vía caja) |
| 12 | Reportes | ✅ Aprobada |
| 13 | Configuración del negocio | ✅ Aprobada |
| 14 | Tickets / WhatsApp (plantillas y envío) | ✅ Aprobada |
| 15 | PWA (instalable / offline básico) | 🟡 Entregada (mejorada, pendiente aprobación) |
| 16 | Validación integral y producción (Vercel + Railway) | 🟡 Preparada (ver [DEPLOY.md](DEPLOY.md)); falta ejecutar el deploy |

## Detalle

### Completadas (0–14)

- **0–13** — Arquitectura → configuración (ver entregas anteriores).
- **14 — Tickets / WhatsApp** — Ticket desde plantillas + `wa.me`. Ver `docs/modules/etapa-14-tickets-whatsapp.md`.

### Entregada (pendiente aprobación)

- **15 — PWA** — Instalable, Service Worker, cache básica, hints de instalación. Ver `docs/modules/etapa-15-pwa.md`.

### Preparada para producción

- **16 — Producción** — Deploy Vercel (web) + Railway (API + MySQL). Todo el código, la configuración y el
  manual paso a paso están listos: **[DEPLOY.md](DEPLOY.md)**. Incluye además:
  - Configuración → **Permisos** (plantilla del rol Empleado y excepciones por usuario).
  - Retiro del módulo de pedidos legacy (la venta tipo pedido vive en el POS); las tablas históricas se conservan.
  - Arranque de la API con `migrate deploy` + seed idempotente + primer administrador por variables de entorno.

## Docs por módulo

Ver `docs/modules/etapa-N-*.md` para el detalle de cada entrega.
