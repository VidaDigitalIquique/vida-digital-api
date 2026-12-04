# PRD — Actualización "Detalle de ventas registradas" + Módulo VENDEDORES

Versión 2 · 2026-11-11 (correcciones de Pablo 17:06 y 17:18) · Product Owner: Pablo · Director Técnico: Claude
Base: repo `vida-digital-api` en commit `88e8d83` (release D1-D5 desplegado en `2ac571c`).
Todas las definiciones de datos de este documento están **verificadas** contra la base de pruebas (copia de producción del
2026-11-11) y respondidas por Pablo. Lo que no está aquí no se asume: es gate humano.

---

## 1. Qué es

1. **Actualización (drawer de /precios):** en el drawer de un producto, el texto "N ventas registradas" pasa a ser clickeable y
   muestra el detalle de cada una de esas ventas: cliente de la nota de venta y precio al que compró (más fecha, nota, empresa,
   vendedor y cantidad si caben).
2. **Módulo VENDEDORES (nuevo, admin y vendedor):** tabla de todas las notas de venta (pendientes de facturar y facturadas)
   de Vida Digital y SANJH, con filtros persistentes por usuario; **solo el admin** abre el modal con el detalle de cada venta
   (imagen, código, costo, % sobre costo, cajas, precio, ganancia USD); e informe mensual de comisiones por vendedor, exportable
   a .xlsx. El vendedor ve la tabla, los filtros y el informe de comisiones, pero no abre el detalle de nota ni edita el %.

## 2. Usuarios

| Rol | Actualización drawer | Módulo VENDEDORES |
|-----|----------------------|-------------------|
| admin | Sí (ya ve /precios) | Sí: acceso completo (menú, página, APIs, detalle de nota y edición del % de comisión) |
| vendedor | Sí (ya ve /precios) | Sí, parcial: menú, tabla, filtros e informe de comisiones; no ve "Ganancia por periodo", no abre el detalle de nota (costos) y no edita el % (solo lectura) |
| bodeguero | No (no ve /precios) | No |

## 3. Definiciones de datos (verificadas)

Fuente: réplica de WinFac en Neon, esquemas `vida` (Vida Digital, empresa_id 2) y `sanjh` (SANJH, empresa_id 1). Solo lectura
(CLAUDE.md: no modificar su estructura).

| Concepto | Definición | Evidencia |
|----------|-----------|-----------|
| Nota de venta | `movidcto` con `tipomovi='V'` y `id_tdocu IN ('203','551','554')` | Mismo criterio que `app/api/seguimientos/route.ts` |
| Fecha de la venta | `movidcto.fechanvt` | Sin nulos en notas |
| Fecha de facturación = fecha de visación | `movidcto.fechadoc` | 0 facturadas sin fechadoc (vida 2378, sanjh 3232); nota 002514: venta 09-11, visación 10-11 |
| Facturada (traspaso hecho) | `pestadot='3'` y `visaadua` no vacío | visaadua/visacpdd siempre juntos: llenos con pestadot 3, vacíos con pestadot 1 |
| Pendiente de facturar | `pestadot='1'` y `visaadua` vacío | Ídem |
| Número de visación (el que se muestra) | `movidcto.visaadua` (ej. 431033) | Pablo, pregunta 2 |
| Cliente de la nota de venta ("Cliente Comprador") | `movidcto.cliente` (texto) = nombre de `clientes(kcodcli2)` | Pablo (6 ejemplos reales, 17:18) + nota impresa 002499: "Cliente Comprador JOHN HUARACHI" |
| Cliente factura | `movidcto.factura` (texto) = nombre de `clientes(kcodclie)` (empresas SPA) | Nota impresa 002499: "Cliente Factura IMPORT EXPORT ADEEL SPA" |
| Vendedor | `movidcto.vendedor` (texto WinFac) | Valores 2026: PRAVIN, JOSEPH LEVANO, ANGELA, ANIL CHANDNANI, PABLO BRAVO; histórico además EMPRESA y vacío |
| Vendedores excluidos del módulo | `PABLO BRAVO`, `EMPRESA` y vacío/NULL: no aparecen en ninguna parte del módulo | Pablo |
| Total de la nota (base de comisión) | `movidcto.val_rea` (valor **real**) | Pablo (17:18): la comisión va sobre el valor real; a MILENKA se le facturó $825 en la nota 002514 (val_rea 825, val_doc 412,50). El valor documento suele ir a la mitad por el transporte del comprador: **no se usa en ninguna parte del módulo** |
| Líneas de la nota | `itemdcto` por `knumfoli` (mismo esquema) | Todas las facturadas tienen líneas; 33 pendientes no. Ojo: en ~5% de las notas la réplica trae líneas que NO están en la nota real (ver Riesgos y BACKLOG D13) |
| Precio de venta unitario | `itemdcto.precread` (real) | Igual que el drawer actual y que "Prc.Real Unitario" de la nota impresa. `precdocd` no se usa |
| Costo unitario | `itemdcto.cosunita` (costo al momento de la venta) | Sin ceros en 2026; coincide con `productos.costo` en las muestras |
| Cajas | `itemdcto.tcancaja` (cajas) · `cantxcaja` (unid/caja) · `cantsali` (unidades) | Igual que Seguimientos |
| Ganancia de la línea (USD) | `(precread - cosunita) * cantsali` | — |
| % sobre el costo | `(precread - cosunita) / cosunita * 100` | — |
| Imagen | `public.productos.imagen_url` por `codigo = itemdcto.codunico` y `empresa_id` | `productos` tiene **una fila por ingreso**: unir por código multiplica filas (ver Riesgos) |
| Moneda | USD siempre | Pablo: en Zofri todo se factura en dólares (notas facturadas 2026: todas `monedaaa='13'`) |
| Fechas futuras | Notas con `fechanvt` posterior a hoy (hora de Chile) **no existen** para el módulo: son errores de digitación que WinFac no deja borrar | Pablo, pregunta 3. Hoy: 18 pendientes con fechas 2027-2125 |
| Pendientes sin líneas | No se muestran | Pablo, pregunta 4 |

