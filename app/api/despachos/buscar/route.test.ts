/** @jest-environment node */
/**
 * s33a — Fase B: contrato HTTP de GET /api/despachos/buscar con flag
 * bodega_despachos_doble OFF (regresion) y ON (busqueda exacta + bloque doble).
 */
import { describe, expect, it, beforeEach } from '@jest/globals';
import { hoyCL } from '@/lib/fechas';

const getServerSession = jest.fn();
const tagMock = jest.fn();
const queryMock = jest.fn();

jest.mock('next-auth', () => ({ getServerSession }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/db', () => {
  const sql: any = (...args: unknown[]) => tagMock(...args);
  sql.query = (...args: unknown[]) => queryMock(...args);
  return { sql };
});
jest.mock('@/config/feature-flags.json', () => ({
  bodega_despachos_doble: false,
}));

const flags = jest.requireMock('@/config/feature-flags.json') as Record<string, boolean>;

const sesion = { user: { nombre: 'P', rol: 'bodeguero', empresas: [1, 2] } };

const FILA_VIEJA = {
  id: 14,
  folio: '002532',
  imagen_url: 'https://img/14.png',
  empresa_id: 2,
  subido_por: 'Bodega 1',
  created_at: '2026-12-11T14:02:00.000Z',
  empresa_nombre: 'VIDA DIGITAL',
};

const filaDespacho = (over: Record<string, unknown> = {}) => ({
  ...FILA_VIEJA,
  empresa_origen: 'auto',
  ...over,
});

type Db = { despachos?: unknown[]; vida?: unknown[]; sanjh?: unknown[] };

function mockDb(db: Db) {
  queryMock.mockImplementation(async (text: string) => {
    if (text.includes('despachos_bodega')) return db.despachos ?? [];
    if (text.includes('vida.movidcto')) return db.vida ?? [];
    if (text.includes('sanjh.movidcto')) return db.sanjh ?? [];
    return [];
  });
}

const textoTag = (call: unknown[]) => {
  const strings = call[0] as unknown;
  return Array.isArray(strings) ? strings.join(' ') : String(strings);
};

function req(qs = '') {
  return new Request(`http://localhost/api/despachos/buscar${qs}`) as any;
}

async function llamar(qs = '') {
  const { GET } = await import('@/app/api/despachos/buscar/route');
  return GET(req(qs));
}

function clavesDe(obj: unknown, acc: string[] = []): string[] {
  if (Array.isArray(obj)) {
    for (const x of obj) clavesDe(x, acc);
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      acc.push(k);
      clavesDe(v, acc);
    }
  }
  return acc;
}

