import { getServerSession } from 'next-auth';

const sqlMock = jest.fn();
let GET: typeof import('@/app/api/vendedores/historial/route').GET;

jest.mock('@/lib/db', () => ({
  sql: (...args: any[]) => sqlMock(...args),
}));

jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: any, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

jest.mock('@/lib/auth', () => ({
  authOptions: {},
}));

jest.mock('@/config/feature-flags.json', () => ({ 'vendedores-historial-codigo': true }));
const FLAG = jest.requireMock('@/config/feature-flags.json') as Record<string, boolean>;

function sesion(rol: string | null) {
  (getServerSession as jest.Mock).mockResolvedValue(rol ? { user: { rol, empresas: [1] } } : null);
}

function req(path: string) {
  return { url: `http://localhost${path}` } as Request;
}

function url(codigo: string, empresaSlug = 'vida') {
  return `/api/vendedores/historial?codigo=${encodeURIComponent(codigo)}&empresaSlug=${empresaSlug}`;
}

function mockQueries(patrones: any[], filas: any[]) {
  sqlMock.mockResolvedValueOnce(patrones).mockResolvedValueOnce(filas);
}

const FILA = {
  precio: 14,
  costo: 11,
  cajas: 2,
  unidades: 4,
  cliente: 'ANGELA',
  vendedor: 'PRAVIN',
  nota: '002578',
  fecha: '2026-11-20',
};