## 4. MVP

### A. Actualización del drawer de /precios
A1. "N ventas registradas" es un botón/enlace; al hacer clic se despliega (en el mismo drawer o en un panel/modal propio) la lista
    de esas N ventas.
A2. Cada fila: **cliente de la nota** y **precio de venta** (destacados), más fecha de la venta, número de nota, vendedor, cantidad
    (cajas y unidades). Orden: fecha descendente.
A3. La lista contiene exactamente las mismas ventas que cuenta "N ventas registradas" hoy (`/api/kardex`: todas las salidas
    `tipomovi='V'` con `precread>0` y `cantsali>0`, **incluidos** cambios de ubicación y tipo 552, sin los clientes excluidos del
    kardex). Pablo, pregunta 8: "todo, incluidos los cambios de ubicación".
A4. Empresa: la del drawer (el `empresaSlug` que ya usa `/api/kardex`).

### B. Módulo VENDEDORES
B1. Menú: opción **VENDEDORES** a la derecha del desplegable **ADMINISTRACIÓN** en `components/TopNav.tsx` (y en el menú móvil
    si existe), para admin y vendedor. Ruta `/vendedores`.
B2. Tabla de notas de venta de **ambas empresas** con columna **Empresa** (Vida Digital / SANJH). Columnas mínimas: Empresa,
    Fecha de venta, N° nota (`knumfoli`), Cliente, Vendedor, Total (USD, `val_rea`), Estado (Pendiente / Facturada), N° de
    visación (si tiene), Fecha de facturación (si tiene).
B3. Filtros:
    - Vendedor (lista de vendedores válidos de las notas, sin los excluidos; incluye a los que también son admin).
    - Rango de fechas único (Desde / Hasta), con atajos Hoy / Esta semana / Este mes y "Limpiar fechas"; **por defecto: mes en curso**
      (hora de Chile). Un interruptor "Buscar por" define a qué fecha se aplica el rango: **Fecha de nota de venta** (`fechanvt`, por
      defecto) o **Fecha de facturación** (`fechadoc`). En modo facturación solo quedan notas facturadas (las pendientes no tienen fecha
      de facturación), el estado queda fijo en Facturadas y la tabla se ordena por la fecha de facturación. El modo se guarda por usuario
      junto con los demás filtros (s12; reemplaza el filtro separado de visación).
    - Estado: Todas / Pendientes de facturar / Facturadas (traspaso hecho).
    - Empresa: Todas / Vida Digital / SANJH (la columna Empresa es pedido de Pablo; el filtro es comodidad).
B4. **Filtros persistentes por usuario:** se guardan por usuario (en la base, no solo en el navegador) y se restauran al volver a
    la pantalla, desde cualquier equipo.
