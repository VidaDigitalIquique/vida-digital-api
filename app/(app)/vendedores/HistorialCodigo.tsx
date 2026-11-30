'use client';

import { useEffect, useRef, useState } from 'react';
import { fechaDiaCL } from '@/lib/fechas';
import { formatUSD } from '@/lib/utils';

type Empresa = 'vida' | 'sanjh';

interface FilaHistorial {
  fecha: string;
  nota: string;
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
const TH = 'whitespace-nowrap px-3 py-2 text-left font-medium text-zinc-500';
const TD = 'whitespace-nowrap px-3 py-2';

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
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Tile etiqueta="Mínimo" valor={dinero(datos.precios.precio_minimo)} />
            <Tile etiqueta="Medio" valor={dinero(datos.precios.precio_medio)} nota={explicacionMedio} />
            <Tile etiqueta="Máximo" valor={dinero(datos.precios.precio_maximo)} />
          </div>

          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {datos.grupos.map((grupo) => (
              <section key={grupo.vendedor} className="rounded-md border border-zinc-200 dark:border-zinc-800">
                <h3 className="px-3 py-2 font-semibold">{grupo.vendedor}</h3>
                <table className="w-full text-sm">
                  <thead className="bg-zinc-50 dark:bg-zinc-900">
                    <tr>
                      <th scope="col" className={TH}>Cliente</th>
                      <th scope="col" className={`${TH} text-right`}>Precio de venta</th>
                      {datos.ver_costo && (
                        <th
                          scope="col"
                          className={`${TH} text-right`}
                          title={TITULO_PORCENTAJE}
                          aria-label={TITULO_PORCENTAJE}
                        >
                          % sobre el costo
                        </th>
                      )}
                      <th scope="col" className={`${TH} text-right`}>Cantidad de cajas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grupo.filas.map((f, i) => (
                      <tr
                        key={`${f.nota}-${i}`}
                        title={`Nota ${f.nota} · ${fechaDiaCL(f.fecha)}`}
                        className="border-t border-zinc-100 dark:border-zinc-800"
                      >
                        <td className={TD}>{f.cliente ?? '—'}</td>
                        <td className={`${TD} text-right`}>{formatUSD(f.precio)}</td>
                        {datos.ver_costo && (
                          <td className={`${TD} text-right`}>{porcentaje(f.porcentaje)}</td>
                        )}
                        <td className={`${TD} text-right`}>{cajas(f.cajas)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
