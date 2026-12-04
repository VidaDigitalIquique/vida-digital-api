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

jest.mock('@/config/feature-flags.json', () => ({
  'vendedores-historial-codigo': true,
  'vendedores-historial-unificado': true,
}));
const FLAG = jest.requireMock('@/config/feature-flags.json') as Record<string, boolean>;

function sesion(rol: string | null) {
  (getServerSession as jest.Mock).mockResolvedValue(rol ? { user: { rol, empresas: [1] } } : null);
}

function req(path: string) {
  return { url: `http://localhost${path}` } as Request;
}

function url(codigo: string, empresaSlug = 'todas') {
  return `/api/vendedores/historial?codigo=${encodeURIComponent(codigo)}&empresaSlug=${empresaSlug}`;
}

type Datos = {
  patVida?: string[];
  patSanjh?: string[];
  vida?: any[];
  sanjh?: any[];
  img?: any[] | Error;
};

/** El mock responde segun el texto del SQL, no segun el orden de las llamadas (Promise.all). */
function datos(d: Datos) {
  sqlMock.mockImplementation(async (strings: TemplateStringsArray) => {
    const t = strings.join('?');
    if (t.includes('kardex_clientes_excluidos')) {
      const pats = t.includes('empresa_id = 1') ? d.patSanjh : d.patVida;
      return (pats ?? []).map(p => ({ patron_nombre: p }));
    }
    if (t.includes('public.productos')) {
      if (d.img instanceof Error) throw d.img;
      return d.img ?? [];
    }
    if (t.includes('FROM sanjh.itemdcto')) return d.sanjh ?? [];
    if (t.includes('FROM vida.itemdcto')) return d.vida ?? [];
    throw new Error(`consulta inesperada: ${t}`);
  });
}