B5. **Solo admin.** Clic en una venta (pendiente o facturada) → **modal** con cabecera (Empresa, nota, cliente comprador, cliente factura, vendedor,
    fecha de venta, estado, visación y fecha de visación, total real) y tabla de líneas: **IMAGEN | CÓDIGO | COSTO | % SOBRE EL COSTO | CANTIDAD (cajas) | PRECIO DE VENTA | GANANCIA USD**,
    con total de ganancia al pie. Con rol vendedor la fila no es clickeable y el servidor responde 403 en el detalle de la nota.
B6. **Informe de comisiones mensual** (visible para admin y vendedor): por mes de **facturación** (`fechadoc`), una fila por vendedor válido: N° de notas
    facturadas, total vendido (suma de `val_rea`), % de comisión, comisión (USD) = total vendido × %. Solo notas facturadas.
    Total general al pie. Se puede elegir el mes (por defecto el mes en curso).
B7. **% de comisión único para todos**, configurable por un admin desde el módulo, **predeterminado 0,5%**. Se guarda en la base.
    El vendedor lo ve como texto (solo lectura); el guardado (`PUT`) es solo admin.
B8. **Exportar el informe a .xlsx** (columnas iguales a la pantalla; hoja con el mes en el nombre del archivo).
B9. Todo el módulo ignora notas con fecha de venta futura, notas pendientes sin líneas y los vendedores excluidos.

## 5. Qué NO es parte del MVP
- Pagar comisiones, marcarlas como pagadas o llevar historial de pagos.
- Porcentajes de comisión distintos por vendedor o por producto.
- Editar ventas o notas (todo es lectura de WinFac).
- Ver ganancias con rol vendedor (el vendedor sí ve el informe de comisiones; el % se muestra como texto y no puede editarlo).
- Limpiar en WinFac las notas con fecha futura.
- Corregir las líneas duplicadas de WinFac (ver Riesgos).

## 6. Integraciones externas
Ninguna nueva. Lectura de la réplica WinFac en Neon; imágenes ya en Cloudinary (`productos.imagen_url`); export .xlsx con lo que
ya use el repo (`lib/excel.ts`, verificar en Fase A).

## 7. Restricciones
- Stack del repo (Next.js 14 App Router, next-auth v4, Neon `sql`, Tailwind + shadcn/ui, Jest). Sin dependencias nuevas salvo que
  la Fase A lo justifique.
- Esquemas `vida` y `sanjh`: solo lectura, sin cambios de estructura. Tablas nuevas solo en `public`.
- Fechas y horas en hora de Chile con `lib/fechas.ts`; nada de `new Date()`/`toLocale*` durante el render (BUGS.md D3).
- Página privada: validar sesión **y rol** en la page y en cada API (BUGS.md D1/D2: rutas con extensión no pasan por el
  middleware). `/vendedores` admite admin y vendedor; las APIs de ganancia, detalle de nota y edición del % exigen admin (el
  vendedor recibe 403). Agregar `/vendedores` a `RUTAS_POR_ROL.admin` y `.vendedor`, y a `humoProd` en `.pbravot/qa-entorno.json`.
- Cada slice nace bajo feature flag en `config/feature-flags.json` (false) y ≤200 líneas.

## 8. Escala
5 vendedores; ~1.900 notas/año (vida ~1.500, sanjh ~350 en 2026). Rango típico: un mes (~150-200 notas). Paginación o
virtualización no es necesaria para un mes; sí para rangos largos (Fase A decide: paginar a partir de N filas).

---

## Flujos críticos y criterios de aceptación

### R1 — Ver el detalle de las ventas registradas de un producto (riesgo: medio)
- Rol: admin o vendedor
- Dado: un producto en /precios cuyo drawer muestra "N ventas registradas" con N > 0
- Cuando: hace clic en "N ventas registradas"
- Entonces: ve una lista con exactamente N filas; cada fila muestra el cliente de la nota de venta y el precio de venta, además de
  la fecha, la nota, el vendedor y la cantidad; ordenadas de la más reciente a la más antigua

### R2 — Producto sin ventas (riesgo: bajo)
- Rol: admin o vendedor
- Dado: un producto con "0 ventas registradas" (o sin ese texto)
- Cuando: abre el drawer
- Entonces: no hay enlace clickeable de ventas y no aparece ningún error

