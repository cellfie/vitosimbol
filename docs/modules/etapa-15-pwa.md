# Etapa 15 — PWA

## Entregado

- App instalable (manifest + iconos 192/512 + apple-touch-icon + maskable)
- Shortcuts de inicio: **Ventas**, **Pedidos**, **Caja**
- Service Worker con `vite-plugin-pwa` (`prompt`: el usuario confirma actualizar)
- Precache de shell/assets y cache de fuentes/imágenes
- `/api` siempre `NetworkOnly` (sin inventar datos offline)
- Página `/offline.html` (reintento automático al volver online)
- Banner de instalación (Chrome/Edge) + guía iOS (Compartir → Agregar a inicio)
- Banner de **nueva versión** (no fuerza reload a mitad de una venta)
- Indicador de offline
- Safe-area / viewport-fit para notch en modo standalone
- Home con estado PWA / conexión y acceso rápido a ventas
- Hints PWA configurables en Configuración → Sistema (`enablePwaHints`)

## Cómo probar

1. Abrir `http://localhost:5173` (HTTPS o localhost)
2. DevTools → Application → Manifest / Service Workers
3. Instalar desde el banner o menú del navegador (en iOS: Compartir → Agregar a inicio)
4. Abrir como app standalone; probar shortcut “Ventas”
5. Simular offline: la shell cacheada sigue; API falla con aviso
6. Publicar un build nuevo: debe aparecer “Hay una versión nueva” → Actualizar
7. Configuración → Sistema → desactivar “Hints PWA” oculta el banner de instalación

## Notas

- Offline **básico**: no hay cola de ventas offline en v1 (a propósito: evita desfasajes de stock/caja).
- En producción hace falta HTTPS (Vercel lo cubre en etapa 16).
