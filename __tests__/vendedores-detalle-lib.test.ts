/**
 * S4a — Fase B: libreria pura del detalle de una nota + consultas (R7).
 * Estado inicial: ROJO (lib/vendedores-detalle.ts y las funciones no existen).
 */
import {
  porcentajeSobreCosto,
  porcentajeGananciaNota,
  gananciaLinea,
  sumaLineas,
  totalGanancia,
  diferenciaNota,
  TIPOS_VENTA,
  esVenta,
  etiquetaTipo,
  type LineaDetalle,
} from '@/lib/vendedores-detalle';
import { construirConsultaDetalle, fetchDetalleNota } from '@/lib/vendedores-notas';

const queryMock = jest.fn();

jest.mock('@/lib/db', () => ({
  sql: { query: (...args: unknown[]) => queryMock(...args) },
}));

function linea(over: Partial<LineaDetalle> = {}): LineaDetalle {
  return {
    codigo: 'HS-108',
    costo: 42.3,
    precio: 52,
    cajas: 1,
    unidades: 10,
    total_linea: 520,
    imagen_url: null,
    ...over,
  };
}

const CABECERA = {
  nota: '003816',
  fecha_venta: '2026-11-05',
  cliente: 'DILIP MAYANI',
  cliente_factura: 'IMPORT EXPORT VED SPA',
  vendedor: 'ANGELA',
  total_usd: 1040,
  estado: 'facturada',
  visacion: '431033',
  fecha_visacion: '2026-11-06',
};

beforeEach(() => queryMock.mockReset());

