# BUGS.md — Registro de bugs resueltos

---

## [2026-07-02] — Modal editar catálogo muestra todo el inventario en vez de productos filtrados

**Síntoma:** Al hacer clic en "Editar" un catálogo, el modal mostraba todos los productos del inventario. Sin embargo, la página pública del mismo catálogo mostraba correctamente solo los productos filtrados.

**Causa raíz:** `parseKeywords` en `app/api/catalogos/public/[slug]/route.ts` hacía fallback a split-por-espacio cuando el string de filtro no contenía coma. Esto fragmentaba frases multi-palabra como `"Hervidor de Agua"` en tokens sueltos `["Hervidor", "de", "Agua"]`. El token `"de"` actuaba como wildcard porque matchea prácticamente cualquier producto en español. La página pública usaba una función distinta (`parseCSVField` en `page.tsx`) que solo split por coma — por eso funcionaba bien.

**Fix:** Eliminado el fallback a espacio en `parseKeywords`. Ahora solo split por coma, alineado con `parseCSVField`. Agregada normalización de espacios internos (`replace(/\s+/g, ' ')`) para manejar whitespace extra.

**Archivos modificados:**
- `app/api/catalogos/public/[slug]/route.ts` (1 línea)
- `app/api/catalogos/public/[slug]/route.test.ts` (3 tests actualizados)

**Verificación:**
- Script `_verify_fix.ts` simuló ambos code paths (endpoint API con `parseKeywords` fixeado vs página pública con `parseCSVField`) contra la BD real para el catálogo ID 329.
- Ambos devolvieron exactamente los mismos 21 productos.
- Exclusiones (`NAVIDAD`, `(ANIL)`) confirmadas: 0 productos colados.

**Catálogos afectados:** Solo ID 329 (`catalogo-hervidores-con-precios-55345`). Auditoría de los 33 catálogos con filtros activos confirmó que ningún otro tenía múltiples tokens sin coma en `palabras_incluir`.

---

## [2026-07-02] — Tests con mocks insuficientes para `getLatestIngresoRealCodigos` (bug preexistente)

**Síntoma:** `catalogos-filtros.test.ts` y `catalogo-solo-nuevo-fix.test.ts` tenían tests verdes que no detectaban el error real. Descubierto durante Fase C del slice de precio individual (la query extra de `catalogo_precio_override` expuso que los mocks existentes no cubrían todas las queries de `getLatestIngresoRealCodigos`).

**Causa raíz:** `getLatestIngresoRealCodigos` hace 3 queries SQL (anio → folio → codigo) para `topN = 1`, pero los mocks de los tests con `solo_nuevo = true` solo proveían 2 valores para esas 3 queries. El mock `[{ anio: '26', folio: '000001' }]` con ambos campos en una fila hacía que `latestYear[0].anio` funcionara, pero el mock siguiente `[{ codigo: 'A3' }]` se consumía en la query de folio (devolviendo `folio = undefined`), y la query de codigo real quedaba sin mock → `TypeError: codigoRows is not iterable`. Confirmado vía `git stash` + `jest` contra el commit limpio `d272b5a`: ambos tests fallaban antes de este slice.

**Fix:** Reescritos los mocks con entradas separadas para cada query de `getLatestIngresoRealCodigos` (anio, folio, codigo), más la query de `catalogo_precio_override` agregada en este slice. Agregado `solo_nuevo_top_n: 1` a `CATALOGO_BASE` en ambos fixtures.

**Archivos modificados:**
- `__tests__/catalogos-filtros.test.ts`
- `__tests__/catalogo-solo-nuevo-fix.test.ts`
- `__tests__/api/catalogos-categoria.test.ts` (+1 mock para query de overrides)

---

## [2026-07-02] — Guardar con input de precio en "0" dispara error 400 del servidor

**Síntoma:** Al editar un catálogo, borrar el valor de un precio individual carácter por carácter y hacer click en "Guardar" cuando el campo mostraba `0` (estado intermedio antes de vaciarse completamente), el PUT fallaba con error 400. El servidor rechazaba `precio: 0` porque la validación requiere `precio > 0`.

