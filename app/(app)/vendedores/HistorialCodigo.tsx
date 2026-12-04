'use client';

import { useEffect, useRef, useState } from 'react';
import { fechaDiaCL } from '@/lib/fechas';
import { formatUSD } from '@/lib/utils';
import { ImageWithFallback } from '@/components/ImageWithFallback';

type Empresa = 'vida' | 'sanjh' | 'todas';

interface FilaHistorial {
  fecha: string;
  nota: string;
  empresa?: 'vida' | 'sanjh';
  empresa_nombre?: string;
  cliente: string | null;
  precio: number;
  cajas: number;
  costo?: number;
  porcentaje?: number | null;
}

interface GrupoHistorial {
  vendedor: string;
  filas: FilaHistorial[];
}

interface PreciosHistorial {
  precio_minimo: number | null;
  precio_medio: number | null;
  precio_maximo: number | null;
  precio_medio_status: 'sin_ventas' | 'sin_variacion' | 'solo_dos' | 'empate' | 'ok';
  total_ventas: number;
  clientes_excluidos: number;
}

interface RespuestaHistorial {
  codigo: string;
  empresa: Empresa;
  empresa_nombre: string;
  ver_costo: boolean;
  imagen_url?: string | null;
  precios: PreciosHistorial;
  grupos: GrupoHistorial[];
}

interface Props {
  empresa: Empresa;
  codigo: string;
  onVolver: () => void;
}

const EXPLICACION_MEDIO: Record<string, string> = {
  sin_variacion: 'Todas las ventas tienen el mismo precio.',
  solo_dos: 'Hay solo dos precios distintos.',
  empate: 'Dos precios empatan al centro.',
};

const TITULO_PORCENTAJE = '% de ganancia sobre el costo';
const BOTON = 'min-h-12 min-w-12 rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700';
// Encabezado con el fondo del thead; sin nowrap para que los titulos largos
// ("Cantidad de cajas") partan en dos lineas. Sin sticky: el bloque ya no
// tiene scroll propio, asi que el thead no puede quedarse fijo al scrollear.
// En movil (390 px) el bloque deja ~319 px utiles: text-xs + px-1.5 en las
// celdas numericas dejan las 4 columnas completas con ~50 px de margen; desde
// sm vuelve el aire de px-3/text-sm. Cliente (px-2) tiene piso de 6rem (96 px):
// sin el, la columna encogia a ~60 px y partia nombres a mitad de palabra
// ("AMBAR GERONIM/O", QA-S28-07). overflow-wrap:anywhere deja que solo se
// partan las palabras mas largas que el piso. Los encabezados numericos llevan
// min-w-[3rem] (48 px) para no caer en 3 lineas. Minimos moviles: 96 + ~52
// ("$15.00") + ~57 ("24.56 %") + ~62 ("Cantidad") = ~267 px < 319 px, asi que
// la tabla auto encoge sola y no hace falta table-fixed (que recortaria los
// valores nowrap al ignorar el contenido).
// s31-3: apellidos de hasta 14 mayusculas (UTTAMCHANDANI) se partian porque
// Cliente caia al piso de 6rem. Desde 380 px el piso sube a 8.5rem (136 px:
// ~120 de texto + px-2); 136 + ~174 de numericas = ~310 < ~319 utiles. Bajo
// 380 px (~304 utiles) no cabria, asi que alli sigue el piso de 6rem.
// Medicion real (Chrome, admin, 'todas', 390 px): con el piso de 8.5rem el
// wrapper quedaba 9 px corto (scrollWidth - clientWidth = 9) y cortaba
// "Cantidad de cajas". Con 'todas' el grupo gana 8 px por lado bajo sm
// (-mx-2 sm:mx-0): +16 px utiles, sin tocar el piso ni las numericas.
const TH_BASE = 'bg-zinc-50 py-2 font-medium text-zinc-500 dark:bg-zinc-900';
const TH = `${TH_BASE} px-2 text-left sm:px-3`;
const TH_NUM = `${TH_BASE} min-w-[3rem] px-1.5 text-right sm:px-3`;
const TD_CLIENTE = 'min-w-[6rem] min-[380px]:min-w-[8.5rem] break-words [overflow-wrap:anywhere] px-2 py-2 sm:min-w-[8rem] sm:px-3';
const TD_NUM = 'whitespace-nowrap px-1.5 py-2 text-right tabular-nums sm:px-3';

// Solo con 'todas': bajo sm nota y empresa van como 2.ª linea de la celda Cliente
// (4 columnas como hoy, sin cortar valores); desde sm son columnas propias.
const OCULTA_MOVIL = 'hidden sm:table-cell';

