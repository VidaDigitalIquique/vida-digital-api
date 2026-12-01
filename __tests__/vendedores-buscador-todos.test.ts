/**
 * s10i-1 — Fase B: buscador de TODOS los movimientos (flag vendedores-buscador-todos).
 * R1 congelamiento con flag OFF; R2 sin filtros de venta; R3 empresa/texto/limite; R8 dinero congelado.
 */
import {
  buscarNotas,
  construirConsultaBusqueda,
  consultaVendedores,
  reglasBuscador,
  reglasModulo,
} from '@/lib/vendedores-notas';

const queryMock = jest.fn();
jest.mock('@/lib/db', () => ({
  sql: { query: (...args: unknown[]) => queryMock(...args) },
}));

const HOY = '2026-12-01';

const FILA = {
  empresa: 'vida',
  nota: '000703',
  fecha_venta: '2025-11-04',
  cliente: 'PRAVIN',
  vendedor: 'PRAVIN',
  total_usd: 60,
  estado: 'facturada',
  visacion: '066011',
  fecha_facturacion: '2025-11-04',
};

const FILA_301 = { ...FILA, tipo: '301' };
const FILA_PABLO = {
  ...FILA,
  nota: '000804',
  vendedor: 'PABLO BRAVO',
  total_usd: 56.5,
  tipo: '301',
};

beforeEach(() => {
  queryMock.mockReset();
  queryMock.mockResolvedValue([]);
});

describe('R1 — flag OFF byte-identico', () => {
  it('params y SQL actuales; JSON sin la clave tipo', async () => {
    const off = construirConsultaBusqueda('703', HOY);
    expect(off.params).toEqual([HOY, '703', '703', 8]);
    expect(off.text).toContain("m.tipomovi='V'");
    expect(off.text).toContain('LIMIT $4');
    expect(off.text).not.toContain('AS tipo');

    queryMock.mockResolvedValue([FILA]);
    const { notas } = await buscarNotas('703', HOY);
    expect(notas[0]).toEqual({
      empresa: 'vida',
      empresa_nombre: 'Vida Digital',
      fecha_venta: '2025-11-04',
      nota: '000703',
      cliente: 'PRAVIN',
      vendedor: 'PRAVIN',
      total_usd: 60,
      estado: 'facturada',
      visacion: '066011',
      fecha_facturacion: '2025-11-04',
    });
    expect(notas[0]).not.toHaveProperty('tipo');
  });

  it('pasar false explicito no cambia nada (compatibilidad de llamadas)', async () => {
    expect(construirConsultaBusqueda('703', HOY, 8, false)).toEqual(
      construirConsultaBusqueda('703', HOY)
    );
    queryMock.mockResolvedValue([FILA]);
    const conFalse = await buscarNotas('703', HOY, false, false);
    const sinArg = await buscarNotas('703', HOY);
    expect(conFalse).toEqual(sinArg);
  });
});

describe('R2 — flag ON no excluye 301 ni PABLO BRAVO', () => {
  it('SQL sin reglas de venta/vendedor y devuelve ambas filas con tipo', async () => {
    queryMock.mockResolvedValue([FILA_301, FILA_PABLO]);
    const { notas } = await buscarNotas('70', HOY, false, true);

    const [text, params] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual([HOY, '70', '70', 8]);
    expect(String(text)).not.toContain("m.tipomovi='V'");
    expect(String(text)).not.toContain('m.id_tdocu IN');
    expect(String(text)).not.toContain("NOT IN ('PABLO BRAVO','EMPRESA')");
    // Regla de estado de venta del WHERE (no la columna estado del SELECT).
    expect(String(text)).not.toContain("AND ((m.pestadot='3'");
    expect(String(text)).not.toContain('EXISTS (SELECT 1 FROM');
    expect(String(text)).toContain('m.id_tdocu::text AS tipo');
    expect(String(text)).toContain('m.fechanvt <= $1::date');

    expect(notas.map((n) => n.nota)).toEqual(['000703', '000804']);
    expect(notas.map((n) => n.tipo)).toEqual(['301', '301']);
    expect(notas[1].vendedor).toBe('PABLO BRAVO');
  });
});

describe('R3 — empresa, texto y limite se conservan', () => {
  it('consulta ambos esquemas, patrones de nota/cliente y LIMIT 8, sin fechas ni vendedor de tabla', async () => {
    const { text, params } = construirConsultaBusqueda('703', HOY, 8, false, true);

    expect(String(text)).toContain('vida.movidcto');
    expect(String(text)).toContain('sanjh.movidcto');
    expect(String(text)).toContain("ltrim(m.knumfoli::text,'0') LIKE ($2::text || '%')");
    expect(String(text)).toContain("LIKE ('%' || $3::text || '%')");
    expect(String(text)).toContain('LIMIT $4');
    expect(String(text)).not.toMatch(/\$2::date/);
    expect(String(text)).not.toMatch(/\$3::date/);
    expect(String(text)).not.toContain('btrim(upper(m.vendedor)) =');
    expect(params).toEqual([HOY, '703', '703', 8]);
  });

  it('modo codigo conserva el LATERAL, el ORDER BY prioridad y 5 params', () => {
    const { text, params } = construirConsultaBusqueda('A-610', HOY, 8, true, true);

    expect(String(text)).toContain('itemdcto');
    expect(String(text)).toContain('codunico');
    expect(String(text)).toContain('ORDER BY n.prioridad');
    expect(String(text)).toContain('AS tipo');
    expect(params).toEqual([HOY, null, 'a-610', '%A-610%', 8]);
  });

  it('reglasBuscador solo corta por fecha de venta ($1 = hoy)', () => {
    expect(reglasBuscador('vida')).toBe('m.fechanvt <= $1::date');
    expect(reglasBuscador('sanjh')).toBe('m.fechanvt <= $1::date');
  });
});

describe('R8 — el dinero sigue congelado', () => {
  it('reglasModulo conserva sus filtros actuales', () => {
    expect(reglasModulo('vida')).toBe(`m.tipomovi='V'
    AND m.id_tdocu IN ('203','551','554')
    AND m.fechanvt <= $1::date
    AND btrim(COALESCE(m.vendedor,'')) <> ''
    AND btrim(upper(COALESCE(m.vendedor,''))) NOT IN ('PABLO BRAVO','EMPRESA')
    AND ((m.pestadot='3' AND btrim(COALESCE(m.visaadua,'')) <> '')
      OR (m.pestadot='1' AND btrim(COALESCE(m.visaadua,'')) = ''))
    AND EXISTS (SELECT 1 FROM vida.itemdcto i WHERE i.knumfoli = m.knumfoli)`);
  });

  it('consultaVendedores conserva sus filtros actuales', () => {
    expect(consultaVendedores('sanjh')).toBe(`SELECT DISTINCT btrim(m.vendedor) AS vendedor
FROM sanjh.movidcto m
WHERE m.tipomovi='V'
  AND m.id_tdocu IN ('203','551','554')
  AND m.fechanvt <= $1::date
  AND btrim(COALESCE(m.vendedor,'')) <> ''
  AND btrim(upper(COALESCE(m.vendedor,''))) NOT IN ('PABLO BRAVO','EMPRESA')
ORDER BY 1`);
  });
});
