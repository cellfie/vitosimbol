# Base de datos

- Nombre local: `cabana_el_simbol`
- Charset: `utf8mb4` / `utf8mb4_unicode_ci`
- Motor: InnoDB (MySQL 8+ / MariaDB 10.4+)
- Fuente de verdad: **Prisma Migrate** (`apps/api/prisma/migrations`). Es el único camino soportado,
  tanto en local como en producción.

## Instalación limpia (local)

```bash
pnpm db:setup        # crea la base (si no existe), aplica las migraciones y carga el seed
pnpm create-admin    # solo si no definiste ADMIN_NAME / ADMIN_USERNAME / ADMIN_PASSWORD
pnpm db:verify       # comprueba conexión, catálogos y que exista un administrador
```

## Producción

No hay pasos manuales sobre la base: cada arranque de la API ejecuta
`prisma migrate deploy` → seed idempotente → servidor. Ver [DEPLOY.md](../DEPLOY.md).

En bases con datos reales: solo migraciones, nunca recrear tablas destructivamente.

## Cambios de esquema

1. Editar `apps/api/prisma/schema.prisma`.
2. `pnpm db:migrate` (crea la migración y la aplica en local).
3. Commit de la carpeta nueva en `prisma/migrations`. En el próximo deploy se aplica sola.

## Archivos SQL de `scripts/database/` (solo referencia)

`01-create-database.sql`, `02-schema.sql` y `03-initial-data.sql` son una copia de referencia legible del
esquema. **No se usan** en local ni en producción y pueden estar por detrás de las migraciones; no los
ejecutes sobre una base real.

## Tablas legacy

Las tablas del antiguo módulo de pedidos (`orders`, `order_items`, ...) se conservan en la base por decisión
del negocio, aunque el código ya no las usa.