const cajas = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const porcentaje = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(2)} %`);
const dinero = (v: number | null) => (v == null ? '—' : formatUSD(v));

function Tile({ etiqueta, valor, nota }: { etiqueta: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
      <p className="text-xs text-zinc-500">{etiqueta}</p>
      <p className="text-2xl font-bold">{valor}</p>
      {nota && <p className="mt-1 text-xs text-zinc-500">{nota}</p>}
    </div>
  );
}

/** Historial de ventas de un codigo de producto, agrupado por vendedor. */
export function HistorialCodigo({ empresa, codigo, onVolver }: Props) {
  const [datos, setDatos] = useState<RespuestaHistorial | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  const pedido = useRef(0);

  useEffect(() => {
    const id = ++pedido.current;
    setCargando(true);
    setError(false);
    const params = new URLSearchParams({ codigo, empresaSlug: empresa });
    fetch(`/api/vendedores/historial?${params}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((json: RespuestaHistorial) => {
        if (id !== pedido.current) return;
        setDatos(json);
        setCargando(false);
      })
      .catch(() => {
        if (id !== pedido.current) return;
        setError(true);
        setCargando(false);
      });
  }, [empresa, codigo, intento]);

  const vacio = datos !== null && datos.grupos.length === 0;
  const todas = empresa === 'todas';
  const explicacionMedio = datos && datos.precios.precio_medio_status !== 'ok'
    ? EXPLICACION_MEDIO[datos.precios.precio_medio_status]
    : undefined;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Historial de código</h2>
          <p className="text-sm text-zinc-500">
            <span className="font-mono font-medium">{codigo}</span>
            {datos && <span> · {datos.empresa_nombre}</span>}
          </p>
        </div>
        <button type="button" onClick={onVolver} className={BOTON}>
          Volver a la tabla de notas
        </button>
      </div>

      {cargando && <p className="py-8 text-center text-zinc-400">Cargando...</p>}

      {!cargando && error && (
        <div className="space-y-3">
          <p className="text-sm text-red-600 dark:text-red-400">No se pudo cargar el historial</p>
          <button type="button" onClick={() => setIntento((i) => i + 1)} className={BOTON}>
            Reintentar
          </button>
        </div>
      )}

      {!cargando && !error && vacio && (
        <p className="py-8 text-center text-zinc-400">Sin ventas registradas para este código.</p>
      )}

      {!cargando && !error && datos && !vacio && (
        <>
          <div className={todas ? 'flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-6' : undefined}>
            {todas && (
              <div className="relative h-32 w-32 shrink-0 lg:h-48 lg:w-48">
                <ImageWithFallback
                  src={datos.imagen_url}
                  codigo={codigo}
                  empresaSlug="vida"
                  alt={`Imagen del producto ${codigo}`}
                  fill
                  className="rounded-md border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            )}
            <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
              <Tile etiqueta="Mínimo" valor={dinero(datos.precios.precio_minimo)} />
              <Tile etiqueta="Medio" valor={dinero(datos.precios.precio_medio)} nota={explicacionMedio} />
              <Tile etiqueta="Máximo" valor={dinero(datos.precios.precio_maximo)} />
            </div>
          </div>

          {/* 3 columnas dan ~379 px por bloque y no caben las 4 columnas: 2 en md y xl. */}
          <div data-testid="grupos-historial" className={`grid gap-6 ${todas ? '-mx-2 sm:mx-0' : 'md:grid-cols-2'}`}>
            {datos.grupos.map((grupo) => (
              <section
                key={grupo.vendedor}
                className="min-w-0 rounded-md border border-zinc-200 dark:border-zinc-800"
              >
                <h3 className="px-3 py-2 font-semibold">{grupo.vendedor}</h3>
                {/* Sin scroll vertical ni altura maxima: todas las filas se ven
                    y la pagina hace el scroll. overflow-x-auto queda solo como
                    red horizontal de seguridad. */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr>
                        <th scope="col" className={TH}>Cliente</th>
                        {todas && (
                          <>
                            <th scope="col" className={`${TH} ${OCULTA_MOVIL}`}>Nota de venta</th>
                            <th scope="col" className={`${TH} ${OCULTA_MOVIL}`}>Empresa</th>
                          </>
                        )}
                        <th scope="col" className={TH_NUM}>Precio de venta</th>
                        {datos.ver_costo && (
                          <th
                            scope="col"
                            className={TH_NUM}
                            title={TITULO_PORCENTAJE}
                            aria-label={TITULO_PORCENTAJE}
                          >
                            % sobre el costo
                          </th>
                        )}
                        <th scope="col" className={TH_NUM}>Cantidad de cajas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grupo.filas.map((f, i) => (
                        <tr
                          key={`${f.empresa ?? empresa}-${f.nota}-${i}`}
                          data-testid="fila-historial"
                          title={`Nota ${f.nota} · ${fechaDiaCL(f.fecha)}`}
                          className="border-t border-zinc-100 dark:border-zinc-800"
                        >
                          <td className={TD_CLIENTE}>
                            {f.cliente ?? '—'}
                            {todas && (
                              <span className="flex flex-wrap gap-x-2 text-xs text-zinc-500 sm:hidden">
                                <span className="whitespace-nowrap font-mono">{f.nota}</span>
                                <span className="whitespace-nowrap">{f.empresa_nombre}</span>
                              </span>
                            )}
                          </td>
                          {todas && (
                            <>
                              <td className={`${OCULTA_MOVIL} whitespace-nowrap px-3 py-2 font-mono`}>{f.nota}</td>
                              <td className={`${OCULTA_MOVIL} whitespace-nowrap px-3 py-2`}>{f.empresa_nombre}</td>
                            </>
                          )}
                          <td className={TD_NUM}>{formatUSD(f.precio)}</td>
                          {datos.ver_costo && (
                            <td className={TD_NUM}>{porcentaje(f.porcentaje)}</td>
                          )}
                          <td className={TD_NUM}>{cajas(f.cajas)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