**Causa raíz:** `handleOverrideChange` en `client_page.tsx` solo borraba el override del estado si el valor era `NaN` o string vacío. `parseFloat("0")` retorna `0` — no es `NaN` ni string vacío — así que `0` se persistía en `editOverrides` y se enviaba al PUT como `{codigo: "XXX", precio: 0}`.

**Fix:** Agregado `num <= 0` a la condición de borrado (1 línea en `handleOverrideChange`). `0` y negativos ahora se tratan igual que valor vacío: se elimina el override del estado y no se envía al servidor.

**Archivos modificados:**
- `app/(app)/catalogo/admin/client_page.tsx` (1 línea)
- `__tests__/catalogo-edit-modal.test.tsx` (T9 agregado)

**Verificación:** T9 reproduce el escenario (escribir "0" → guardar → verificar que el código NO aparece en `precio_overrides`). Suite completa 15/15 verde.


---

## [2026-11-11] — D1: el rol bodeguero entra a /catalogo/admin y puede usar las APIs de catalogos

- Tipo: A (visual / permisos de pantalla) + control de acceso en API
- Causa raiz: `middleware.ts` excluye del matcher todo lo que empieza con `catalogo` (para que los catalogos publicos `/catalogo/[slug]` abran sin login), asi que `/catalogo/admin` y `/catalogo/clientes` no pasan por RUTAS_POR_ROL. `app/(app)/catalogo/admin/page.tsx` solo exigia sesion. Ademas las APIs privadas de catalogos (`/api/catalogos` GET/POST, `/api/catalogos/[id]` GET/PUT/DELETE, `/api/catalogos/cliente` GET/POST) validaban sesion y empresa pero no rol: un bodeguero podia crear/borrar catalogos llamando la API directo.
- Fix aplicado: `lib/roles.ts` (`ROLES_CATALOGO` = admin, vendedor; `puedeGestionarCatalogos`). La page de admin redirige a /login sin sesion y a /dashboard con rol no permitido (el middleware lleva al bodeguero a /bodega). Los 7 handlers responden 403 "Rol no autorizado" tras el chequeo de sesion. Tests: lib/roles.test.ts, page.test.tsx y route.test.ts de las 3 rutas (bodeguero 403 sin tocar la base; admin/vendedor siguen; sin sesion 401). Middleware sin cambios.
- Verificacion: jest sin suites nuevas en falla vs 0d997ec (43 preexistentes en ambos); tsc y lint sin errores nuevos en archivos tocados; Fase E bug-d1b PASA 5/5; el Director reprodujo en navegador: bodeguero /catalogo/admin -> /bodega, POST/GET /api/catalogos y GET /api/catalogos/cliente -> 403.
- Zona fragil: cualquier pantalla privada nueva bajo `/catalogo` NO pasa por el middleware: debe validar el rol en la page y en sus APIs (usar `lib/roles.ts`). No ampliar la exclusion `catalogo` del matcher sin revisar esto.
- Commit: el de "fix: D1 bodeguero entra a /catalogo/admin" (ver git log)
---

## [2026-11-11] — D2: /manifest.json e iconos de public/ redirigian al login (PWA no instalable, error "Manifest: Line 1" en consola)

- Tipo: A (visual / consola) por configuracion de rutas
- Causa raiz: el `config.matcher` de `middleware.ts` solo excluia `favicon.ico`; `/manifest.json`, `/icon-192.png` y `/icon-512.png` pasaban por `withAuth`: sin sesion 307 a /api/auth/signin, con sesion redirect a la primera ruta del rol (no estan en RUTAS_POR_ROL). El navegador recibia HTML en vez del manifest.
- Fix aplicado: el matcher excluye ademas cualquier pathname que termine en una extension de archivo estatico (png, jpg, jpeg, gif, svg, webp, ico, json, txt, xml, webmanifest, js, map). `MATCHER_PATTERN` exportado y `__tests__/middleware-matcher.test.ts` (21 tests, incluye que el literal de `config.matcher` sea identico).
- Verificacion: Fase E bug-d2 PASA 5/5; Director: sin sesion manifest/iconos 200, privadas 307 al login, /robots.txt 404; con bodeguero /prenotas/1.json y /seguimientos/1/2.json terminan en /bodega.
- Zona fragil: una URL que termina en esas extensiones NO pasa por el middleware (sin control de rol). Toda pagina privada con segmento dinamico (hoy `/prenotas/[id]` y `/seguimientos/[empresa]/[folio]`) debe validar sesion y rol en la propia page; el layout `(app)` solo exige sesion. No crear rutas de app con esas extensiones.
- Commit: el de "fix: D2 manifest e iconos redirigian al login" (ver git log)
---

