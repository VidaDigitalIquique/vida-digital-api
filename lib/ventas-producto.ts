import { sql } from "@/lib/db";

export type EmpresaVentas = "vida" | "sanjh";

export interface VentaProducto {
  fecha: string; // 'YYYY-MM-DD' (to_char, sin conversion de zona)
  nota: string;
  cliente: string | null;
  vendedor: string | null;
  cajas: number;
  unidades: number;
  precio: number;
}

/** Uso interno (historial por codigo): VentaProducto + costo. Nunca se expone tal cual. */
export interface LineaProducto extends VentaProducto {
  costo: number;
}

/** Whitelist de esquemas: nunca se interpola el texto del usuario en SQL. */
export function schemaDeEmpresa(empresaSlug: string | null): EmpresaVentas | null {
  if (empresaSlug === "sanjh") return "sanjh";
  if (empresaSlug === "vida" || empresaSlug === "vidadigital") return "vida";
  return null;
}

type PatronRow = { patron_nombre: string };

type VentaRow = {
  precio: unknown;
  cajas: unknown;
  unidades: unknown;
  cliente: string | null;
  vendedor: string | null;
  nota: unknown;
  fecha: string | null;
};

type LineaRow = VentaRow & {
  costo: unknown;
};

async function patronesDe(schema: EmpresaVentas): Promise<string[]> {
  const exclusiones = schema === "sanjh"
    ? await sql`SELECT patron_nombre FROM kardex_clientes_excluidos WHERE empresa_id = 1 AND activo = true`
    : await sql`SELECT patron_nombre FROM kardex_clientes_excluidos WHERE empresa_id = 2 AND activo = true`;
  return (exclusiones as PatronRow[]).map(e => e.patron_nombre);
}

