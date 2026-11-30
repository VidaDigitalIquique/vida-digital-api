import { resumenPrecios } from '@/lib/precios-ventas';
import { lineasDeProducto, ventasDeProducto } from '@/lib/ventas-producto';

const sqlMock = jest.fn();

jest.mock('@/lib/db', () => ({
  sql: (...args: any[]) => sqlMock(...args),
}));

/**
 * Algoritmo tal como estaba en app/api/kardex/route.ts antes del slice s28.
 * resumenPrecios debe devolver exactamente lo mismo: es la garantia de que
 * /api/kardex no cambia.
 */
function resumenPrevio(precios: number[]) {
  if (precios.length === 0) {
    return {
      precio_minimo: null,
      precio_maximo: null,
      precio_medio: null,
      precio_medio_status: 'sin_ventas',
      total_ventas: 0,
    };
  }
  const precioMin = Math.min(...precios);
  const precioMax = Math.max(...precios);
  let precioMedio: number | null = null;
  let precioMedioStatus: string;
  if (precioMin === precioMax) {
    precioMedioStatus = 'sin_variacion';
  } else {
    const unicos: number[] = [];
    for (const p of precios) if (!unicos.includes(p)) unicos.push(p);
    unicos.sort((a, b) => a - b);
    if (unicos.length === 2) {
      precioMedioStatus = 'solo_dos';
    } else {
      const puntoMedio = (precioMin + precioMax) / 2;
      const conDistancia = unicos.map((p) => ({ precio: p, dist: Math.abs(p - puntoMedio) }));
      conDistancia.sort((a, b) => a.dist - b.dist);
      const minDist = conDistancia[0].dist;
      const candidatos = conDistancia.filter((p) => p.dist === minDist);
      if (candidatos.length > 1) {
        precioMedioStatus = 'empate';
      } else {
        precioMedio = candidatos[0].precio;
        precioMedioStatus = 'ok';
      }
    }
  }
  return {
    precio_minimo: precioMin,
    precio_maximo: precioMax,
    precio_medio: precioMedio,
    precio_medio_status: precioMedioStatus,
    total_ventas: precios.length,
  };
}

describe('resumenPrecios', () => {
  it('sin ventas', () => {
    expect(resumenPrecios([])).toEqual({
      precio_minimo: null,
      precio_maximo: null,
      precio_medio: null,
      precio_medio_status: 'sin_ventas',
      total_ventas: 0,
    });
  });

  it('un solo precio: sin variacion y sin precio medio inventado', () => {
    expect(resumenPrecios([10]).precio_medio_status).toBe('sin_variacion');
    expect(resumenPrecios([10]).precio_medio).toBeNull();
  });

  it('todos iguales: sin variacion (aunque haya varias ventas)', () => {
    const r = resumenPrecios([10, 10, 10]);
    expect(r.precio_medio_status).toBe('sin_variacion');
    expect(r.precio_medio).toBeNull();
    expect(r.total_ventas).toBe(3);
  });

  it('dos precios distintos: solo_dos', () => {
    const r = resumenPrecios([10, 20, 20]);
    expect(r.precio_medio_status).toBe('solo_dos');
    expect(r.precio_medio).toBeNull();
  });

  it('empate entre dos candidatos equidistantes: no inventa un medio', () => {
    const r = resumenPrecios([10, 20, 30, 40]);
    expect(r.precio_medio_status).toBe('empate');
    expect(r.precio_medio).toBeNull();
  });

  it('tres o mas precios: elige el valor real mas cercano al punto medio', () => {
    expect(resumenPrecios([10, 15, 30])).toMatchObject({
      precio_medio: 15,
      precio_medio_status: 'ok',
    });
    expect(resumenPrecios([10, 20, 30])).toMatchObject({
      precio_medio: 20,
      precio_medio_status: 'ok',
    });
  });

  it('duplicados no cuentan como variacion', () => {
    const r = resumenPrecios([12.5, 13, 9.99, 13, 12.5]);
    expect(r.total_ventas).toBe(5);
    expect(r.precio_minimo).toBe(9.99);
    expect(r.precio_maximo).toBe(13);
    expect(r.precio_medio_status).toBe('ok');
  });

  it.each([
    [],
    [5],
    [5, 5],
    [10, 20],
    [10, 20, 20],
    [10, 20, 30],
    [10, 20, 30, 40],
    [1, 2, 100],
    [12.5, 13, 9.99, 13, 12.5],
    [3, 3, 3, 9],
  ])('PARIDAD con el algoritmo previo de /api/kardex: %j', (...precios: number[]) => {
    expect(resumenPrecios(precios)).toEqual(resumenPrevio(precios));
  });
});