### R3 — Acceso al módulo VENDEDORES por rol (riesgo: alto)
- Rol: admin, vendedor y bodeguero
- Dado: sesión iniciada
- Cuando: mira el menú y escribe /vendedores en la barra de direcciones
- Entonces: el admin ve el menú y la pantalla completos; el vendedor ve la opción VENDEDORES en el menú y la pantalla (tabla,
  filtros e informe de comisiones) pero no "Ganancia por periodo", no abre el detalle de nota ni edita el % de comisión; el
  bodeguero no ve la opción en el menú y termina en una pantalla de su rol

### R4 — Admin ve la tabla de ventas del mes en curso (riesgo: alto)
- Rol: admin
- Dado: sesión iniciada
- Cuando: hace clic en VENDEDORES (a la derecha de ADMINISTRACIÓN) por primera vez
- Entonces: ve la tabla de notas de venta del mes en curso de ambas empresas, con la columna Empresa, el estado (Pendiente /
  Facturada) y el número de visación en las facturadas; no aparecen ventas de PABLO BRAVO, EMPRESA ni sin vendedor, ni notas con
  fecha posterior a hoy

### R5 — Filtros por vendedor, fecha (venta o facturación) y estado (riesgo: medio)
- Rol: admin
- Dado: la tabla de VENDEDORES
- Cuando: elige un vendedor, un rango de fechas y "Pendientes de facturar" (y luego "Facturadas"); después pulsa "Fecha de facturación"
  en el interruptor "Buscar por" con el mismo rango
- Entonces: la tabla muestra solo notas de ese vendedor, dentro del rango, con el estado elegido; con "Facturadas" todas tienen
  número de visación y con "Pendientes" ninguna lo tiene; en modo "Fecha de facturación" el estado queda en Facturadas (Todas y
  Pendientes deshabilitadas) y solo aparecen facturadas cuya fecha de facturación está en ese rango; una nota vendida el 20 y facturada
  el 26 aparece con el rango del 26 en modo facturación y no aparece con el rango del 26 en modo venta

### R6 — Filtros persistentes por usuario (riesgo: medio)
- Rol: admin
- Dado: el admin cambió los filtros de VENDEDORES
- Cuando: sale a otra pantalla y vuelve (o cierra sesión, vuelve a entrar y abre VENDEDORES)
- Entonces: los filtros siguen como los dejó; otro admin que entra ve sus propios filtros, no los del primero

### R7 — Detalle de una venta en modal (riesgo: medio)
- Rol: admin
- Dado: una nota facturada en la tabla (y luego una pendiente con productos; y luego, si existe en el rango, una nota cuyas líneas no suman al total de WinFac)
- Cuando: hace clic en la fila
- Entonces: se abre un modal con la empresa, la nota, el cliente, el vendedor y una tabla con IMAGEN, CÓDIGO, COSTO, % SOBRE EL
  COSTO, CANTIDAD (cajas), PRECIO DE VENTA y GANANCIA USD por línea, y el total de ganancia; el % y la ganancia coinciden con
  (precio − costo) de cada línea; en la nota cuyas líneas no suman al total se ve el aviso con la diferencia (el caso no depende de una nota fija: tras corregir D13 puede no existir ninguna)

### R8 — Informe de comisiones del mes (riesgo: alto)
- Rol: admin
- Dado: el informe de comisiones con un mes elegido
- Cuando: lo abre
- Entonces: ve una fila por vendedor (sin PABLO BRAVO, EMPRESA ni vacío) con N° de notas facturadas en ese mes de facturación,
  total vendido, % de comisión y comisión = total vendido × %; solo cuentan notas facturadas; el total general cuadra con la
  suma de las filas

### R9 — Configurar el % de comisión (riesgo: medio)
- Rol: admin
- Dado: el % de comisión está en 0,5% (valor por defecto)
- Cuando: lo cambia (ej. a 1%) y guarda
- Entonces: el informe recalcula todas las comisiones con el nuevo % y el valor se mantiene al recargar la pantalla

### R10 — Exportar el informe a Excel (riesgo: medio)
- Rol: admin
- Dado: el informe de comisiones de un mes en pantalla
- Cuando: pulsa Exportar
- Entonces: se descarga un archivo .xlsx con el mes en el nombre y las mismas filas, columnas y totales que muestra la pantalla

### R11 — Flag apagado (riesgo: alto)
- Rol: admin y vendedor
- Dado: los feature flags del módulo y del drawer en false
- Cuando: usa /precios y el menú
- Entonces: el drawer se comporta como hoy (texto no clickeable) y no existe la opción VENDEDORES

