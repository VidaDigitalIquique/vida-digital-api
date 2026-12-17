# DESIGN.md — App Vida Digital

Documenta el estilo que la app YA usa (2026-12-03). No cambia nada visual; los colores en duro existentes no se migran.

## Direccion visual
- Tono: sobrio y operativo (herramienta interna de ventas, bodega y administracion). Densidad alta de datos, sin adornos.
- Plataforma: escritorio y movil (referencia 390 px y 1280 px).

## Tokens
- Archivo: `app/globals.css` (variables shadcn) + escala de Tailwind.
- Primario: `--primary` (azul). Neutros: escala `zinc`. Exito `green`, error `red`, siempre con variante `dark:`.
- Tipografia: Inter. Escala usada: text-xs, text-sm, titulos text-xl/2xl font-bold. Numeros de nota y codigos en `font-mono`; cifras con `tabular-nums`.
- Espaciado: escala Tailwind (1, 2, 3, 4, 6). Radio en pantallas operativas: `rounded-md`. Borde `zinc-200` / `dark:zinc-800`.
- Iconos: lucide. Imagenes de producto: `components/ImageWithFallback.tsx` (placeholder "Sin imagen").

## Mapa de pantallas (se completa a medida que se tocan)
| Pantalla | Rol | Requisitos | Patron de la guia | Base |
|---|---|---|---|---|
| /vendedores — Notas, Comisiones, Ganancia | admin, vendedor (sin ganancia por linea) | R1-R16 | 3.16 Listas | tablas propias |
| /vendedores — Historial de codigo | admin, vendedor (sin costo) | R17, R18 | 2.8 Imagenes, 3.16 Listas | HistorialCodigo, ImageWithFallback |
| /bodega/despachos — Búsqueda de despachos (doble empresa) | admin, bodeguero (asignar empresa y corregir folio), vendedor (solo ver/compartir) | buscar por número de nota, venta y despacho por empresa, asignar empresa | 3.8 Tarjetas, 3.11 Estados vacios, 3.13 Mensajes de error, 2.10 Etiquetas y badges, 3.16 Listas | DespachosClient, Card, Badge, Button, Input |

## Reglas anti-slop
Las de ~/.claude/PBRAVOT-DISENO.md seccion 5. Cero colores en duro nuevos.