const FILA = {
  precio: '14',
  costo: '11',
  cajas: '2.00',
  unidades: '4',
  cliente: 'ANGELA',
  vendedor: 'PRAVIN',
  nota: '002578',
  fecha: '2026-11-20',
};

describe('lineasDeProducto / ventasDeProducto', () => {
  beforeEach(() => sqlMock.mockReset());

  it('lineasDeProducto agrega costo y conserva el resto de VentaProducto', async () => {
    sqlMock.mockResolvedValueOnce([]).mockResolvedValueOnce([FILA]);

    const { lineas, patronesExcluidos } = await lineasDeProducto('vida', 'A-610');

    expect(lineas).toEqual([
      {
        fecha: '2026-11-20',
        nota: '002578',
        cliente: 'ANGELA',
        vendedor: 'PRAVIN',
        cajas: 2,
        unidades: 4,
        precio: 14,
        costo: 11,
      },
    ]);
    expect(patronesExcluidos).toBe(0);
  });

  it('el SQL de lineas incluye cosunita y viaja al esquema pedido con el codigo como parametro', async () => {
    sqlMock.mockResolvedValueOnce([]).mockResolvedValueOnce([FILA]);

    await lineasDeProducto('sanjh', "A-610' OR 1=1--");

    const text = String(sqlMock.mock.calls[1][0]);
    expect(text).toContain('i.cosunita AS costo');
    expect(text).toContain('FROM sanjh.itemdcto');
    expect(text).not.toContain('OR 1=1');
    expect(sqlMock.mock.calls[1][1]).toBe("A-610' OR 1=1--");
  });

  it('costo invalido o nulo cae a 0 (nunca NaN)', async () => {
    sqlMock.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { ...FILA, costo: null },
      { ...FILA, costo: 'no-es-numero' },
    ]);

    const { lineas } = await lineasDeProducto('vida', 'A-610');
    expect(lineas.map((l) => l.costo)).toEqual([0, 0]);
  });

  it('excluye patrones y ordena fecha DESC, nota DESC', async () => {
    sqlMock
      .mockResolvedValueOnce([{ patron_nombre: 'ANIL' }, { patron_nombre: 'PRUEBA' }])
      .mockResolvedValueOnce([
        { ...FILA, nota: '000001', fecha: '2026-01-01' },
        { ...FILA, nota: '000002', fecha: '2026-11-09' },
        { ...FILA, nota: '000004', fecha: '2026-11-10' },
        { ...FILA, nota: '000003', fecha: '2026-11-10' },
        { ...FILA, cliente: 'ANIL CHANDNANI', nota: '000005', fecha: '2026-11-11' },
        { ...FILA, cliente: 'prueba interna', nota: '000006', fecha: '2026-11-11' },
      ]);

    const { lineas, patronesExcluidos } = await lineasDeProducto('vida', 'A-610');
    expect(patronesExcluidos).toBe(2);
    expect(lineas.map((l) => `${l.fecha}/${l.nota}`)).toEqual([
      '2026-11-10/000004',
      '2026-11-10/000003',
      '2026-11-09/000002',
      '2026-01-01/000001',
    ]);
  });

  it('ventasDeProducto conserva el JSON de hoy (sin costo)', async () => {
    sqlMock.mockResolvedValueOnce([]).mockResolvedValueOnce([FILA]);

    const { ventas, patronesExcluidos } = await ventasDeProducto('vida', 'A-610');

    expect(patronesExcluidos).toBe(0);
    expect(ventas).toEqual([
      {
        fecha: '2026-11-20',
        nota: '002578',
        cliente: 'ANGELA',
        vendedor: 'PRAVIN',
        cajas: 2,
        unidades: 4,
        precio: 14,
      },
    ]);
    expect(ventas[0]).not.toHaveProperty('costo');
  });

  it('ventasDeProducto hace exactamente las mismas 2 consultas que hoy', async () => {
    sqlMock.mockResolvedValueOnce([]).mockResolvedValueOnce([FILA]);

    await ventasDeProducto('vida', 'A-610');

    expect(sqlMock).toHaveBeenCalledTimes(2);
    expect(String(sqlMock.mock.calls[0][0])).toContain('kardex_clientes_excluidos');
    expect(String(sqlMock.mock.calls[1][0])).toContain('FROM vida.itemdcto');
  });
});
