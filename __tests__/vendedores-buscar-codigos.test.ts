import { getServerSession } from 'next-auth';
import { buscarCodigosExactos } from '@/lib/vendedores-notas';

const queryMock = jest.fn();
let GET: typeof import('@/app/api/vendedores/buscar/route').GET;

jest.mock('@/lib/db', () => ({
  sql: { query: (...args: unknown[]) => queryMock(...args) },
}));

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));

jest.mock('@/lib/auth', () => ({ authOptions: {} }));

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

jest.mock('@/config/feature-flags.json', () => ({
  'vendedores-buscador': true,
  'vendedores-buscador-codigo': true,
  'vendedores-historial-codigo': true,
}));

const flags = jest.requireMock('@/config/feature-flags.json') as Record<string, boolean>;

function sesion(rol: string | null) {
  (getServerSession as jest.Mock).mockResolvedValue(rol ? { user: { rol } } : null);
}

function req(qs = '') {
  return { url: `http://localhost/api/vendedores/buscar${qs ? `?${qs}` : ''}` } as Request;
}

const NOTA = {
  empresa: 'vida',
  nota: '002578',
  fecha_venta: '2026-11-20',
  cliente: 'ANGELA',
  vendedor: 'PRAVIN',
  total_usd: 825,
  estado: 'facturada',
  visacion: '431033',
  fecha_facturacion: '2026-11-21',
};

