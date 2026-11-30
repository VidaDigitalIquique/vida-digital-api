/**
 * @jest-environment jsdom
 *
 * S7c-2 — Fase B: panel GANANCIA POR PERIODO (R4–R7, R11).
 * La UI no recalcula: pinta las filas y totales que devuelve la API.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { InformeGanancia } from '@/lib/vendedores-ganancia-tipos';
import { GananciaPeriodoPanel } from '@/app/(app)/vendedores/GananciaPeriodoPanel';

const DIA: InformeGanancia = {
  agrupacion: 'dia',
  desde: '2026-11-01',
  hasta: '2026-11-24',
  estado: 'facturadas',
  filas: [
    { periodo: '2026-11-24', etiqueta: '24-11-2026', vida_usd: 100.5, sanjh_usd: 20.25, total_usd: 120.75 },
    { periodo: '2026-11-23', etiqueta: '23-11-2026', vida_usd: 40, sanjh_usd: 0, total_usd: 40 },
  ],
  totales: { vida_usd: 140.5, sanjh_usd: 20.25, total_usd: 160.75 },
  truncado: false,
};

const SEMANA: InformeGanancia = {
  agrupacion: 'semana',
  desde: '2026-01-01',
  hasta: '2026-11-24',
  estado: 'facturadas',
  filas: [
    { periodo: '2026-11-23', etiqueta: 'Sem. 23-11-2026 (lun)', vida_usd: 500, sanjh_usd: 50, total_usd: 550 },
  ],
  totales: { vida_usd: 500, sanjh_usd: 50, total_usd: 550 },
  truncado: false,
};

const params = (url: unknown) => new URL(String(url), 'http://x').searchParams;
const num = (texto: string) => Number(texto.replace(/[^0-9.-]/g, ''));
const celda = (etiqueta: string) => screen.getByText(etiqueta).closest('tr') as HTMLTableRowElement;

function fetchMock(respuesta: InformeGanancia | (() => Promise<unknown>) = DIA) {
  const fn = jest.fn((url: string) => {
    void url; // el mock responde igual para cualquier URL
    return typeof respuesta === 'function'
      ? respuesta()
      : Promise.resolve({ ok: true, status: 200, json: async () => respuesta });
  });
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

async function montar(respuesta?: InformeGanancia) {
  const fn = fetchMock(respuesta ?? DIA);
  render(<GananciaPeriodoPanel />);
  await screen.findByText('24-11-2026');
  return fn;
}

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('flujo principal (QA-S7c-01)', () => {
  it('pide el informe sin parametros, rellena los controles y pinta filas, total y pie', async () => {
    const fn = await montar();

    expect(fn.mock.calls[0][0]).toBe('/api/vendedores/ganancia');

    expect(screen.getByRole('heading', { name: 'Ganancia por periodo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Día' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-11-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-11-24');
    expect(screen.getByLabelText('Estado')).toHaveValue('facturadas');

    expect(screen.getByText('Vida Digital USD')).toBeInTheDocument();
    expect(screen.getByText('SANJH USD')).toBeInTheDocument();
    expect(screen.getByText('Total USD')).toBeInTheDocument();
    expect(screen.getByText('23-11-2026')).toBeInTheDocument();
    expect(screen.getAllByText('$160.75').length).toBeGreaterThan(0);
    expect(screen.getByText('TOTAL')).toBeInTheDocument();
    expect(screen.getAllByText('$140.50').length).toBeGreaterThan(0);
    expect(screen.getAllByText('$20.25').length).toBeGreaterThan(0);
  });
});

describe('controles', () => {
  it('B-s10a-6: cambiar de agrupacion conserva estado y fechas elegidas', async () => {
    const fn = await montar();
    global.fetch = jest.fn((url: string) => {
      void url;
      return Promise.resolve({ ok: true, status: 200, json: async () => SEMANA });
    }) as unknown as typeof fetch;

    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));

    expect(await screen.findByText('Sem. 23-11-2026 (lun)')).toBeInTheDocument();
    const ultima = params((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(ultima.get('agrupar')).toBe('semana');
    expect(ultima.get('estado')).toBe('facturadas');
    expect(ultima.get('desde')).toBe('2026-11-01');
    expect(ultima.get('hasta')).toBe('2026-11-24');
    expect(screen.getByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'true');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('B-s10a-7: el rango excedido muestra el mensaje exacto de la API', async () => {
    const error = 'El rango supera los 400 periodos para esta agrupación. Acota las fechas.';
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: false, status: 400, json: async () => ({ error }) })
    ) as unknown as typeof fetch;
    render(<GananciaPeriodoPanel />);

    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('cambiar estado o fecha manda los 5 parametros actuales', async () => {
    const fn = await montar();

    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'pendientes' } });
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    let p = params(fn.mock.calls[1][0]);
    expect(p.get('agrupar')).toBe('dia');
    expect(p.get('desde')).toBe('2026-11-01');
    expect(p.get('hasta')).toBe('2026-11-24');
    expect(p.get('estado')).toBe('pendientes');

    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-05' } });
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(3));
    p = params(fn.mock.calls[2][0]);
    expect(p.get('desde')).toBe('2026-11-05');
    expect(p.get('hasta')).toBe('2026-11-24');
    expect(p.get('estado')).toBe('pendientes');
  });

  it('S8 el estado inicial del control es Facturadas antes de que responda la API', () => {
    global.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch;
    render(<GananciaPeriodoPanel />);
    expect(screen.getByLabelText('Estado')).toHaveValue('facturadas');
  });
});

describe('estados de la carga', () => {
  it('periodo sin ventas: aviso y sin tabla', async () => {
    fetchMock({ ...DIA, filas: [], totales: { vida_usd: 0, sanjh_usd: 0, total_usd: 0 } });
    render(<GananciaPeriodoPanel />);
    expect(await screen.findByText('No hay ventas en el periodo.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('error HTTP: mensaje y sin tabla', async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: false, status: 500, json: async () => ({}) })
    ) as unknown as typeof fetch;
    render(<GananciaPeriodoPanel />);
    expect(await screen.findByText('No se pudo cargar la ganancia.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('rango invertido: no consulta la API, avisa y no deja la tabla vieja (EXP-2)', async () => {
    const fn = await montar();
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } });

    expect(await screen.findByText('La fecha Desde no puede ser posterior a Hasta.')).toBeInTheDocument();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('24-11-2026')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
  });

  it('campo vacio: no consulta y pide ambas fechas', async () => {
    const fn = await montar();
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '' } });

    expect(await screen.findByText('Indica las fechas Desde y Hasta.')).toBeInTheDocument();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('al corregir el rango vuelve a consultar y pinta los datos', async () => {
    const fn = await montar();
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } });
    await screen.findByText('La fecha Desde no puede ser posterior a Hasta.');

    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-10' } });
    expect(await screen.findByText('24-11-2026')).toBeInTheDocument();
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    expect(params(fn.mock.calls[1][0]).get('desde')).toBe('2026-11-10');
    expect(screen.queryByText('La fecha Desde no puede ser posterior a Hasta.')).not.toBeInTheDocument();
  });

  it('respuesta vieja no pisa a la nueva (race condition)', async () => {
    let resolverVieja: (v: unknown) => void = () => {};
    const vieja = new Promise((resolve) => { resolverVieja = resolve; });
    const fn = jest.fn((url: string) =>
      params(url).has('agrupar') ? Promise.resolve({ ok: true, status: 200, json: async () => SEMANA }) : vieja
    );
    global.fetch = fn as unknown as typeof fetch;
    render(<GananciaPeriodoPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    expect(await screen.findByText('Sem. 23-11-2026 (lun)')).toBeInTheDocument();

    resolverVieja({ ok: true, status: 200, json: async () => DIA });
    await new Promise((r) => setTimeout(r, 0));

    expect(screen.queryByText('24-11-2026')).not.toBeInTheDocument();
    expect(screen.getByText('Sem. 23-11-2026 (lun)')).toBeInTheDocument();
  });
});

describe('s13g atajos rapidos de rango', () => {
  // 2026-11-27T02:30:00Z = 2026-11-26 23:30 en America/Santiago (UTC-3):
  // hoy CL = 2026-11-26 (jueves), lunes = 2026-11-23, dia 1 del mes = 2026-11-01.
  const NO_FALSOS = [
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
    'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask',
    'requestAnimationFrame', 'cancelAnimationFrame',
    'requestIdleCallback', 'cancelIdleCallback', 'hrtime', 'performance',
  ] as const;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-11-27T02:30:00Z'), doNotFake: [...NO_FALSOS] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Eco: devuelve la agrupacion/estado/fechas pedidas y, si se indica, un total distinto por rango.
  function eco(base: InformeGanancia = DIA, totalesPorDesde: Record<string, number> = {}) {
    const fn = jest.fn((url: string) => {
      const p = params(url);
      if (!p.has('desde')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => base });
      }
      const desde = p.get('desde') as string;
      const total = totalesPorDesde[desde];
      const cuerpo: InformeGanancia = {
        ...base,
        agrupacion: (p.get('agrupar') ?? base.agrupacion) as InformeGanancia['agrupacion'],
        estado: (p.get('estado') ?? base.estado) as InformeGanancia['estado'],
        desde,
        hasta: p.get('hasta') as string,
        ...(total !== undefined ? { totales: { vida_usd: total, sanjh_usd: 0, total_usd: total } } : {}),
      };
      return Promise.resolve({ ok: true, status: 200, json: async () => cuerpo });
    });
    global.fetch = fn as unknown as typeof fetch;
    return fn;
  }

  async function montarCon(fn: jest.Mock) {
    render(<GananciaPeriodoPanel />);
    await screen.findByText('24-11-2026');
    return fn;
  }

  it('G1: Hoy fija desde=hasta=2026-11-26 con la agrupacion y estado vigentes', async () => {
    const fn = await montarCon(eco());

    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'pendientes' } });
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(3));

    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(4));

    const p = params(fn.mock.calls[3][0]);
    expect(p.get('desde')).toBe('2026-11-26');
    expect(p.get('hasta')).toBe('2026-11-26');
    expect(p.get('agrupar')).toBe('semana');
    expect(p.get('estado')).toBe('pendientes');
  });

  it('G2: Esta semana fija desde=2026-11-23 y hasta=2026-11-26', async () => {
    const fn = await montarCon(eco());
    fireEvent.click(screen.getByRole('button', { name: 'Esta semana' }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));

    const p = params(fn.mock.calls[1][0]);
    expect(p.get('desde')).toBe('2026-11-23');
    expect(p.get('hasta')).toBe('2026-11-26');
    expect(p.get('agrupar')).toBe('dia');
    expect(p.get('estado')).toBe('facturadas');
  });

  it('G3: Este mes fija desde=2026-11-01 y hasta=2026-11-26', async () => {
    const fn = await montarCon(eco());
    fireEvent.click(screen.getByRole('button', { name: 'Este mes' }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));

    const p = params(fn.mock.calls[1][0]);
    expect(p.get('desde')).toBe('2026-11-01');
    expect(p.get('hasta')).toBe('2026-11-26');
  });

  it('G4: un solo fetch por clic y el Total cambia con el total del nuevo rango', async () => {
    const fn = await montarCon(eco(DIA, { '2026-11-26': 999 }));
    expect(screen.getAllByText('$160.75').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));

    expect((await screen.findAllByText('$999.00')).length).toBeGreaterThan(0);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('G5: tras un atajo, cambiar la agrupacion conserva las fechas y el mismo Total (S8)', async () => {
    const fn = await montarCon(eco(DIA, { '2026-11-26': 999 }));

    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    await screen.findAllByText('$999.00');

    fireEvent.click(screen.getByRole('button', { name: 'Mes' }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(3));

    const p = params(fn.mock.calls[2][0]);
    expect(p.get('agrupar')).toBe('mes');
    expect(p.get('desde')).toBe('2026-11-26');
    expect(p.get('hasta')).toBe('2026-11-26');
    expect((await screen.findAllByText('$999.00')).length).toBeGreaterThan(0);
  });

  it('G6: "Agrupar por:" es visible y los atajos no son botones del grupo', async () => {
    await montarCon(eco());

    expect(screen.getByText('Agrupar por:')).toBeInTheDocument();
    const grupo = screen.getByRole('group', { name: 'Agrupar por' });
    expect(within(grupo).getByRole('button', { name: 'Día' })).toBeInTheDocument();
    expect(within(grupo).queryByRole('button', { name: 'Hoy' })).toBeNull();
    expect(within(grupo).queryByRole('button', { name: 'Esta semana' })).toBeNull();
    expect(within(grupo).queryByRole('button', { name: 'Este mes' })).toBeNull();
  });

  it('G7: dos atajos seguidos, gana la ultima respuesta (la vieja no pisa)', async () => {
    const resp = (total: number) => ({
      ok: true,
      status: 200,
      json: async () => ({ ...DIA, totales: { vida_usd: total, sanjh_usd: 0, total_usd: total } }),
    });
    const pendientes: Record<string, (v: unknown) => void> = {};
    const fn = jest.fn((url: string) => {
      const p = params(url);
      if (!p.has('desde')) return Promise.resolve(resp(160.75));
      return new Promise((resolve) => { pendientes[p.get('desde') as string] = resolve; });
    });
    global.fetch = fn as unknown as typeof fetch;
    render(<GananciaPeriodoPanel />);
    await screen.findByText('24-11-2026');

    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Este mes' }));
    expect(fn).toHaveBeenCalledTimes(3);

    pendientes['2026-11-01'](resp(700)); // la ultima llega primero
    pendientes['2026-11-26'](resp(100)); // la vieja llega despues

    expect((await screen.findAllByText('$700.00')).length).toBeGreaterThan(0);
    expect(screen.queryByText('$100.00')).not.toBeInTheDocument();
  });

  it('G8: aclara que el rango usa la fecha de la nota de venta', async () => {
    await montarCon(eco());
    expect(screen.getByText('El rango usa la fecha de la nota de venta.')).toBeInTheDocument();
  });
});

describe('cuadre de montos (R4)', () => {
  it('Vida + SANJH = Total en cada fila y en el pie, tal como llega', async () => {
    await montar();

    for (const etiqueta of ['24-11-2026', '23-11-2026']) {
      const [vida, sanjh, total] = Array.from(celda(etiqueta).cells).slice(1).map((c) => num(c.textContent ?? ''));
      expect(vida + sanjh).toBeCloseTo(total, 2);
    }

    const pie = screen.getByText('TOTAL').closest('tr') as HTMLTableRowElement;
    const [vida, sanjh, total] = Array.from(pie.cells).slice(1).map((c) => num(c.textContent ?? ''));
    expect(vida + sanjh).toBeCloseTo(total, 2);
  });

  it('el aviso de tope aparece solo si truncado', async () => {
    const fn = fetchMock({ ...DIA, truncado: true });
    render(<GananciaPeriodoPanel />);
    expect(await screen.findByText(/Se muestran los últimos 400 periodos; acota el rango\./)).toBeInTheDocument();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('s29: la columna SANJH no se corta a 390 px', () => {
  const clasesDe = (el: Element) => el.className.split(/\s+/);

  it('la tabla encoge la fuente en movil: text-xs y sm:text-sm', async () => {
    await montar();
    const tabla = screen.getByRole('table');
    expect(clasesDe(tabla)).toContain('text-xs');
    expect(clasesDe(tabla)).toContain('sm:text-sm');
    expect(clasesDe(tabla)).not.toContain('text-sm');
  });

  it('los encabezados aprietan padding en movil y pueden partirse en dos lineas', async () => {
    await montar();
    const tabla = screen.getByRole('table');
    const cabeceras = within(tabla).getAllByRole('columnheader');
    expect(cabeceras).toHaveLength(8); // 4 de la tabla + 4 del TOTAL
    for (const cabecera of cabeceras) {
      expect(clasesDe(cabecera)).toContain('px-1.5');
      expect(clasesDe(cabecera)).toContain('sm:px-3');
      expect(clasesDe(cabecera)).not.toContain('px-3');
      expect(clasesDe(cabecera)).not.toContain('whitespace-nowrap');
    }
  });

  it('las celdas de valores no se parten, usan numeros tabulares y padding movil', async () => {
    await montar();
    const fila = celda('24-11-2026');
    expect(clasesDe(fila.cells[0])).toContain('px-1.5');
    expect(clasesDe(fila.cells[0])).toContain('sm:px-3');
    expect(clasesDe(fila.cells[0])).not.toContain('px-3');
    for (const celdaValor of Array.from(fila.cells).slice(1)) {
      expect(clasesDe(celdaValor)).toContain('whitespace-nowrap');
      expect(clasesDe(celdaValor)).toContain('tabular-nums');
      expect(clasesDe(celdaValor)).toContain('px-1.5');
      expect(clasesDe(celdaValor)).toContain('sm:px-3');
      expect(clasesDe(celdaValor)).not.toContain('px-3');
    }

    const pie = screen.getByText('TOTAL').closest('tr') as HTMLTableRowElement;
    for (const celdaPie of Array.from(pie.cells)) {
      expect(clasesDe(celdaPie)).toContain('px-1.5');
      expect(clasesDe(celdaPie)).toContain('sm:px-3');
    }
  });

  it('la tabla no vive en un contenedor con scroll horizontal ni altura acotada', async () => {
    await montar();
    const wrapper = screen.getByRole('table').parentElement as HTMLElement;
    expect(clasesDe(wrapper)).not.toContain('overflow-x-auto');
    expect(clasesDe(wrapper)).not.toContain('overflow-y-auto');
    expect(wrapper.className).not.toMatch(/max-h-/);
    expect(clasesDe(wrapper)).toContain('border');
  });
});