function textos(): string[] {
  return sqlMock.mock.calls.map(c => (c[0] as TemplateStringsArray).join('?'));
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

describe('GET /api/vendedores/historial?empresaSlug=todas', () => {
  beforeAll(async () => {
    GET = (await import('@/app/api/vendedores/historial/route')).GET;
  });

  beforeEach(() => {
    sqlMock.mockReset();
    FLAG['vendedores-historial-codigo'] = true;
    FLAG['vendedores-historial-unificado'] = true;
    sesion('admin');
  });

  it('flag apagado: todas da 400 sin tocar la base y vida no trae claves nuevas', async () => {
    FLAG['vendedores-historial-unificado'] = false;
    expect((await GET(req(url('A-610')))).status).toBe(400);
    expect(sqlMock).not.toHaveBeenCalled();

    datos({ vida: [FILA] });
    const body = await (await GET(req(url('A-610', 'vida')))).json();
    expect(body.empresa).toBe('vida');
    expect('imagen_url' in body).toBe(false);
    expect('empresa' in body.grupos[0].filas[0]).toBe(false);
    expect('empresa_nombre' in body.grupos[0].filas[0]).toBe(false);
  });

  it('forma completa para admin, con empresa por fila y costo/porcentaje', async () => {
    datos({
      vida: [{ ...FILA, nota: '002499' }],
      sanjh: [{ ...FILA, nota: '002500', precio: 20, costo: 10 }],
      img: [{ imagen_url: 'https://img/x.png' }],
    });

    const res = await GET(req(url('A-610')));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.codigo).toBe('A-610');
    expect(body.empresa).toBe('todas');
    expect(body.empresa_nombre).toBe('Vida Digital y SANJH');
    expect(body.ver_costo).toBe(true);
    expect(body.imagen_url).toBe('https://img/x.png');
    expect(body.precios.total_ventas).toBe(2);
    expect(body.precios.clientes_excluidos).toBe(0);
    expect(body.grupos).toHaveLength(1);
    expect(body.grupos[0].filas[0]).toEqual({
      fecha: '2026-11-20',
      nota: '002500',
      empresa: 'sanjh',
      empresa_nombre: 'SANJH',
      cliente: 'ANGELA',
      precio: 20,
      cajas: 2,
      costo: 10,
      porcentaje: 100,
    });
  });

  it('colision de nota: misma nota en vida y sanjh (y repetida dentro de una empresa) no se deduplica', async () => {
    datos({
      vida: [{ ...FILA, nota: '1001' }, { ...FILA, nota: '1001', precio: 15 }],
      sanjh: [{ ...FILA, nota: '1001', precio: 16 }],
    });

    const body = await (await GET(req(url('A-610')))).json();
    const filas = body.grupos[0].filas;
    expect(filas).toHaveLength(3);
    expect(filas.map((f: any) => f.empresa).sort()).toEqual(['sanjh', 'vida', 'vida']);
    expect(body.precios.total_ventas).toBe(3);
  });

  it('s31-bug3: la misma linea guardada dos veces (kdocitem con espacios, knumdocu distinto) cuenta una vez', async () => {
    // SANJH 001833 / 0090: 2 lineas reales, 4 filas en itemdcto
    const L1 = { ...FILA, nota: '001833', precio: 10, cajas: 1 };
    const L2 = { ...FILA, nota: '001833', precio: 30, cajas: 3 };
    datos({
      sanjh: [
        { ...L1, kdocitem: '  1', knumdocu: '002049' },
        { ...L1, kdocitem: '1', knumdocu: '000000002049' },
        { ...L2, kdocitem: '  2', knumdocu: '002049' },
        { ...L2, kdocitem: '2', knumdocu: '000000002049' },
      ],
    });

    const body = await (await GET(req(url('0090')))).json();
    expect(body.grupos[0].filas).toHaveLength(2);
    expect(body.precios.total_ventas).toBe(2);
    expect(body.precios.precio_minimo).toBe(10);
    expect(body.precios.precio_maximo).toBe(30);
    expect(body.precios.precio_medio_status).toBe('solo_dos');
    expect('kdocitem' in body.grupos[0].filas[0]).toBe(false);
  });

  it('s31-bug3: dos lineas reales de la misma nota (kdocitem distinto) se conservan aunque sean iguales', async () => {
    datos({
      vida: [
        { ...FILA, nota: '5', kdocitem: '1' },
        { ...FILA, nota: '5', kdocitem: '2' },
      ],
    });
    const body = await (await GET(req(url('A-610', 'vida')))).json();
    expect(body.grupos[0].filas).toHaveLength(2);
  });

  it('s31-bug3: filas sin kdocitem (null/vacio/ausente) no se deduplican; la misma nota en dos empresas son dos filas', async () => {
    datos({
      vida: [
        { ...FILA, nota: '7', kdocitem: null },
        { ...FILA, nota: '7', kdocitem: '' },
        { ...FILA, nota: '7' },
        { ...FILA, nota: '8', kdocitem: '1' },
      ],
      sanjh: [{ ...FILA, nota: '8', kdocitem: '1' }],
    });
    const body = await (await GET(req(url('A-610')))).json();
    expect(body.grupos[0].filas).toHaveLength(5);
  });

  it('s31-bug3: ambas SELECT piden i.kdocitem', async () => {
    datos({ vida: [FILA], sanjh: [FILA] });
    await GET(req(url('A-610')));
    const lineas = textos().filter(t => t.includes('itemdcto'));
    expect(lineas).toHaveLength(2);
    for (const t of lineas) expect(t).toContain('i.kdocitem');
  });

  it('exclusiones por empresa: el patron de vida no afecta a sanjh; clientes_excluidos suma ambas', async () => {
    datos({
      patVida: ['ACME'],
      patSanjh: ['ZZZ'],
      vida: [{ ...FILA, cliente: 'ACME SA', precio: 5, nota: '1' }, { ...FILA, cliente: 'OTRO', precio: 10, nota: '2' }],
      sanjh: [{ ...FILA, cliente: 'ACME SA', precio: 9, nota: '3' }],
    });

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.precios.precio_minimo).toBe(9);
    expect(body.precios.precio_maximo).toBe(10);
    expect(body.precios.total_ventas).toBe(2);
    expect(body.precios.clientes_excluidos).toBe(2);
    const clientes = body.grupos[0].filas.map((f: any) => `${f.empresa}:${f.cliente}`).sort();
    expect(clientes).toEqual(['sanjh:ACME SA', 'vida:OTRO']);
  });

  it('codigo solo en una empresa: nombre de esa empresa y sin error; sin ventas usa el nombre combinado', async () => {
    datos({ sanjh: [FILA] });
    let body = await (await GET(req(url('A-610')))).json();
    expect(body.empresa_nombre).toBe('SANJH');
    expect(body.grupos[0].filas).toHaveLength(1);

    datos({});
    const res = await GET(req(url('A-610')));
    body = await res.json();
    expect(res.status).toBe(200);
    expect(body.empresa_nombre).toBe('Vida Digital y SANJH');
    expect(body.grupos).toEqual([]);
    expect(body.precios.precio_medio_status).toBe('sin_ventas');
  });

  it('busqueda plegada: upper(btrim(i.codunico)) en ambas empresas y el codigo solo como parametro', async () => {
    datos({ vida: [FILA], sanjh: [FILA] });
    await GET(req(url('ab-1')));

    const lineas = textos().filter(t => t.includes('itemdcto'));
    expect(lineas).toHaveLength(2);
    for (const t of lineas) {
      expect(t).toContain('upper(btrim(i.codunico))');
      expect(t).not.toMatch(/LIKE/i);
    }
    const llamadasLineas = sqlMock.mock.calls.filter(c => (c[0] as TemplateStringsArray).join('?').includes('itemdcto'));
    expect(llamadasLineas.every(c => c[1] === 'ab-1')).toBe(true);
  });

  it('vendedores: mayusculas y espacios forman un grupo; null y vacio van a "Sin vendedor" al final', async () => {
    datos({
      vida: [
        { ...FILA, vendedor: 'PRAVIN', nota: '1', fecha: '2026-11-01' },
        { ...FILA, vendedor: ' pravin ', nota: '2', fecha: '2026-11-02' },
        { ...FILA, vendedor: null, nota: '3' },
      ],
      sanjh: [
        { ...FILA, vendedor: 'Pravin', nota: '4', fecha: '2026-11-03' },
        { ...FILA, vendedor: '', nota: '5' },
        { ...FILA, vendedor: 'ANA', nota: '6' },
      ],
    });

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.grupos.map((g: any) => g.vendedor)).toEqual(['ANA', 'Pravin', 'Sin vendedor']);
    expect(body.grupos[1].filas).toHaveLength(3);
    expect(body.grupos[2].filas).toHaveLength(2);
  });

  it('orden: fecha desc entre empresas, y con empate nota desc y luego empresa asc', async () => {
    datos({
      vida: [
        { ...FILA, nota: '000002', fecha: '2026-11-10' },
        { ...FILA, nota: '000003', fecha: '2026-11-10' },
      ],
      sanjh: [
        { ...FILA, nota: '000002', fecha: '2026-11-10' },
        { ...FILA, nota: '000001', fecha: '2026-11-11' },
      ],
    });

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.grupos[0].filas.map((f: any) => `${f.fecha}/${f.nota}/${f.empresa}`)).toEqual([
      '2026-11-11/000001/sanjh',
      '2026-11-10/000003/vida',
      '2026-11-10/000002/vida',
      '2026-11-10/000002/sanjh',
    ]);
  });

  it('vendedor: nunca recibe costo ni porcentaje', async () => {
    sesion('vendedor');
    datos({ vida: [FILA], sanjh: [FILA] });

    const body = await (await GET(req(url('A-610')))).json();
    expect(body.ver_costo).toBe(false);
    expect(JSON.stringify(body.grupos)).not.toMatch(/costo|porcentaje/i);
  });

  it('imagen: una sola empresa con imagen, ninguna = null, y si la consulta falla sigue 200 con null', async () => {
    datos({ vida: [FILA], img: [{ imagen_url: 'https://img/solo.png' }] });
    expect((await (await GET(req(url('A-610')))).json()).imagen_url).toBe('https://img/solo.png');

    datos({ vida: [FILA], img: [] });
    expect((await (await GET(req(url('A-610')))).json()).imagen_url).toBeNull();

    datos({ vida: [FILA], img: new Error('boom') });
    const res = await GET(req(url('A-610')));
    expect(res.status).toBe(200);
    expect((await res.json()).imagen_url).toBeNull();
  });

  it('imagen: una sola consulta con el ORDER BY esperado (gana la fecha_ingreso mas reciente)', async () => {
    datos({ vida: [FILA] });
    await GET(req(url('A-610')));

    const img = textos().filter(t => t.includes('public.productos'));
    expect(img).toHaveLength(1);
    expect(img[0]).toContain('upper(btrim(codigo))');
    expect(img[0]).toContain('empresa_id IN (1,2)');
    expect(img[0]).toContain('imagen_url IS NOT NULL');
    expect(img[0]).toContain('ORDER BY fecha_ingreso DESC NULLS LAST, id DESC');
    expect(img[0]).toContain('LIMIT 1');
  });

  it('401 sin sesion, 403 bodeguero y 404 con el flag de historial apagado, sin tocar la base', async () => {
    sesion(null);
    expect((await GET(req(url('A-610')))).status).toBe(401);
    sesion('bodeguero');
    expect((await GET(req(url('A-610')))).status).toBe(403);
    sesion('admin');
    FLAG['vendedores-historial-codigo'] = false;
    expect((await GET(req(url('A-610')))).status).toBe(404);
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('500 generico si falla una de las consultas de ventas', async () => {
    sqlMock.mockRejectedValue(new Error('detalle interno'));
    const res = await GET(req(url('A-610')));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: 'Error al consultar historial' });
  });
});