describe('GET /api/despachos/buscar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    flags['bodega_despachos_doble'] = false;
    getServerSession.mockResolvedValue(sesion);
  });

  describe('sin sesion', () => {
    it('9. retorna 401 y no consulta la base', async () => {
      getServerSession.mockResolvedValue(null);
      flags['bodega_despachos_doble'] = true;
      const res = await llamar('?folio=2532');
      expect(res.status).toBe(401);
      expect(tagMock).not.toHaveBeenCalled();
      expect(queryMock).not.toHaveBeenCalled();
    });
  });

  describe('flag OFF', () => {
    it('1. mantiene la consulta actual (ILIKE parcial, LIMIT 10) y responde solo {data}', async () => {
      tagMock.mockResolvedValue([FILA_VIEJA]);
      const res = await llamar('?folio=25');
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(tagMock).toHaveBeenCalledTimes(1);
      const texto = textoTag(tagMock.mock.calls[0] as unknown[]);
      expect(texto).toContain('ILIKE');
      expect(texto).toContain('LIMIT 10');
      expect(texto).toContain('ORDER BY d.created_at DESC');
      expect(texto).not.toContain('empresa_origen');
      expect((tagMock.mock.calls[0] as unknown[]).slice(1)).toContain('%25%');
      expect(queryMock).not.toHaveBeenCalled();
      expect(body).toEqual({ data: [FILA_VIEJA] });
      expect(body.doble).toBeUndefined();
    });

    it('2. folio=25 devuelve coincidencias parciales como hoy', async () => {
      tagMock.mockResolvedValue([FILA_VIEJA]);
      const res = await llamar('?folio=25');
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body.data).toHaveLength(1);
    });

    it('exige folio de al menos 2 caracteres', async () => {
      const res = await llamar('?folio=2');
      expect(res.status).toBe(400);
      expect(tagMock).not.toHaveBeenCalled();
    });

    it('error de base devuelve 500 con el mensaje actual', async () => {
      tagMock.mockRejectedValue(new Error('boom'));
      const res = await llamar('?folio=25');
      expect(res.status).toBe(500);
      expect((await res.json()).error).toBe('boom');
    });
  });

  describe('flag ON', () => {
    beforeEach(() => {
      flags['bodega_despachos_doble'] = true;
    });

    it('3. 2532 encuentra despacho 002532 y venta 002532 (y al reves)', async () => {
      mockDb({
        despachos: [filaDespacho()],
        vida: [{ folio: '002532', fecha: '2026-12-10', cliente: 'DILIP MAYANI' }],
      });
      const resA = await llamar('?folio=2532');
      expect(resA.status).toBe(200);
      const bodyA = await resA.json();
      expect(bodyA.doble.vida).toMatchObject({
        empresa_id: 2,
        empresa_nombre: 'VIDA DIGITAL',
        venta: { folio: '002532', fecha: '2026-12-10', cliente: 'DILIP MAYANI' },
      });
      expect(bodyA.doble.vida.despachos).toHaveLength(1);
      expect(bodyA.doble.vida.despachos[0]).toMatchObject({ id: 14, folio: '002532', empresa_origen: 'auto' });

      const llamadasVida = queryMock.mock.calls.find((c) => String(c[0]).includes('vida.movidcto'))!;
      expect(llamadasVida[1]).toEqual([hoyCL(), '2532']);
      const llamadaDespachos = queryMock.mock.calls.find((c) => String(c[0]).includes('despachos_bodega'))!;
      expect(llamadaDespachos[1]).toEqual(['2532']);

      jest.clearAllMocks();
      getServerSession.mockResolvedValue(sesion);
      mockDb({
        despachos: [filaDespacho({ folio: '2532' })],
        vida: [{ folio: '2532', fecha: '2026-12-10', cliente: 'DILIP MAYANI' }],
      });
      const resB = await llamar('?folio=002532');
      expect(resB.status).toBe(200);
      const llamadaB = queryMock.mock.calls.find((c) => String(c[0]).includes('despachos_bodega'))!;
      expect(llamadaB[1]).toEqual(['2532']);
      expect((await resB.json()).doble.vida.despachos).toHaveLength(1);
    });

    it('4. 25 no devuelve la nota 2532 (sin coincidencia parcial)', async () => {
      mockDb({ despachos: [], vida: [], sanjh: [] });
      const res = await llamar('?folio=25');
      expect(res.status).toBe(200);
      const body = await res.json();
      const llamada = queryMock.mock.calls.find((c) => String(c[0]).includes('despachos_bodega'))!;
      expect(String(llamada[0])).not.toContain('ILIKE');
      expect(String(llamada[0])).toContain("ltrim(btrim(d.folio), '0') = $1");
      expect(llamada[1]).toEqual(['25']);
      expect(body.doble.vida.venta).toBeNull();
      expect(body.doble.vida.despachos).toEqual([]);
      expect(body.doble.sanjh.venta).toBeNull();
      expect(body.doble.sanjh.despachos).toEqual([]);
      expect(body.doble.por_confirmar).toEqual([]);
    });

    it('5. recorta espacios alrededor del folio', async () => {
      mockDb({ despachos: [filaDespacho()], vida: [] });
      const res = await llamar(`?folio=${encodeURIComponent(' 002532 ')}`);
      expect(res.status).toBe(200);
      const llamada = queryMock.mock.calls.find((c) => String(c[0]).includes('despachos_bodega'))!;
      expect(llamada[1]).toEqual(['2532']);
    });

    it.each(['0', '000'])('6. folio "%s" devuelve 400 sin consultar', async (folio) => {
      const res = await llamar(`?folio=${folio}`);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('El número de nota debe tener solo dígitos');
      expect(queryMock).not.toHaveBeenCalled();
      expect(tagMock).not.toHaveBeenCalled();
    });

    it.each(['2532a', '25-32', "2532' OR 1=1--"])(
      '7. folio "%s" devuelve 400 sin consultar ni interpolar',
      async (folio) => {
        const res = await llamar(`?folio=${encodeURIComponent(folio)}`);
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('El número de nota debe tener solo dígitos');
        expect(queryMock).not.toHaveBeenCalled();
        expect(tagMock).not.toHaveBeenCalled();
      }
    );

    it('8. sin folio devuelve 400', async () => {
      const res = await llamar('');
      expect(res.status).toBe(400);
      expect(queryMock).not.toHaveBeenCalled();
    });

    it('10. consulta de venta elige la mayor fechanvt y corta fechanvt <= hoy', async () => {
      mockDb({
        vida: [{ folio: '002532', fecha: '2026-12-10', cliente: 'DILIP' }],
        sanjh: [{ folio: '002532', fecha: '2026-12-09', cliente: 'OTRO' }],
      });
      const res = await llamar('?folio=2532');
      const body = await res.json();
      const llamadaVida = queryMock.mock.calls.find((c) => String(c[0]).includes('vida.movidcto'))!;
      const texto = String(llamadaVida[0]);
      expect(texto).toContain('fechanvt <= $1::date');
      expect(texto).toContain('ORDER BY m.fechanvt DESC');
      expect(texto).toContain('LIMIT 1');
      expect(llamadaVida[1]).toEqual([hoyCL(), '2532']);
      expect(body.doble.vida.venta).toEqual({ folio: '002532', fecha: '2026-12-10', cliente: 'DILIP' });
      expect(body.doble.sanjh.venta).toEqual({ folio: '002532', fecha: '2026-12-09', cliente: 'OTRO' });
    });

    it('11. filtra venta/traspaso: tipomovi V y tdocu 203/551/554/301', async () => {
      mockDb({ sanjh: [{ folio: '002532', fecha: '2026-12-09', cliente: 'TRASPASO' }] });
      const res = await llamar('?folio=2532');
      const body = await res.json();
      for (const esquema of ['vida', 'sanjh']) {
        const llamada = queryMock.mock.calls.find((c) => String(c[0]).includes(`${esquema}.movidcto`))!;
        const texto = String(llamada[0]);
        expect(texto).toContain("m.tipomovi = 'V'");
        expect(texto).toContain("m.id_tdocu IN ('203','551','554','301')");
      }
      expect(body.doble.sanjh.venta).not.toBeNull();
      expect(body.doble.vida.venta).toBeNull();
    });

    it('12. varias fotos de la misma empresa: mas reciente primero y orden en SQL', async () => {
      mockDb({
        despachos: [
          filaDespacho({ id: 20, created_at: '2026-12-12T10:00:00.000Z' }),
          filaDespacho({ id: 14, created_at: '2026-12-11T14:02:00.000Z' }),
        ],
      });
      const res = await llamar('?folio=2532');
      const body = await res.json();
      const llamada = queryMock.mock.calls.find((c) => String(c[0]).includes('despachos_bodega'))!;
      const texto = String(llamada[0]);
      expect(texto).toContain('ORDER BY d.created_at DESC, d.id DESC');
      expect(texto).toContain('LIMIT 10');
      expect(body.doble.vida.despachos.map((d: any) => d.id)).toEqual([20, 14]);
      expect(body.data).toHaveLength(2);
      expect(body.data[0]).toMatchObject({ id: 20, folio: '002532', empresa_nombre: 'VIDA DIGITAL' });
      expect(body.data[0].empresa_origen).toBeUndefined();
    });

    it('13. empresa_origen NULL va a por_confirmar y no se atribuye a ninguna empresa', async () => {
      mockDb({
        despachos: [
          filaDespacho({ id: 30, empresa_id: 2, empresa_origen: null }),
          filaDespacho({ id: 31, empresa_id: 1, empresa_origen: 'manual', folio: '002532' }),
        ],
      });
      const res = await llamar('?folio=2532');
      const body = await res.json();
      expect(body.doble.por_confirmar).toHaveLength(1);
      expect(body.doble.por_confirmar[0]).toMatchObject({ id: 30, empresa_origen: null });
      expect(body.doble.vida.despachos).toEqual([]);
      expect(body.doble.sanjh.despachos.map((d: any) => d.id)).toEqual([31]);
    });

    it('14. la respuesta no expone precios, costos ni totales', async () => {
      mockDb({
        despachos: [filaDespacho()],
        vida: [{ folio: '002532', fecha: '2026-12-10', cliente: 'DILIP' }],
      });
      const res = await llamar('?folio=2532');
      const body = await res.json();
      const claves = clavesDe(body);
      for (const prohibida of ['total_usd', 'val_rea', 'costo', 'precio']) {
        expect(claves).not.toContain(prohibida);
      }
    });

    it('15. error de base devuelve 500 generico sin exponer el mensaje', async () => {
      queryMock.mockRejectedValue(new Error('detalle interno de sql'));
      const res = await llamar('?folio=2532');
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: 'Error al buscar despachos' });
    });
  });
});
