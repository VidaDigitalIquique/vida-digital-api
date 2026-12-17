import { sql } from '@/lib/db';

export type EsquemaDoble = 'vida' | 'sanjh';

export const EMPRESAS_DOBLE: Record<EsquemaDoble, { empresa_id: number; empresa_nombre: string }> = {
  vida: { empresa_id: 2, empresa_nombre: 'VIDA DIGITAL' },
  sanjh: { empresa_id: 1, empresa_nombre: 'SANJH' },
};

export const ERROR_FOLIO_INVALIDO = 'El número de nota debe tener solo dígitos';

export interface DespachoDoble {
  id: number;
  folio: string;
  imagen_url: string | null;
  empresa_id: number;
  subido_por: string | null;
  created_at: string;
  empresa_nombre: string | null;
  empresa_origen: 'auto' | 'manual' | null;
}

export interface VentaDoble {
  folio: string;
  fecha: string;
  cliente: string;
}

type DespachoSalida = Omit<DespachoDoble, 'empresa_nombre'>;

/** Valida folio solo dígitos y devuelve la clave sin ceros iniciales (2532 = 002532). */
export function normalizarFolio(valor: unknown): { clave: string } | { error: string } {
  const texto = String(valor ?? '').trim();
  const clave = /^\d+$/.test(texto) ? texto.replace(/^0+/, '') : '';
  if (!clave) return { error: ERROR_FOLIO_INVALIDO };
  return { clave };
}

const CONSULTA_DESPACHOS = `
  SELECT d.id, d.folio, d.imagen_url, d.empresa_id, d.subido_por, d.created_at,
         e.nombre AS empresa_nombre, d.empresa_origen
  FROM public.despachos_bodega d
  LEFT JOIN public.empresas e ON e.id = d.empresa_id
  WHERE ltrim(btrim(d.folio), '0') = $1
  ORDER BY d.created_at DESC, d.id DESC
  LIMIT 10
`;

export async function buscarDespachosPorClave(clave: string): Promise<DespachoDoble[]> {
  return (await sql.query(CONSULTA_DESPACHOS, [clave])) as DespachoDoble[];
}

// Filtro minimo "venta/traspaso" de WinFac: 203/551/554 venta, 301 traspaso (traspasos usan tipomovi 'V').
const FILTRO_VENTA = `m.tipomovi = 'V' AND m.id_tdocu IN ('203','551','554','301')`;

/** Nota de venta/traspaso mas reciente por numero (sin ceros iniciales) en el esquema dado. */
export async function buscarVenta(esquema: EsquemaDoble, clave: string, hoy: string): Promise<VentaDoble | null> {
  const schema = esquema === 'vida' ? 'vida' : esquema === 'sanjh' ? 'sanjh' : null;
  if (!schema) return null;
  const texto = `
    SELECT m.knumfoli::text AS folio, to_char(m.fechanvt, 'YYYY-MM-DD') AS fecha,
           COALESCE(m.cliente, '') AS cliente
    FROM ${schema}.movidcto m
    WHERE ${FILTRO_VENTA}
      AND m.fechanvt <= $1::date
      AND ltrim(btrim(m.knumfoli::text), '0') = $2
    ORDER BY m.fechanvt DESC, m.knumfoli DESC, m.id_tdocu DESC
    LIMIT 1
  `;
  const r = ((await sql.query(texto, [hoy, clave])) as Record<string, unknown>[])[0];
  if (!r) return null;
  return { folio: String(r.folio ?? ''), fecha: String(r.fecha ?? ''), cliente: String(r.cliente ?? '') };
}

const aSalida = (d: DespachoDoble): DespachoSalida => ({
  id: d.id, folio: d.folio, imagen_url: d.imagen_url, created_at: d.created_at,
  subido_por: d.subido_por, empresa_id: d.empresa_id, empresa_origen: d.empresa_origen ?? null,
});

/** Filas con empresa_origen NULL van a `por_confirmar` (empresa_id no es confiable); confirmadas a su empresa_id. */
export function armarDoble(despachos: DespachoDoble[], ventas: Record<EsquemaDoble, VentaDoble | null>) {
  const porConfirmar: DespachoSalida[] = [];
  const vida: DespachoSalida[] = [];
  const sanjh: DespachoSalida[] = [];
  for (const d of despachos) {
    if (d.empresa_origen == null) porConfirmar.push(aSalida(d));
    else if (d.empresa_id === EMPRESAS_DOBLE.vida.empresa_id) vida.push(aSalida(d));
    else if (d.empresa_id === EMPRESAS_DOBLE.sanjh.empresa_id) sanjh.push(aSalida(d));
  }
  return {
    vida: { ...EMPRESAS_DOBLE.vida, venta: ventas.vida, despachos: vida },
    sanjh: { ...EMPRESAS_DOBLE.sanjh, venta: ventas.sanjh, despachos: sanjh },
    por_confirmar: porConfirmar,
  };
}
