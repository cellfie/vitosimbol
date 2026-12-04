# Etapa 3 — Marcas y productos

## Entregado

- Unidades: g, kg, unidad, feta, paquete, bolsa
- Categorías / subcategorías por marca
- Productos con SKU, barcode, marca, categoría, unidad base, costo/venta, stock mínimo
- Presentaciones con precio proporcional o independiente
- Historial de precios
- Búsqueda por barcode (`GET /api/products/by-barcode/:code`)
- Costos/márgenes solo con `products:sensitive`
- Empleado: solo ver (sin crear/editar)

## Pantallas

- `/products`

## Cómo probar

1. Login admin → Productos → crear categoría y producto
2. Verificar precios y unidades
3. Login empleado → ver listado sin costos; no puede crear