### R12 — Acceso del vendedor a VENDEDORES (riesgo: alto)
- Rol: vendedor
- Dado: un vendedor con sesión iniciada
- Cuando: abre /vendedores
- Entonces: ve la tabla de notas, los filtros y la sección Comisiones; NO ve "Ganancia por periodo"; al hacer clic en una fila
  no se abre ningún detalle

### R13 — APIs restringidas para el vendedor (riesgo: alto)
- Rol: vendedor
- Dado: un vendedor con sesión iniciada
- Cuando: pide /api/vendedores/ganancia o /api/vendedores/notas/<empresa>/<nota>
- Entonces: recibe 403

### R14 — % de comisión en solo lectura para el vendedor (riesgo: medio)
- Rol: vendedor
- Dado: un vendedor en la sección Comisiones
- Cuando: mira el porcentaje de comisión
- Entonces: lo ve como texto (sin campo ni botón Guardar) y un PUT a /api/vendedores/comisiones responde 403

### R15 — Acceso del bodeguero a VENDEDORES (riesgo: alto)
- Rol: bodeguero
- Dado: un bodeguero con sesión iniciada
- Cuando: abre /vendedores
- Entonces: es redirigido a una pantalla de su rol

### R16 — % promedio sobre el costo por vendedor (riesgo: medio)
- Rol: admin (con el flag `vendedores-comisiones-margen` encendido)
- Dado: el informe de comisiones de un mes con el flag encendido y sesión de admin
- Cuando: mira la tabla (o exporta el Excel)
- Entonces: ve junto al nombre del vendedor una columna "% promedio sobre el costo" con el margen del mes de cada vendedor calculado como el
  **promedio simple por línea**: el % de cada línea es (precio − costo) / costo × 100 (la cantidad no pondera), se suman los
  % de todas sus líneas de ambas empresas y se divide por la cantidad de líneas (una sola división al final; el total del mes
  es suma de todas las líneas / cantidad de todas las líneas, no el promedio de los promedios por vendedor). Las líneas con
  costo NULL o ≤ 0,01 (0,01 es el placeholder de costo no cargado; incluye negativos) y las líneas con precio NULL no
  entran ni en la suma ni en el conteo; una línea con precio 0 sí cuenta (aporta −100 %). Un vendedor sin líneas válidas
  muestra "-"; con el flag apagado, o con rol vendedor, la columna no aparece ni viaja en la API.
- Nota: el margen es "sobre las líneas registradas en el sistema" mientras D13 siga abierto (la réplica puede tener líneas que
  no son parte de la venta real).

### R17 — Historial de ventas de un código de producto (riesgo: medio)
- Decision de producto (Pablo, 2026-11-30): el Historial muestra UNA FILA POR VENTA; un cliente que compro varias veces aparece varias veces. No se agrupa por cliente.
- Rol: admin (y vendedor, sin costo ni porcentaje)
- Dado: un código de producto con ventas y el flag `vendedores-historial-codigo` encendido
- Cuando: GET /api/vendedores/historial?codigo=<codigo>&empresaSlug=vida|sanjh|vidadigital
- Entonces: ve el resumen de precios (mínimo, máximo, medio y su estado) y las ventas agrupadas por vendedor (A→Z, el vendedor
  vacío al final como "Sin vendedor"), cada fila con fecha, nota, cliente, precio y cajas; el admin además ve costo y el %
  sobre el costo de cada línea, y el vendedor no los recibe. Con el flag apagado el endpoint responde 404.
- Nota (D13/D14): las líneas se cuentan sin filtrar por tipo de documento ni estado; si D13 o D14 inflan la réplica, el historial
  puede mostrar líneas que no son parte de la venta real. Es un límite conocido y documentado, sin aviso visible en pantalla.

---

### R18 — Historial de código unificado con N° de nota, empresa e imagen (riesgo: medio)
- Decisión de producto (Pablo, 2026-12-03): el Historial junta las ventas de Vida Digital y SANJH. Reemplaza la separación por empresa de R17.
- Rol: admin (y vendedor, sin costo ni porcentaje)
- Dado: un código vendido en una o en las dos empresas, flag nuevo encendido
- Cuando: busca el código en /vendedores y abre su Historial
- Entonces: el buscador ofrece UNA sola opción de Historial por código; hay una tabla por vendedor con las ventas de ambas
  empresas; cada fila muestra "Nota de venta" (número) y "Empresa" (Vida Digital o SANJH); Mínimo/Medio/Máximo se calculan
  sobre las ventas que se muestran, y las exclusiones de clientes de cada empresa se aplican solo a sus propias ventas; se ve
  la imagen del producto junto a los resultados (o "Sin imagen" si no hay). Flag apagado: comportamiento de R17 sin cambios.