describe('porcentajeSobreCosto', () => {
  it('(precio - costo) / costo * 100', () => {
    expect(porcentajeSobreCosto(52, 42.3)).toBeCloseTo(((52 - 42.3) / 42.3) * 100, 10);
  });

  it('costo 0, negativo o no finito -> null (nunca Infinity/NaN)', () => {
    expect(porcentajeSobreCosto(10, 0)).toBeNull();
    expect(porcentajeSobreCosto(10, -1)).toBeNull();
    expect(porcentajeSobreCosto(10, Number.NaN)).toBeNull();
    expect(porcentajeSobreCosto(10, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('ganancia y sumas', () => {
  it('ganancia de linea = (precio - costo) * unidades, sin redondear', () => {
    expect(gananciaLinea(52, 42.3, 10)).toBeCloseTo(97, 10);
    expect(gananciaLinea(10.005, 10, 3)).toBeCloseTo(0.015, 10);
  });

  it('sumaLineas usa total_linea (totalrea, no precio*unidades)', () => {
    const lineas = [linea({ total_linea: 520 }), linea({ total_linea: 26.4 })];
    expect(sumaLineas(lineas)).toBeCloseTo(546.4, 10);
    expect(sumaLineas([])).toBe(0);
  });

  it('totalGanancia suma todas las lineas', () => {
    const lineas = [linea(), linea({ precio: 100, costo: 80, unidades: 2 })];
    expect(totalGanancia(lineas)).toBeCloseTo(97 + 40, 10);
    expect(totalGanancia([])).toBe(0);
  });
});

describe('porcentajeGananciaNota (S7a: % total de la nota)', () => {
  it('totalGanancia / (suma costo x unidades) * 100, sin redondear', () => {
    // (150-100)*17 + (20-10)*9.075 = 940.75 ; costo 100*17 + 10*9.075 = 1790.75
    const lineas = [
      linea({ codigo: 'HS-30', costo: 100, precio: 150, unidades: 17 }),
      linea({ codigo: '303', costo: 10, precio: 20, unidades: 9.075 }),
    ];
    expect(porcentajeGananciaNota(lineas)).toBeCloseTo((940.75 / 1790.75) * 100, 10);
  });

  it('costo total 0 -> null (no divide por cero)', () => {
    expect(porcentajeGananciaNota([linea({ costo: 0, precio: 10, unidades: 1 })])).toBeNull();
  });

  it('sin lineas -> null', () => {
    expect(porcentajeGananciaNota([])).toBeNull();
  });

  it('margen negativo es valido (no null)', () => {
    expect(porcentajeGananciaNota([linea({ costo: 100, precio: 40, unidades: 2 })])).toBeCloseTo(-60, 10);
  });

  it('costo no finito -> null (nunca NaN/Infinity)', () => {
    expect(porcentajeGananciaNota([linea({ costo: Number.NaN, precio: 10, unidades: 1 })])).toBeNull();
    expect(porcentajeGananciaNota([linea({ costo: Number.POSITIVE_INFINITY, precio: 10, unidades: 1 })])).toBeNull();
  });

  it('costo total negativo -> null', () => {
    expect(porcentajeGananciaNota([linea({ costo: -5, precio: 10, unidades: 2 })])).toBeNull();
  });
});

describe('diferenciaNota (aviso D13/D14)', () => {
  it('lineas que suman mas que el total -> diferencia positiva', () => {
    expect(diferenciaNota(2550, 2731.5)).toBeCloseTo(181.5, 10);
  });

  it('tolerancia 0,01: diferencias minimas no generan aviso', () => {
    expect(diferenciaNota(2550, 2550)).toBeNull();
    expect(diferenciaNota(2550, 2550.004)).toBeNull();
    expect(diferenciaNota(2550, 2549.996)).toBeNull();
    expect(diferenciaNota(0, 0)).toBeNull();
  });

  it('lineas que suman menos -> diferencia negativa (se avisa igual)', () => {
    expect(diferenciaNota(1000, 900)).toBeCloseTo(-100, 10);
  });
});

describe('construirConsultaDetalle', () => {
  it('la imagen usa LEFT JOIN LATERAL ... LIMIT 1 (no multiplica lineas)', () => {
    const { lineas } = construirConsultaDetalle('vida');
    expect(lineas).toContain('LEFT JOIN LATERAL');
    expect(lineas).toContain('LIMIT 1');
    expect(lineas).not.toContain('JOIN public.productos');
  });

  it('empresa_id del producto segun esquema: sanjh=1, vida=2', () => {
    expect(construirConsultaDetalle('sanjh').lineas).toContain('empresa_id = 1');
    expect(construirConsultaDetalle('sanjh').lineas).toContain('sanjh.itemdcto');
    expect(construirConsultaDetalle('vida').lineas).toContain('empresa_id = 2');
    expect(construirConsultaDetalle('vida').lineas).not.toContain('sanjh.');
  });

  it('la imagen es la mas reciente con imagen no nula, determinista', () => {
    const { lineas } = construirConsultaDetalle('vida');
    expect(lineas).toContain('imagen_url IS NOT NULL');
    expect(lineas).toContain('ORDER BY p.fecha_ingreso DESC NULLS LAST, p.id DESC');
  });

  it('la suma usa totalrea con fallback a precread*cantsali', () => {
    const { lineas } = construirConsultaDetalle('vida');
    expect(lineas).toContain('COALESCE(i.totalrea, i.precread*i.cantsali)::float8 AS total_linea');
  });

  it('cabecera: reglas del modulo, factura y nota como $2', () => {
    const { cabecera } = construirConsultaDetalle('vida');
    expect(cabecera).toContain('m.factura');
    expect(cabecera).toContain('m.fechanvt <= $1::date');
    expect(cabecera).toContain("NOT IN ('PABLO BRAVO','EMPRESA')");
    expect(cabecera).toContain('EXISTS');
    expect(cabecera).toContain('m.knumfoli = $2');
    expect(cabecera).toContain('LIMIT 1');
  });
});

describe('fetchDetalleNota', () => {
  it('mapea cabecera y lineas y calcula la diferencia con total_linea', async () => {
    queryMock
      .mockResolvedValueOnce([CABECERA])
      .mockResolvedValueOnce([
        { codigo: 'HS-108', costo: '42.30', precio: '52', cajas: '1', unidades: '10', total_linea: '520', imagen_url: 'https://x/1.jpg' },
        { codigo: 'HS-109', costo: '42.30', precio: '52', cajas: '1', unidades: '10', total_linea: '520', imagen_url: null },
      ]);

    const d = await fetchDetalleNota('sanjh', '003816', '2026-11-11');

    expect(queryMock.mock.calls[0][1]).toEqual(['2026-11-11', '003816']);
    expect(queryMock.mock.calls[1][1]).toEqual(['003816']);
    expect(d).toEqual({
      empresa: 'sanjh',
      empresa_nombre: 'SANJH',
      nota: '003816',
      fecha_venta: '2026-11-05',
      cliente: 'DILIP MAYANI',
      cliente_factura: 'IMPORT EXPORT VED SPA',
      vendedor: 'ANGELA',
      total_usd: 1040,
      estado: 'facturada',
      visacion: '431033',
      fecha_visacion: '2026-11-06',
      lineas: [
        { codigo: 'HS-108', costo: 42.3, precio: 52, cajas: 1, unidades: 10, total_linea: 520, imagen_url: 'https://x/1.jpg' },
        { codigo: 'HS-109', costo: 42.3, precio: 52, cajas: 1, unidades: 10, total_linea: 520, imagen_url: null },
      ],
      diferencia_usd: null,
    });
  });

  it('calcula diferencia cuando las lineas no suman al total', async () => {
    queryMock
      .mockResolvedValueOnce([{ ...CABECERA, nota: '002499', total_usd: 2550 }])
      .mockResolvedValueOnce([
        { codigo: 'HS-30', costo: '100', precio: '150', cajas: '2', unidades: '17', total_linea: '2550', imagen_url: null },
        { codigo: '303', costo: '10', precio: '20', cajas: '1', unidades: '9.075', total_linea: '181.5', imagen_url: null },
      ]);

    const d = await fetchDetalleNota('vida', '002499', '2026-11-11');
    expect(d?.diferencia_usd).toBeCloseTo(181.5, 10);
  });

  it('nota fuera del modulo (cabecera vacia) -> null y no consulta lineas', async () => {
    queryMock.mockResolvedValueOnce([]);
    const d = await fetchDetalleNota('vida', '009999', '2026-11-11');
    expect(d).toBeNull();
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('conserva lineas duplicadas (D14), no deduplica', async () => {
    queryMock
      .mockResolvedValueOnce([CABECERA])
      .mockResolvedValueOnce([
        { codigo: '1030A', costo: '1', precio: '2', cajas: '1', unidades: '1', total_linea: '2', imagen_url: null },
        { codigo: '1030A', costo: '1', precio: '2', cajas: '1', unidades: '1', total_linea: '2', imagen_url: null },
      ]);
    const d = await fetchDetalleNota('sanjh', '000812', '2026-11-11');
    expect(d?.lineas).toHaveLength(2);
  });

  it('nunca interpola el texto de la nota en el SQL', async () => {
    queryMock.mockResolvedValueOnce([]);
    await fetchDetalleNota('vida', "1'; DROP TABLE vida.movidcto; --", '2026-11-11');
    const text = String(queryMock.mock.calls[0][0]);
    expect(text).not.toContain('DROP TABLE');
  });
});

// s10i-2 — R4: identidad del documento; R5: tipo opcional.
describe('s10i-2 R4 — consulta con identidad de documento (flag ON)', () => {
  it('cabecera: reglasBuscador, columna tipo y $3 opcional', () => {
    const { cabecera } = construirConsultaDetalle('vida', true);
    expect(cabecera).toContain('m.fechanvt <= $1::date');
    expect(cabecera).toContain('m.id_tdocu::text AS tipo');
    expect(cabecera).toContain('($3::text IS NULL OR m.id_tdocu = $3)');
    expect(cabecera).not.toContain("m.tipomovi='V'");
    expect(cabecera).not.toContain("NOT IN ('PABLO BRAVO','EMPRESA')");
  });

  it('lineas: filtran por el id_tdocu de la cabecera, sin docuzofr', () => {
    const { lineas } = construirConsultaDetalle('vida', true);
    expect(lineas).toContain('btrim(i.id_tdocu) = $2');
    expect(lineas).not.toContain('docuzofr');
  });

  it('flag OFF conserva el SQL actual, sin tipo ni $3', () => {
    const { cabecera, lineas } = construirConsultaDetalle('vida', false);
    expect(cabecera).toBe(construirConsultaDetalle('vida').cabecera);
    expect(lineas).toBe(construirConsultaDetalle('vida').lineas);
    expect(cabecera).not.toContain('AS tipo');
    expect(cabecera).not.toContain('$3');
    expect(lineas).not.toContain('id_tdocu');
  });
});

describe('s10i-2 R4/R5 — fetchDetalleNota con tipo', () => {
  it('flag ON: [hoy, nota, tipo] a la cabecera y [nota, tipo_cabecera] a las lineas', async () => {
    queryMock
      .mockResolvedValueOnce([{ ...CABECERA, tipo: '301' }])
      .mockResolvedValueOnce([
        { codigo: 'X', costo: '1', precio: '2', cajas: '1', unidades: '1', total_linea: '2', imagen_url: null },
      ]);

    const d = await fetchDetalleNota('vida', '000703', '2026-11-11', null, true);

    expect(queryMock.mock.calls[0][1]).toEqual(['2026-11-11', '000703', null]);
    expect(queryMock.mock.calls[1][1]).toEqual(['000703', '301']);
    expect(d?.tipo).toBe('301');
  });

  it('tipo pedido que no coincide: cabecera vacia -> null (404) sin consultar lineas', async () => {
    queryMock.mockResolvedValueOnce([]);
    const d = await fetchDetalleNota('vida', '000703', '2026-11-11', '203', true);
    expect(d).toBeNull();
    expect(queryMock.mock.calls[0][1]).toEqual(['2026-11-11', '000703', '203']);
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('flag OFF: params actuales y JSON sin la clave tipo', async () => {
    queryMock.mockResolvedValueOnce([CABECERA]).mockResolvedValueOnce([]);
    const d = await fetchDetalleNota('sanjh', '003816', '2026-11-11');
    expect(queryMock.mock.calls[0][1]).toEqual(['2026-11-11', '003816']);
    expect(queryMock.mock.calls[1][1]).toEqual(['003816']);
    expect(d).not.toHaveProperty('tipo');
  });
});

// s10i-3 — R6: un no-venta no dispara el aviso D13/D14.
describe('s10i-3 R6 — helpers de tipo', () => {
  it('TIPOS_VENTA son 203, 551 y 554', () => {
    expect(TIPOS_VENTA).toEqual(['203', '551', '554']);
  });

  it('esVenta: ventas y sin tipo -> true; traspaso/otro -> false', () => {
    expect(esVenta('203')).toBe(true);
    expect(esVenta('551')).toBe(true);
    expect(esVenta('554')).toBe(true);
    expect(esVenta(null)).toBe(true);
    expect(esVenta(undefined)).toBe(true);
    expect(esVenta('301')).toBe(false);
    expect(esVenta('900')).toBe(false);
  });

  it('etiquetaTipo: Venta / Traspaso / Movimiento', () => {
    expect(etiquetaTipo('203')).toBe('Venta');
    expect(etiquetaTipo(null)).toBe('Venta');
    expect(etiquetaTipo(undefined)).toBe('Venta');
    expect(etiquetaTipo('301')).toBe('Traspaso');
    expect(etiquetaTipo('900')).toBe('Movimiento');
  });
});

describe('s10i-3 R6 — fetchDetalleNota no-venta', () => {
  it('traspaso (301): total = suma de lineas y diferencia_usd null', async () => {
    queryMock
      .mockResolvedValueOnce([{ ...CABECERA, nota: '000703', total_usd: 500, tipo: '301' }])
      .mockResolvedValueOnce([
        { codigo: 'A', costo: '1', precio: '2', cajas: '1', unidades: '1', total_linea: '120', imagen_url: null },
        { codigo: 'B', costo: '1', precio: '2', cajas: '1', unidades: '1', total_linea: '80', imagen_url: null },
      ]);

    const d = await fetchDetalleNota('vida', '000703', '2026-11-11', '301', true);
    expect(d?.total_usd).toBe(200);
    expect(d?.diferencia_usd).toBeNull();
  });

  it('venta (203): conserva el total de WinFac y la diferencia', async () => {
    queryMock
      .mockResolvedValueOnce([{ ...CABECERA, nota: '002510', total_usd: 500, tipo: '203' }])
      .mockResolvedValueOnce([
        { codigo: 'A', costo: '1', precio: '2', cajas: '1', unidades: '1', total_linea: '620', imagen_url: null },
      ]);

    const d = await fetchDetalleNota('vida', '002510', '2026-11-11', '203', true);
    expect(d?.total_usd).toBe(500);
    expect(d?.diferencia_usd).toBeCloseTo(120, 10);
  });

  it('flag OFF sin tipo se trata como venta: total y diferencia como hoy', async () => {
    queryMock
      .mockResolvedValueOnce([{ ...CABECERA, nota: '002499', total_usd: 2550 }])
      .mockResolvedValueOnce([
        { codigo: 'A', costo: '1', precio: '2', cajas: '1', unidades: '1', total_linea: '2731.5', imagen_url: null },
      ]);

    const d = await fetchDetalleNota('vida', '002499', '2026-11-11');
    expect(d?.total_usd).toBe(2550);
    expect(d?.diferencia_usd).toBeCloseTo(181.5, 10);
  });
});
