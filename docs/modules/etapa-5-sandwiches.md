# Etapa 5 — Sándwiches y recetas

## Entregado

- Recetas vinculadas a producto vendible (`sandwich_recipes` + `sandwich_recipe_items`)
- Constructor visual por capas (pan, fiambre, queso, verdura, salsa, extra)
- Costos desde inventario (WAC), costos extra, precio sugerido y precio final
- Margen bruto vs recargo sobre costo
- Venta solo desde POS: al vender se descuentan ingredientes (`SANDWICH_CONSUME`)
- Snapshot de consumo en venta (`sandwich_sale_snapshots`)

## Permisos

- `sandwiches:view`
- `sandwiches:create`
- `sandwiches:edit`

## Endpoints

- `GET/POST /api/sandwiches/recipes`
- `GET/PATCH /api/sandwiches/recipes/:id`
- `POST /api/sandwiches/recipes/:id/recalculate`
- `POST /api/sandwiches/cost-preview`

## Cómo probar

1. Crear ingredientes en Productos y cargar stock en Inventario
2. Ir a Sándwiches → Nuevo sándwich → armar capas → guardar
3. Verificar precio sugerido = costo / (1 − margen%)
4. Vender el sándwich desde Ventas → bajan ingredientes, no hay stock preparado
