# Etapa 0 — Resumen aprobado

Decisiones cerradas:

- Base: `cabana_el_simbol`
- IDs: UUID
- Una sola caja/turno abierto
- Passwords: bcrypt
- Numeración ventas: `V-YYYY-000001`
- Ticket interno básico (sin AFIP v1)
- Empleado: solo vender (sin editar productos/precios)
- Auth: sesiones + cookie HttpOnly + CSRF
- Inventario: costo promedio ponderado
- Deploy: Vercel + Railway, sin Docker
