# Etapa 2 — Autenticación y usuarios

## Entregado

- Login / logout / me con cookies HttpOnly (`cabana.sid`)
- CSRF double-submit (`cabana.csrf` + header `X-CSRF-Token`)
- Roles `ADMIN` / `EMPLOYEE` + catálogo de permisos
- Overrides por usuario (modelo listo)
- CRUD básico de usuarios (listar, crear, activar/desactivar, reset password)
- Protección del último administrador activo
- Auditoría de login/logout/altas/cambios
- Rate limit de login + bloqueo por intentos fallidos
- Script `pnpm create-admin`

## Endpoints

| Método | Ruta | Permiso |
|--------|------|---------|
| POST | `/api/auth/login` | público |
| POST | `/api/auth/logout` | autenticado + CSRF |
| GET | `/api/auth/me` | autenticado |
| GET | `/api/users` | `users:view` |
| POST | `/api/users` | `users:create` + CSRF |
| PATCH | `/api/users/:id` | `users:edit` + CSRF |
| POST | `/api/users/:id/reset-password` | `users:edit` + CSRF |
| GET | `/api/audit` | `audit:view` |
| GET | `/api/brands` | `brands:view` |

## Pantallas

- `/login`
- `/` (requiere sesión)
- `/users` (requiere `users:view`)

## Cómo probar

```powershell
pnpm db:generate
pnpm --filter @cabana/api exec prisma migrate deploy
pnpm db:seed
$env:ADMIN_NAME="Administrador"; $env:ADMIN_EMAIL="admin@simbol.local"; $env:ADMIN_PASSWORD="Admin123!"; pnpm create-admin
pnpm --filter @cabana/api test
pnpm dev
```

Abrir http://localhost:5173/login e ingresar con **usuario** (no email) y contraseña.

Ejemplo local: `admin` / `Admin123!`
