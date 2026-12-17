import { sql } from '@/lib/db';

export const EMPRESA_ID_DESPACHO = { vida: 2, sanjh: 1 } as const;
export type EsquemaEmpresa = keyof typeof EMPRESA_ID_DESPACHO;

// trim + quitar ceros a la izquierda para comparar con ltrim(knumfoli,'0')
export function normalizarFolioDespacho(folio: string): string {
  return String(folio ?? '').trim().replace(/^0+/, '');
}

// acepta unknown; deja strings trim, no vacios, upper, sin duplicados
export function normalizarCodigosDespacho(codigos: unknown): string[] {
  if (!Array.isArray(codigos)) return [];
  const out = new Set<string>();
  for (const c of codigos) {
    if (typeof c !== 'string' && typeof c !== 'number') continue;
    const v = String(c).trim().toUpperCase();
    if (v) out.add(v);
  }
  return Array.from(out);
}

// null si folio/codigos vacios, empate o cero coincidencias
export async function determinarEmpresaDespacho(
  folio: string,
  codigos: string[],
): Promise<{ esquema: EsquemaEmpresa; empresaId: number } | null> {
  const folioNorm = normalizarFolioDespacho(folio);
  const codigosNorm = normalizarCodigosDespacho(codigos);
  if (!folioNorm || codigosNorm.length === 0) return null;

  const rows = await sql`
    SELECT 'vida' AS esquema,
           count(DISTINCT upper(btrim(i.codunico)))::int AS coincidencias
    FROM vida.itemdcto i
    WHERE ltrim(btrim(i.knumfoli::text), '0') = ${folioNorm}
      AND upper(btrim(i.codunico)) = ANY(${codigosNorm})
    UNION ALL
    SELECT 'sanjh' AS esquema,
           count(DISTINCT upper(btrim(i.codunico)))::int AS coincidencias
    FROM sanjh.itemdcto i
    WHERE ltrim(btrim(i.knumfoli::text), '0') = ${folioNorm}
      AND upper(btrim(i.codunico)) = ANY(${codigosNorm})
  `;

  const conteo: Record<EsquemaEmpresa, number> = { vida: 0, sanjh: 0 };
  const filas = (rows as Array<{ esquema?: unknown; coincidencias?: unknown }>) ?? [];
  for (const row of filas) {
    const esquema = row?.esquema;
    if (esquema === 'vida' || esquema === 'sanjh') {
      conteo[esquema] = Number(row.coincidencias) || 0;
    }
  }
  if (conteo.vida > 0 && conteo.vida > conteo.sanjh) {
    return { esquema: 'vida', empresaId: EMPRESA_ID_DESPACHO.vida };
  }
  if (conteo.sanjh > 0 && conteo.sanjh > conteo.vida) {
    return { esquema: 'sanjh', empresaId: EMPRESA_ID_DESPACHO.sanjh };
  }
  return null;
}
