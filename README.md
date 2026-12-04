# Cabaña El Símbol & Vito

Sistema de gestión comercial (monorepo pnpm) para Cabaña El Símbol y Vito: punto de venta, caja, stock,
clientes, compras, reportes, configuración y permisos por usuario. Instalable como PWA.

## Stack

- **Web:** React 19, TypeScript, Vite (PWA), Tailwind CSS, TanStack Query
- **API:** Node.js, Express, TypeScript, Prisma, Zod
- **DB:** MySQL / MariaDB (InnoDB, utf8mb4)
- **Producción:** Vercel (web) + Railway (API y MySQL) → manual en **[docs/DEPLOY.md](docs/DEPLOY.md)**

## Requisitos locales

- Node.js 22 (ver `.nvmrc`; mínimo 20)
- pnpm 10+ (`corepack enable` lo activa)
- MySQL o MariaDB local (p. ej. XAMPP)

## Puesta en marcha local

```bash
pnpm install
copy .env.example .env
copy .env apps\api\.env      # Prisma CLI lee apps/api/.env
# ajustar DATABASE_URL / DB_* / MYSQL_BIN si hace falta

pnpm db:setup                # crea la base, aplica migraciones y carga datos iniciales
pnpm create-admin            # primer administrador (o define ADMIN_* en .env antes de db:setup)
pnpm db:verify               # comprobación rápida
pnpm dev                     # API + Web
```

- Web: http://localhost:5173/login
- API: http://localhost:4000/api/health

## Scripts útiles

| Comando | Descripción |
|---------|-------------|
| `pnpm dev` | API + Web en paralelo |
| `pnpm build` | Build de shared, api y web |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Calidad |
| `pnpm db:setup` | Base nueva en local: crea la base + migraciones + seed |
| `pnpm db:migrate` | Crea y aplica una migración Prisma (desarrollo) |
| `pnpm db:seed` | Datos iniciales idempotentes (y primer admin si hay `ADMIN_*` y no existe ninguno) |
| `pnpm db:verify` | Verifica conexión, catálogos y administrador |
| `pnpm create-admin` | Crea o actualiza un administrador (pide los datos si faltan) |

## Estructura

```text
apps/web          Frontend (React + PWA)
apps/api          Backend + Prisma (migraciones en prisma/migrations)
packages/shared   Tipos, esquemas y permisos compartidos
packages/config   TSConfig / ESLint base
scripts/database  SQL de referencia (no se usa para instalar)
docs/             Arquitectura, módulos y manual de despliegue
```

## Documentación

- Manual de despliegue paso a paso: **[docs/DEPLOY.md](docs/DEPLOY.md)**
- Roadmap por etapas: [docs/ETAPAS.md](docs/ETAPAS.md)
- Base de datos: [docs/database/README.md](docs/database/README.md)