describe('GET /api/vendedores/historial', () => {
  beforeAll(async () => {
    GET = (await import('@/app/api/vendedores/historial/route')).GET;
  });

  beforeEach(() => {
    sqlMock.mockReset();
    FLAG['vendedores-historial-codigo'] = true;
    sesion('admin');
  });

  it('401 sin sesion y no toca la base', async () => {
    sesion(null);
    const res = await GET(req(url('A-610')));
    expect(res.status).toBe(401);
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('403 para bodeguero y supervisor, sin tocar la base', async () => {
    for (const rol of ['bodeguero', 'supervisor']) {
      sesion(rol);
      expect((await GET(req(url('A-610')))).status).toBe(403);
    }
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('404 con el flag apagado (admin y vendedor), sin tocar la base', async () => {
    FLAG['vendedores-historial-codigo'] = false;
    for (const rol of ['admin', 'vendedor']) {
      sesion(rol);
      const res = await GET(req(url('A-610')));
      expect(res.status).toBe(404);
      await expect(res.json()).resolves.toEqual({ error: 'No encontrado' });
    }
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('el 403 del bodeguero gana al flag apagado', async () => {
    FLAG['vendedores-historial-codigo'] = false;
    sesion('bodeguero');
    expect((await GET(req(url('A-610')))).status).toBe(403);
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('400 con codigo vacio, solo espacios, sin codigo o con empresa invalida', async () => {
    expect((await GET(req('/api/vendedores/historial?empresaSlug=vida'))).status).toBe(400);
    expect((await GET(req(url('   ')))).status).toBe(400);
    expect((await GET(req(url('A-610', '')))).status).toBe(400);
    expect((await GET(req(url('A-610', 'vida;DROP SCHEMA public')))).status).toBe(400);
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('admin: forma completa con costo y porcentaje sobre costo', async () => {
    mockQueries([], [
      { ...FILA, precio: 14, costo: 11 },
      { ...FILA, precio: 20, costo: 10, nota: '002577', cliente: null, vendedor: 'LUCIA' },
    ]);

    const res = await GET(req(url('A-610')));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.codigo).toBe('A-610');
    expect(body.empresa).toBe('vida');
    expect(body.empresa_nombre).toBe('Vida Digital');
    expect(body.ver_costo).toBe(true);
    expect(body.precios).toEqual({
      precio_minimo: 14,
      precio_maximo: 20,
      precio_medio: null,
      precio_medio_status: 'solo_dos',
      total_ventas: 2,
      clientes_excluidos: 0,
    });

    expect(body.grupos.map((g: any) => g.vendedor)).toEqual(['LUCIA', 'PRAVIN']);
    const pravin = body.grupos[1].filas[0];
    expect(pravin).toEqual({
      fecha: '2026-11-20',
      nota: '002578',
      cliente: 'ANGELA',
      precio: 14,
      cajas: 2,
      costo: 11,
      porcentaje: pravin.porcentaje,
    });
    expect(pravin.porcentaje).toBeCloseTo(27.2727, 3);
    expect(body.grupos[0].filas[0].cliente).toBeNull();
  });

  it('vendedor: ver_costo false y ningun costo/porcentaje en el JSON', async () => {
    sesion('vendedor');
    mockQueries([], [FILA]);

    const res = await GET(req(url('A-610')));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ver_costo).toBe(false);
    expect(JSON.stringify(body.grupos)).not.toMatch(/costo|porcentaje/i);
    expect(body.grupos[0].filas[0]).toEqual({
      fecha: '2026-11-20',
      nota: '002578',
      cliente: 'ANGELA',
      precio: 14,
      cajas: 2,
    });
  });

  it('costo 0 o negativo: porcentaje null (nunca Infinity)', async () => {
    mockQueries([], [
      { ...FILA, costo: 0 },
      { ...FILA, costo: -5, nota: '002577' },
    ]);

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.grupos[0].filas.map((f: any) => f.porcentaje)).toEqual([null, null]);
  });

  it('agrupa por vendedor A-Z y deja "Sin vendedor" al final, juntando null y vacio', async () => {
    mockQueries([], [
      { ...FILA, vendedor: 'ZULMA', nota: '000001' },
      { ...FILA, vendedor: null, nota: '000002' },
      { ...FILA, vendedor: 'ANA', nota: '000003' },
      { ...FILA, vendedor: '', nota: '000004' },
      { ...FILA, vendedor: '  ', nota: '000005' },
    ]);

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.grupos.map((g: any) => g.vendedor)).toEqual(['ANA', 'ZULMA', 'Sin vendedor']);
    expect(body.grupos[2].filas).toHaveLength(3);
  });

  it('dentro de cada grupo ordena fecha DESC y desempata por nota DESC', async () => {
    mockQueries([], [
      { ...FILA, nota: '000001', fecha: '2026-01-01' },
      { ...FILA, nota: '000002', fecha: '2026-11-09' },
      { ...FILA, nota: '000004', fecha: '2026-11-10' },
      { ...FILA, nota: '000003', fecha: '2026-11-10' },
    ]);

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.grupos[0].filas.map((f: any) => `${f.fecha}/${f.nota}`)).toEqual([
      '2026-11-10/000004',
      '2026-11-10/000003',
      '2026-11-09/000002',
      '2026-01-01/000001',
    ]);
  });

  it('sin ventas: precios sin_ventas, grupos vacio', async () => {
    mockQueries([], []);

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.precios).toEqual({
      precio_minimo: null,
      precio_maximo: null,
      precio_medio: null,
      precio_medio_status: 'sin_ventas',
      total_ventas: 0,
      clientes_excluidos: 0,
    });
    expect(body.grupos).toEqual([]);
  });

  it('cuenta las ventas D13/D14 sin filtrarlas (a diferencia del modulo de notas)', async () => {
    mockQueries([], [
      { ...FILA, nota: '000010' },
      { ...FILA, nota: '000011' },
    ]);

    const body = await (await GET(req(url('A-610')))).json();
    const text = String(sqlMock.mock.calls[1][0]);

    expect(body.precios.total_ventas).toBe(2);
    expect(text).not.toContain('id_tdocu');
    expect(text).not.toContain('pestadot');
  });

  it('el codigo viaja solo como $1 (SQL exacto, sin LIKE ni interpolacion)', async () => {
    const ataque = "A-610' OR 1=1--";
    mockQueries([], [FILA]);

    await GET(req(url(ataque)));

    const text = String(sqlMock.mock.calls[1][0]);
    expect(sqlMock.mock.calls[1][1]).toBe(ataque);
    expect(text).not.toContain(ataque);
    expect(text).not.toContain('OR 1=1');
    expect(text).not.toMatch(/LIKE/i);
    expect(text).toContain('i.codunico = ');
    expect(text).toContain('FROM vida.itemdcto');
  });

  it('usa el esquema sanjh y su nombre de empresa', async () => {
    mockQueries([], [FILA]);

    const body = await (await GET(req(url('A-610', 'sanjh')))).json();
    expect(body.empresa).toBe('sanjh');
    expect(body.empresa_nombre).toBe('SANJH');
    expect(String(sqlMock.mock.calls[1][0])).toContain('FROM sanjh.itemdcto');
  });

  it('500 generico si la base falla (sin filtrar el detalle)', async () => {
    sqlMock.mockRejectedValueOnce(new Error('detalle interno de la base'));

    const res = await GET(req(url('A-610')));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: 'Error al consultar historial' });
  });
});