function aLineas(filas: unknown, patrones: string[]): LineaProducto[] {
  return (filas as LineaRow[])
    .filter(r => !patrones.some(p => r.cliente?.toUpperCase().includes(p.toUpperCase())))
    .map(r => ({
      fecha: String(r.fecha ?? ""),
      nota: String(r.nota ?? ""),
      cliente: r.cliente ?? null,
      vendedor: r.vendedor ?? null,
      cajas: Number(r.cajas) || 0,
      unidades: Number(r.unidades) || 0,
      precio: Number(r.precio),
      costo: Number(r.costo) || 0,
    }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.nota.localeCompare(a.nota));
}

/**
 * Unica fuente de verdad de "ventas registradas": el conteo de /api/kardex, las
 * filas del detalle y el historial por codigo salen de aqui, asi no pueden divergir.
 */
export async function lineasDeProducto(
  schema: EmpresaVentas,
  codigo: string
): Promise<{ lineas: LineaProducto[]; patronesExcluidos: number }> {
  const patrones = await patronesDe(schema);

  const filas = schema === "sanjh"
    ? await sql`
        SELECT i.precread AS precio,
               i.cosunita AS costo,
               i.tcancaja AS cajas,
               i.cantsali AS unidades,
               m.cliente,
               m.vendedor,
               m.knumfoli AS nota,
               to_char(m.fechanvt, 'YYYY-MM-DD') AS fecha
        FROM sanjh.itemdcto i
        INNER JOIN sanjh.movidcto m ON i.knumfoli = m.knumfoli
        WHERE m.tipomovi = 'V'
          AND i.precread > 0
          AND i.cantsali > 0
          AND i.codunico = ${codigo}
      `
    : await sql`
        SELECT i.precread AS precio,
               i.cosunita AS costo,
               i.tcancaja AS cajas,
               i.cantsali AS unidades,
               m.cliente,
               m.vendedor,
               m.knumfoli AS nota,
               to_char(m.fechanvt, 'YYYY-MM-DD') AS fecha
        FROM vida.itemdcto i
        INNER JOIN vida.movidcto m ON i.knumfoli = m.knumfoli
        WHERE m.tipomovi = 'V'
          AND i.precread > 0
          AND i.cantsali > 0
          AND i.codunico = ${codigo}
      `;

  return { lineas: aLineas(filas, patrones), patronesExcluidos: patrones.length };
}

// ponytail: proteccion de lectura hasta la limpieza D14 del sync: itemdcto trae la misma linea dos veces
// (kdocitem '  1' y '1', knumdocu distinto). Una fila por (nota, kdocitem sin espacios), gana la sin espacios.
// Filas sin kdocitem no se deduplican.
function sinLineasRepetidas<T extends { nota: unknown; kdocitem?: string | null }>(filas: T[]): T[] {
  const vistas = new Map<string, T>();
  const salida: T[] = [];
  for (const f of filas) {
    const item = f.kdocitem?.trim();
    if (!item) { salida.push(f); continue; }
    const k = `${String(f.nota)}|${item}`;
    const previa = vistas.get(k);
    if (!previa) { vistas.set(k, f); salida.push(f); continue; }
    if (previa.kdocitem !== item && f.kdocitem === item) salida[salida.indexOf(previa)] = f, vistas.set(k, f);
  }
  return salida;
}

/**
 * Igual que lineasDeProducto pero el codigo se compara sin distinguir mayusculas ni
 * espacios (como buscarCodigosExactos): el historial unificado no pierde una empresa
 * si el mismo codigo esta escrito distinto. lineasDeProducto (kardex) no cambia.
 */
export async function lineasDeCodigoPlegado(
  schema: EmpresaVentas,
  codigo: string
): Promise<{ lineas: LineaProducto[]; patronesExcluidos: number }> {
  const patrones = await patronesDe(schema);

  const filas = schema === "sanjh"
    ? await sql`
        SELECT i.precread AS precio,
               i.cosunita AS costo,
               i.tcancaja AS cajas,
               i.cantsali AS unidades,
               m.cliente,
               m.vendedor,
               m.knumfoli AS nota,
               i.kdocitem,
               to_char(m.fechanvt, 'YYYY-MM-DD') AS fecha
        FROM sanjh.itemdcto i
        INNER JOIN sanjh.movidcto m ON i.knumfoli = m.knumfoli
        WHERE m.tipomovi = 'V'
          AND i.precread > 0
          AND i.cantsali > 0
          AND upper(btrim(i.codunico)) = upper(btrim(${codigo}))
      `
    : await sql`
        SELECT i.precread AS precio,
               i.cosunita AS costo,
               i.tcancaja AS cajas,
               i.cantsali AS unidades,
               m.cliente,
               m.vendedor,
               m.knumfoli AS nota,
               i.kdocitem,
               to_char(m.fechanvt, 'YYYY-MM-DD') AS fecha
        FROM vida.itemdcto i
        INNER JOIN vida.movidcto m ON i.knumfoli = m.knumfoli
        WHERE m.tipomovi = 'V'
          AND i.precread > 0
          AND i.cantsali > 0
          AND upper(btrim(i.codunico)) = upper(btrim(${codigo}))
      `;

  return { lineas: aLineas(sinLineasRepetidas(filas as (LineaRow & { kdocitem?: string | null })[]), patrones), patronesExcluidos: patrones.length };
}

/** Mismo JSON y la misma firma que antes del slice s28: el costo NO se expone. */
export async function ventasDeProducto(
  schema: EmpresaVentas,
  codigo: string
): Promise<{ ventas: VentaProducto[]; patronesExcluidos: number }> {
  const { lineas, patronesExcluidos } = await lineasDeProducto(schema, codigo);
  const ventas: VentaProducto[] = lineas.map(l => ({
    fecha: l.fecha,
    nota: l.nota,
    cliente: l.cliente,
    vendedor: l.vendedor,
    cajas: l.cajas,
    unidades: l.unidades,
    precio: l.precio,
  }));
  return { ventas, patronesExcluidos };
}