describe('buscarCodigosExactos', () => {
  beforeEach(() => {
    queryMock.mockReset();
  });

  it('sugiere el codigo real de vida y sanjh (sin btrim) y mapea el nombre de empresa', async () => {
    queryMock.mockResolvedValueOnce([
      { empresa: 'vida', codigo: 'A-610' },
      { empresa: 'sanjh', codigo: 'A-610' },
    ]);

    const res = await buscarCodigosExactos(' a-610 ');

    expect(res).toEqual([
      { empresa: 'vida', empresa_nombre: 'Vida Digital', codigo: 'A-610' },
      { empresa: 'sanjh', empresa_nombre: 'SANJH', codigo: 'A-610' },
    ]);
  });

  it('SQL: igualdad exacta por upper(btrim()), solo notas de venta, union de esquemas y LIMIT 6', async () => {
    queryMock.mockResolvedValueOnce([]);

    await buscarCodigosExactos('a-610');

    const [text, params] = queryMock.mock.calls[0];
    const sqlText = String(text);

    expect(params).toEqual(['a-610']);
    expect(sqlText).toContain('vida.itemdcto');
    expect(sqlText).toContain('sanjh.itemdcto');
    expect(sqlText).toContain("upper(btrim(i.codunico)) = upper($1)");
    expect(sqlText).toContain("m.tipomovi = 'V'");
    expect(sqlText).toContain('GROUP BY i.codunico');
    expect(sqlText).toContain('UNION ALL');
    expect(sqlText).toContain('LIMIT 6');
    expect(sqlText).not.toMatch(/LIKE/i);
    expect(sqlText).not.toMatch(/lower\(/i);
  });

  it('el texto del usuario viaja solo como parametro (inyeccion)', async () => {
    const ataque = "x'); DROP TABLE vida.itemdcto;--";
    queryMock.mockResolvedValueOnce([]);

    await buscarCodigosExactos(ataque);

    const [text, params] = queryMock.mock.calls[0];
    expect(params).toEqual([ataque]);
    expect(String(text)).not.toContain('DROP');
    expect(String(text)).not.toContain(ataque);
  });

  it('comodines de LIKE, parentesis, punto y guion se tratan como texto literal', async () => {
    queryMock.mockResolvedValueOnce([]);

    await buscarCodigosExactos("1898-8-L2 (x).%_\\");

    const [text, params] = queryMock.mock.calls[0];
    expect(params).toEqual(["1898-8-L2 (x).%_\\"]);
    expect(String(text)).not.toMatch(/LIKE/i);
  });

  it('ignora filas sin codigo y consulta vacio sin tocar la base', async () => {
    queryMock.mockResolvedValueOnce([{ empresa: 'vida', codigo: null }]);
    await expect(buscarCodigosExactos('X')).resolves.toEqual([]);

    queryMock.mockClear();
    await expect(buscarCodigosExactos('   ')).resolves.toEqual([]);
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe('GET /api/vendedores/buscar con sugerencias de codigo', () => {
  beforeAll(async () => {
    GET = (await import('@/app/api/vendedores/buscar/route')).GET;
  });

  beforeEach(() => {
    queryMock.mockReset();
    flags['vendedores-buscador'] = true;
    flags['vendedores-buscador-codigo'] = true;
    flags['vendedores-historial-codigo'] = true;
    sesion('admin');
  });

  it('con ambas flags agrega codigos (notas primero, sugerencias despues)', async () => {
    queryMock
      .mockResolvedValueOnce([NOTA])
      .mockResolvedValueOnce([{ empresa: 'vida', codigo: 'A-610' }]);

    const res = await GET(req('q=a-610'));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.notas).toHaveLength(1);
    expect(body.codigos).toEqual([
      { empresa: 'vida', empresa_nombre: 'Vida Digital', codigo: 'A-610' },
    ]);
    expect(queryMock).toHaveBeenCalledTimes(2);
    expect(String(queryMock.mock.calls[0][0])).toContain('prioridad');
    expect(String(queryMock.mock.calls[1][0])).toContain('upper(btrim(i.codunico))');
  });

  it('con la flag de historial apagada la respuesta es la de hoy (sin codigos, una sola consulta)', async () => {
    flags['vendedores-historial-codigo'] = false;
    queryMock.mockResolvedValueOnce([NOTA]);

    const body = await (await GET(req('q=angela'))).json();

    expect(Object.keys(body)).toEqual(['notas']);
    expect(body.notas).toHaveLength(1);
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(String(queryMock.mock.calls[0][0])).not.toContain('LIMIT 6');
  });

  it('con la flag de busqueda por codigo apagada tampoco hay codigos aunque la de historial este encendida', async () => {
    flags['vendedores-buscador-codigo'] = false;
    queryMock.mockResolvedValueOnce([NOTA]);

    const body = await (await GET(req('q=angela'))).json();

    expect(Object.keys(body)).toEqual(['notas']);
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('q de menos de 2 caracteres responde vacio sin tocar la base', async () => {
    const body = await (await GET(req('q=a'))).json();
    expect(body).toEqual({ notas: [] });
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('mantiene las guardas: 401, 403 y 404 por flag', async () => {
    sesion(null);
    expect((await GET(req('q=abc'))).status).toBe(401);

    sesion('bodeguero');
    expect((await GET(req('q=abc'))).status).toBe(403);

    sesion('admin');
    flags['vendedores-buscador'] = false;
    expect((await GET(req('q=abc'))).status).toBe(404);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('500 generico si falla la sugerencia (sin filtrar el detalle)', async () => {
    queryMock
      .mockResolvedValueOnce([NOTA])
      .mockRejectedValueOnce(new Error('detalle interno de la base'));

    const res = await GET(req('q=a-610'));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: 'Error al consultar notas' });
  });
});

describe('historial unificado en el buscador (flag vendedores-historial-unificado)', () => {
  const VIDA = { empresa: 'vida', codigo: 'AB-1' };
  const SANJH = { empresa: 'sanjh', codigo: 'ab-1 ' };

  async function codigos(filas: unknown[]) {
    queryMock.mockResolvedValueOnce([NOTA]).mockResolvedValueOnce(filas);
    return (await (await GET(req('q=ab-1'))).json()).codigos;
  }

  beforeAll(async () => {
    GET = (await import('@/app/api/vendedores/buscar/route')).GET;
  });

  beforeEach(() => {
    queryMock.mockReset();
    flags['vendedores-buscador'] = true;
    flags['vendedores-buscador-codigo'] = true;
    flags['vendedores-historial-codigo'] = true;
    flags['vendedores-historial-unificado'] = true;
    sesion('admin');
  });

  it('flag ON: el mismo codigo en ambas empresas (otra mayuscula/espacios) sale como una sola opcion todas', async () => {
    expect(await codigos([VIDA, SANJH])).toEqual([
      { empresa: 'todas', empresa_nombre: 'Vida Digital y SANJH', codigo: 'AB-1' },
    ]);
  });

  it('flag ON: codigo solo en sanjh = una opcion con el nombre SANJH', async () => {
    expect(await codigos([SANJH])).toEqual([
      { empresa: 'todas', empresa_nombre: 'SANJH', codigo: 'ab-1 ' },
    ]);
  });

  it('flag ON: dos codigos distintos dan dos opciones', async () => {
    expect(await codigos([VIDA, { empresa: 'sanjh', codigo: 'AB-2' }])).toEqual([
      { empresa: 'todas', empresa_nombre: 'Vida Digital', codigo: 'AB-1' },
      { empresa: 'todas', empresa_nombre: 'SANJH', codigo: 'AB-2' },
    ]);
  });

  it('flag OFF: dos opciones, una por empresa, como hoy', async () => {
    flags['vendedores-historial-unificado'] = false;
    expect(await codigos([VIDA, SANJH])).toEqual([
      { empresa: 'vida', empresa_nombre: 'Vida Digital', codigo: 'AB-1' },
      { empresa: 'sanjh', empresa_nombre: 'SANJH', codigo: 'ab-1 ' },
    ]);
  });
});