## [2026-11-11] — D3 y D4: errores de hidratacion React #425/#418/#423 (y #329) en casi todas las pantallas

- Tipo: A (hidratacion) dependiente de zona horaria (en produccion: servidor Vercel en UTC, usuarios en Chile)
- Causa raiz: client components que tambien se renderizan en el servidor calculaban texto con la hora del proceso durante el render: (1) `components/TopNav.tsx` `getSaludo()` con `new Date().getHours()` (todas las pantallas); (2) fechas formateadas con la zona del proceso en `DashboardClient`, `ImportarClient`, `CajaConfigClient` (`toLocaleString`, ademas Node y Chrome difieren en el espacio antes de "a. m.") y `PettycashClient` (`toISOString` sobre fechas locales en today/fin de mes/`daysInRange`). React descartaba la hidratacion de toda la raiz.
- D4 (#329 "Unknown root exit status"): misma falla; en build de produccion React a veces la reporta como #329 en vez de #425/#418/#423. Reproducido en build de produccion local de 0d997ec con el servidor desfasado (9 pantallas con #329) y desaparecido con el fix (0 en 45 pantallas x 3 roles).
- Fix aplicado: saludo calculado solo en el cliente tras montar (`lib/saludo.ts`); `lib/fechas.ts` con formateo fijo en America/Santiago armado a mano (independiente del ICU de cada motor) y `daysInRange` con aritmetica UTC (`pettycash-utils.ts`). Ademas corrige que `today()` de caja chica proponia la fecha de manana despues de las 21:00 hora Chile.
- Verificacion: tests de hidratacion (renderToString + hydrateRoot con horas distintas), de fechas en 3 zonas horarias y de dias; barrido Playwright del Director con el servidor en Asia/Tokyo (dev y build de produccion): 26/26 admin, 15/15 vendedor, 4/4 bodeguero sin errores; Fase E bug-d3 PASA 5/5.
- Zona fragil: NO formatear fechas/horas ni usar `new Date()` / `Date.now()` durante el render de un client component; usar `lib/fechas.ts` (hora de Chile fija) o calcular en `useEffect`. Prueba rapida: levantar el entorno de pruebas con `TZ=Asia/Tokyo` y correr `_dt-vida-digital\hidratacion-barrido.cjs`.
- Commits: "fix: D3 saludo de TopNav ..." y "fix: D3b fechas en hora de Chile ..." (ver git log)
---

## [2026-11-11] — D5: con rol bodeguero la app llamaba a APIs de alertas que no le corresponden (401/403 en consola)

- Tipo: A (consola) / permisos en cliente
- Causa raiz: `contexts/AlertasContext.tsx` (`AlertasProvider`, montado en `AppShell` para todos los roles) llamaba en `useEffect` a `/api/deseados/alertas`, `/api/alertas-stock` (admin/supervisor/vendedor) y `/api/seguimientos/alertas` (admin/vendedor) sin mirar el rol.
- Fix aplicado: el provider lee la sesion con `useSession` y solo llama a cada API si la sesion esta autenticada y el rol esta en la misma lista que valida esa API; con sesion cargando o sin rol no llama.
- Verificacion: __tests__/alertas-context-rol.test.tsx (bodeguero 0 llamadas, admin/vendedor 3, loading->admin); Fase E bug-d5 PASA 3/3; Director: red del navegador con bodeguero sin llamadas a alertas.
- Zona fragil: si cambian los roles de una API de alertas, actualizar ROLES_ALERTAS / ROLES_SEGUIMIENTOS en AlertasContext.tsx. `AlertasProvider` debe seguir dentro de `SessionProvider` (useSession).
- Commit: el de "fix: D5 alertas por rol" (ver git log)

## B-20261127 - Plantillas con barra invertida antes de ${...} (drawer de productos, usuarios, despachos)  [RESUELTO 2026-11-27 s20]
- Causa raiz: barra invertida antes de `${` en plantillas de texto: JS no interpola. 10 sitios: ProductDrawer (URL del PUT en guardar precios y marcar como visto; botones hoy deshabilitados por DISABLED_V2, sin efecto visible), admin/usuarios (3 className sin colores) y despachos (2 toasts, ancho de la barra de progreso, clase de fila).
- Fix: quitar la barra invertida en esos 10 sitios. Guardia permanente `__tests__/sin-escapes-literales.test.ts` (falla si reaparece en app/, components/ o lib/).
## [2026-12-04] — "Registrar interaccion" en /seguimientos/[empresa]/[folio] crea entradas sin contenido
- Tipo: A (validacion faltante, UI + API)
- Causa raiz: ni `SeguimientoDetalleClient` (crear/editar), ni el POST de `app/api/seguimientos/[id]/interacciones/route.ts`, ni el PATCH de `.../[intId]/route.ts` exigian contenido: Observacion y Proximo contacto vacios se guardaban como NULL/NULL.
- Fix aplicado: se exige al menos uno (observacion con algo mas que espacios, o fecha). API: 400 `Ingresa una observación o una fecha de próximo contacto` en POST y PATCH. UI: `toast.error` con el mismo mensaje en crear y editar, sin llamar a la API.
- Verificacion: `interaccion-vacia.test.ts` (API, 4 casos vacios x POST/PATCH + 3 validos) y `SeguimientoDetalleClient.test.tsx` (UI, 3 casos de bloqueo + 1 valido), fallaban antes del fix; jest 154/154, vitest 81/81, tsc y build OK.
- Zona fragil: el mensaje y la regla estan duplicados en 3 sitios (UI `MSG_VACIA`, POST, PATCH); si cambia la regla, cambiar los tres. Eliminar contenido de una interaccion existente ahora solo es posible borrandola.
- Commit: ver git log

## [2026-12-04] — /vendedores, Comisiones: "Guardar" no da ninguna senal de exito
- Tipo: A (feedback faltante, UI)
- Causa raiz: `guardar()` en `app/(app)/vendedores/ComisionesPanel.tsx` solo manejaba el error del PUT (`setAvisoPct`); en exito no avisaba, y si el % no cambiaba la pantalla quedaba identica.
- Fix aplicado: `toast.success('Comisión guardada')` (sonner, el mismo de caja-mayor; `<Toaster>` ya esta montado en `app/layout.tsx`) tras el PUT OK. El aviso de error no cambia.
- Verificacion: 2 tests nuevos en `__tests__/vendedores-comisiones-panel.test.tsx` (exito avisa, fallo no avisa); el de exito fallaba antes del fix.
- Zona fragil: el test mockea `sonner`; si el panel cambia de mecanismo de aviso, actualizar el mock.
- Commit: ver git log

## [2026-12-04] — Historial de codigo unificado: filas repetidas (s31-bug3)
- Tipo: A (datos duplicados en la replica, lectura)
- Causa raiz: `itemdcto` guarda la misma linea de venta dos veces (mismo knumfoli y kdocitem salvo espacios a la izquierda, '  1' y '1', con knumdocu escrito distinto: '002049' / '000000002049'). `lineasDeCodigoPlegado` devolvia todas las filas. Caso SANJH 001833 / codigo 0090: 2 lineas reales, 4 filas.
- Fix aplicado: `lineasDeCodigoPlegado` pide `i.kdocitem` y deja una fila por (nota, kdocitem sin espacios), prefiriendo la variante sin espacios. Sin kdocitem no se deduplica; cada empresa se consulta aparte; el JSON no cambia. `lineasDeProducto` (kardex) no cambia.
- Verificacion: 4 tests nuevos en `__tests__/vendedores-historial-unificado-api.test.ts` (caso 001833 4 -> 2 con min/max/medio, lineas reales iguales se conservan, sin kdocitem, SELECT); 2 fallaban antes del fix.
- Zona fragil: es proteccion de lectura; retirar `sinLineasRepetidas` cuando la limpieza D14 del sync elimine los duplicados en origen.
- Commit: ver git log

## [2026-12-17] — Detalle de nota resuelta en Seguimientos muestra "Nota no encontrada." (rel-seg1)
- Tipo: A (datos no mostrados, cliente pide filtro incorrecto)
- Causa raiz: `SeguimientoDetalleClient.tsx` (`fetchDetalle`) pedia `/api/seguimientos?empresa=..&knumfoli=..&limit=1` sin `estado`; `app/api/seguimientos/route.ts` usa `estado ?? 'activo'` y filtra las notas cuyo seguimiento tiene `estado='resuelto'`, asi que la respuesta llegaba con `data: []` y la pantalla mostraba "Nota no encontrada.".
- Fix aplicado: el detalle agrega `estado=todos` a la peticion. El valor por defecto de la API no cambia (la lista `/seguimientos` lo necesita). Unico otro llamador de la API es `SeguimientosClient.tsx`, que siempre envia `estado` (filtro de la lista).
- Verificacion: test nuevo en `SeguimientoDetalleClient.test.tsx` (nota resuelta con `estado` distinto de `todos` devuelve vacio) fallaba antes del fix y pasa despues; 5/5 en el archivo; `npx tsc --noEmit` sin errores.
- Zona fragil: si se cambia el filtro por defecto de `GET /api/seguimientos`, revisar tambien la peticion del detalle; el detalle debe pedir `estado=todos` para abrir notas resueltas.
- Commit: ver git log


## [2026-12-24] — App caida: Neon gratis agoto sus 100 horas de computo (rel-sync1)
- Tipo: A (servicio caido, HTTP 402 en la base) / costo de infraestructura
- Sintoma: desde el 23-dic la app responde con HTTP 402 de Neon (cuota de computo agotada). La base de produccion nunca se dormia.
- Causa raiz: `sync-neon/sync_tray.pyw` hacia polling a produccion cada 30 s (`POLL_INTERVAL = 30`) consultando `public.sync_requests`. Neon suspende el computo tras 5 min sin actividad, pero cada consulta lo mantiene despierto otros 5 min: con polling cada 30 s la base nunca llegaba a dormir. Decision del PO: la sincronizacion WinFac corre una vez al dia por el Programador de tareas (23:00), sin polling ni sync bajo demanda desde la app.
- Fix aplicado: `sync_tray.pyw` termina sin conectarse a la base si `SYNC_POLLING_ENABLED` no es `1` (y si se activa, `POLL_INTERVAL = 600`); guardia diaria de 20 h en `sync_winfac_neon.py` con `ultima_ejecucion.txt` y `--forzar`; boton "Actualizar productos" en `/admin/importar` ya no llama a `trigger-sync` y solo usa `sync-from-winfac`; `POST /api/admin/trigger-sync` responde `410` sin tocar la base; `sync-neon/INSTRUCCIONES.md` actualizado.
- Verificacion: `sync-neon/test_sync_guardia_diaria.py` (6 tests, fallaban antes del fix; rojo->verde) y `python -m unittest discover -s sync-neon -p "test_*.py" -v` 64 OK (1 skip preexistente). Jest de `__tests__/trigger-sync.test.ts` y `__tests__/importar-actualizar-productos.test.tsx` con mocks (sin base); `npx tsc --noEmit` OK.
- Zona fragil: no reactivar `SYNC_POLLING_ENABLED=1` ni volver a llamar a `trigger-sync` desde la UI sin aceptar que la base de Neon deja de dormir. Si se borra `ultima_ejecucion.txt` o se corre con `--forzar`, la guardia diaria no aplica en esa corrida.
- Commit: ver git log
