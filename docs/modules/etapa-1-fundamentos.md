# Etapa 1 — Fundamentos

## Objetivo

Monorepo operativo en local con web, API, Prisma y MySQL, más scripts SQL reproducibles.

## Entregado

- Workspace pnpm (`apps/web`, `apps/api`, `packages/shared`, `packages/config`)
- API Express con `/api/health`, `/api/ready`, `/api/brands`
- Web Vite + React + Tailwind + shadcn (Button) + TanStack Query + sidebar básica
- Prisma models: `Brand`, `SystemMeta`
- Scripts SQL `01/02/03` + `setup-db.ps1` / `setup-db.sh`
- Logos en `apps/web/public/brands`

## Cómo verificar

1. `pnpm install`
2. Configurar `.env` y copiar a `apps/api/.env`
3. `pnpm db:setup` + `pnpm db:generate` + baseline migrate si aplica
4. `pnpm db:verify`
5. `pnpm dev`
6. Abrir http://localhost:5173 y confirmar tarjetas OK (`/health`, `/ready`, marcas)

## Resultados de verificación (desarrollo)

- `pnpm db:verify`: OK (brands + system_meta)
- `GET /api/health`: ok
- `GET /api/ready`: database up
- `GET /api/brands`: SIMBOL + VITO
- Proxy Vite `/api/health`: ok
- Typecheck shared/api/web: ok
- Vitest health: ok
- ESLint: ok

## Limitaciones de esta etapa

- Sin autenticación (Etapa 2)
- Sidebar solo con Inicio (módulos llegan después)
- `create-admin` es stub hasta Etapa 2
- Motor local detectado: MariaDB 10.4 (XAMPP), no MySQL Server 8 (servicio detenido)