---

## Riesgos técnicos (insumo para Fase B)
- **Multiplicación de filas al unir `productos`:** tiene una fila por ingreso y código; unir por `codigo` duplica líneas
  (verificado: una nota de 6 líneas devolvió líneas repetidas al unir). La imagen se obtiene con subconsulta/`DISTINCT ON`
  (una sola fila por código y empresa).
- **Líneas que no están en la nota real:** en 2026, 75 notas de vida y 6 de sanjh tienen `sum(itemdcto.totalrea) > val_rea`. Caso
  verificado con la nota impresa 002499 (JOHN HUARACHI): la nota real tiene HS-30 y HS-30C (total 2.550); la réplica agrega 303,
  BKJ-61 y BJ-96 (181,50). No hay regla en los datos que las separe (probado: cruzar por `id_tdocu` y por `knumdocu`; no generaliza).
  Decisión: la comisión usa `val_rea` (correcto según la nota impresa). El modal muestra las líneas de la réplica y, si su suma no
  cuadra con el total, un aviso visible: "Esta nota tiene líneas en el sistema que no suman al total de WinFac (diferencia USD X):
  la ganancia por línea puede incluir productos que no son parte de la venta". Causa raíz por investigar: BACKLOG D13.
- **Fechas futuras y de facturación anteriores a la venta:** 27 (vida) y 18 (sanjh) facturadas tienen `fechadoc < fechanvt`; el
  informe va por `fechadoc` (Pablo, pregunta 6), la tabla por `fechanvt` por defecto (desde s12 el interruptor "Buscar por" permite elegir `fechadoc`).
- **Dos esquemas idénticos:** consultas a `vida` y `sanjh` unidas con columna empresa; evitar duplicar SQL (Fase A propone).
- **Zona horaria:** "mes en curso", "hoy" y "fecha futura" en hora de Chile (`lib/fechas.ts`), en servidor y cliente.
- **Permisos:** página y APIs nuevas validan rol (patrón `lib/roles.ts`): `/vendedores` para admin y vendedor; ganancia,
  detalle de nota y edición del % solo admin.

## Slices sugeridos (≤200 líneas cada uno, cada uno con su Fase E)
1. **S1 — Drawer:** API de detalle de ventas registradas del producto (mismo filtro que `/api/kardex`) + lista clickeable (R1, R2, R11-drawer).
2. **S2 — Módulo base:** ruta `/vendedores` (admin y vendedor, s14a/s14b), menú, `RUTAS_POR_ROL`, `humoProd`, API de notas con filtros y tabla (R3, R4, R5, R11).
3. **S3 — Filtros persistentes:** tabla `public` de preferencias por usuario + API + restaurar filtros (R6).
4. **S4 — Modal de detalle de venta** (R7).
5. **S5 — Comisiones:** configuración del % (tabla `public`) + informe mensual (R8, R9).
6. **S6 — Exportar .xlsx** (R10).

## Preguntas abiertas
Ninguna. Cualquier caso no cubierto por este PRD es gate humano.

## Zonas de riesgo conocidas

| Archivo / módulo | Riesgo | Qué no tocar sin revisar |
|-----------------|--------|--------------------------|
| `middleware.ts` (matcher y RUTAS_POR_ROL) | Alto | BUGS.md D1/D2: rutas con extensión no pasan por el middleware; cada page/API privada valida rol |
| `components/TopNav.tsx` | Medio | BUGS.md D3: nada dependiente de la hora en el render |
| `lib/fechas.ts` | Medio | Formato fijo en America/Santiago; no depende del ICU |
| `app/api/kardex/route.ts` | Medio | El conteo "ventas registradas" debe seguir igual al detalle |
| `lib/ventas-producto.ts` (S1) | Medio | Fuente unica del conteo "ventas registradas" (/api/kardex) y del detalle (/api/kardex/ventas): no duplicar la consulta en otro lado |
| (se completa durante el desarrollo) | | |
