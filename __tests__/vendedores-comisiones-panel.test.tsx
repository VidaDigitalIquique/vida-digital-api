/**
 * @jest-environment jsdom
 *
 * S5b — Fase B: panel de COMISIONES (R8, R9). La UI no recalcula: muestra la API.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { redondearCentavos, type InformeComisiones } from '@/lib/comisiones-utils';
import { ComisionesPanel } from '@/app/(app)/vendedores/ComisionesPanel';
import { toast } from 'sonner';

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const INFORME_11: InformeComisiones = {
  mes: '2026-11',
  mes_etiqueta: 'noviembre 2026',
  comision_pct: 0.5,
  filas: [
    { vendedor: 'ANGELA', notas: 15, total_usd: 10980.1, comision_pct: 0.5, comision_usd: 54.9 },
    { vendedor: 'ANIL CHANDNANI', notas: 0, total_usd: 0, comision_pct: 0.5, comision_usd: 0 },
  ],
  totales: { notas: 15, total_usd: 10980.1, comision_usd: 54.9 },
};

const INFORME_10: InformeComisiones = {
  mes: '2026-10',
  mes_etiqueta: 'octubre 2026',
  comision_pct: 0.5,
  filas: [
    { vendedor: 'ANGELA', notas: 39, total_usd: 65140, comision_pct: 0.5, comision_usd: 325.7 },
    { vendedor: 'ANIL CHANDNANI', notas: 1, total_usd: 1012.5, comision_pct: 0.5, comision_usd: 5.06 },
  ],
  totales: { notas: 40, total_usd: 66152.5, comision_usd: 330.76 },
};

function informeCon(mes: string, pct: number): InformeComisiones {
  const base = mes === '2026-10' ? INFORME_10 : INFORME_11;
  const filas = base.filas.map((f) => ({
    ...f,
    comision_pct: pct,
    comision_usd: redondearCentavos((f.total_usd * pct) / 100),
  }));
  return {
    ...base,
    comision_pct: pct,
    filas,
    totales: {
      notas: filas.reduce((s, f) => s + f.notas, 0),
      total_usd: filas.reduce((s, f) => s + f.total_usd, 0),
      comision_usd: redondearCentavos(filas.reduce((s, f) => s + f.comision_usd, 0)),
    },
  };
}

function fetchMock(opts: { getOk?: boolean; putOk?: boolean } = {}) {
  const fn = jest.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      if (opts.putOk === false) {
        return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
      }
      const body = JSON.parse(String(init.body)) as { mes: string; comision_pct: number };
      return Promise.resolve({ ok: true, status: 200, json: async () => informeCon(body.mes, body.comision_pct) });
    }
    if (opts.getOk === false) {
      return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
    }
    const mes = new URL(String(url), 'http://x').searchParams.get('mes');
    return Promise.resolve({ ok: true, status: 200, json: async () => (mes === '2026-10' ? INFORME_10 : INFORME_11) });
  });
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

const puts = (fn: jest.Mock) =>
  fn.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');

const inputMes = () => screen.getByLabelText('Mes') as HTMLInputElement;
const inputPct = () => screen.getByLabelText('% de comisión') as HTMLInputElement;
const boton = () => screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement;

async function montar(opts: { getOk?: boolean; putOk?: boolean } = {}) {
  const fn = fetchMock(opts);
  render(<ComisionesPanel />);
  if (opts.getOk !== false) await screen.findByText('ANGELA');
  else await screen.findByText(/No se pudieron cargar/);
  return fn;
}

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  (toast.success as jest.Mock).mockClear();
});

describe('carga del informe', () => {
  it('pide el informe sin mes (el servidor decide el mes en curso) y muestra lo que devuelve', async () => {
    const fn = await montar();
    expect(fn.mock.calls[0][0]).toBe('/api/vendedores/comisiones');
    expect(screen.getByRole('heading', { name: 'Comisiones' })).toBeInTheDocument();
    expect(screen.getByText(/noviembre 2026/)).toBeInTheDocument();
    expect(inputMes().value).toBe('2026-11');
    expect(inputPct().value).toBe('0.50');
    expect(screen.getByText('ANIL CHANDNANI')).toBeInTheDocument();
    expect(screen.getAllByText('$10,980.10').length).toBeGreaterThan(0);
    expect(screen.getAllByText('$54.90').length).toBeGreaterThan(0);
    expect(boton().disabled).toBe(false);
  });

  it('cambia el mes y muestra el informe de ese mes', async () => {
    const fn = await montar();
    fireEvent.change(inputMes(), { target: { value: '2026-10' } });
    expect(await screen.findByText(/octubre 2026/)).toBeInTheDocument();
    expect(fn.mock.calls.some((c) => String(c[0]).includes('mes=2026-10'))).toBe(true);
    expect(screen.getByText('$1,012.50')).toBeInTheDocument();
  });

  it('si la carga falla muestra un error y no deja la tabla a medias', async () => {
    await montar({ getOk: false });
    expect(screen.queryByText('ANGELA')).not.toBeInTheDocument();
  });
});

describe('EXP-A: el % escrito no se pierde al cambiar de mes', () => {
  it('cambiar de mes con un % sin guardar conserva lo que el usuario escribio', async () => {
    await montar();
    fireEvent.change(inputPct(), { target: { value: '1' } });
    fireEvent.change(inputMes(), { target: { value: '2026-10' } });
    expect(await screen.findByText(/octubre 2026/)).toBeInTheDocument();
    expect(inputPct().value).toBe('1');
  });

  it('tras guardar, el campo vuelve a seguir al valor del servidor al cambiar de mes', async () => {
    const fn = await montar();
    fireEvent.change(inputPct(), { target: { value: '1' } });
    fireEvent.click(boton());
    await waitFor(() => expect(puts(fn)).toHaveLength(1));
    fireEvent.change(inputMes(), { target: { value: '2026-10' } });
    expect(await screen.findByText(/octubre 2026/)).toBeInTheDocument();
    expect(inputPct().value).toBe('0.50');
  });
});

describe('exportar el informe a Excel (R10)', () => {
  it('el enlace Exportar descarga el mes que se esta mirando', async () => {
    await montar();
    expect(screen.getByRole('link', { name: 'Exportar' })).toHaveAttribute(
      'href',
      '/api/vendedores/comisiones?mes=2026-11&formato=xlsx'
    );
  });

  it('al cambiar de mes el enlace apunta al mes nuevo', async () => {
    await montar();
    fireEvent.change(inputMes(), { target: { value: '2026-10' } });
    expect(await screen.findByText(/octubre 2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Exportar' })).toHaveAttribute(
      'href',
      '/api/vendedores/comisiones?mes=2026-10&formato=xlsx'
    );
  });
});

describe('columna % promedio sobre el costo (s17: promedio simple por linea)', () => {
  const CON_MARGEN: InformeComisiones = {
    ...INFORME_11,
    filas: [
      { ...INFORME_11.filas[0], margen_pct: 30 },
      { ...INFORME_11.filas[1], margen_pct: null },
    ],
    totales: { ...INFORME_11.totales, margen_pct: 30 },
  };

  function fetchMargen() {
    const fn = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => CON_MARGEN }));
    global.fetch = fn as unknown as typeof fetch;
    return fn;
  }

  it('por defecto la columna NO se muestra aunque la API la mande', async () => {
    fetchMargen();
    render(<ComisionesPanel />);
    await screen.findByText('ANGELA');
    expect(screen.queryByText('% promedio sobre el costo')).not.toBeInTheDocument();
    expect(screen.queryByText('30.0 %')).not.toBeInTheDocument();
  });

  it('mostrarMargen: la columna va junto a Vendedor, "30.0 %" por fila, "-" para null y total en tfoot', async () => {
    fetchMargen();
    render(<ComisionesPanel mostrarMargen />);
    await screen.findByText('ANGELA');

    const thead = document.querySelector('thead') as HTMLElement;
    const ths = within(thead).getAllByRole('columnheader');
    expect(ths.map((t) => t.textContent)).toEqual([
      'Vendedor',
      '% promedio sobre el costo',
      'Notas facturadas',
      'Total vendido USD',
      '% comisión',
      'Comisión USD',
    ]);
    // La UI no recalcula: pinta el margen ya promediado por la API (30 %), no otro valor.
    expect(screen.getAllByText('30.0 %')).toHaveLength(2);
    expect(screen.getByText('-')).toBeInTheDocument();
    expect(screen.queryByText('39.4 %')).not.toBeInTheDocument();

    // Alineacion celda<->encabezado: cada fila tiene tantos td como th, y el 2º es el margen.
    const tbody = document.querySelector('tbody') as HTMLElement;
    const filas = within(tbody).getAllByRole('row');
    for (const fila of filas) {
      expect(within(fila).getAllByRole('cell')).toHaveLength(ths.length);
    }
    const celdasAngela = within(filas[0]).getAllByRole('cell');
    expect(celdasAngela[0]).toHaveTextContent('ANGELA');
    expect(celdasAngela[1]).toHaveTextContent('30.0 %');
    const celdasAnil = within(filas[1]).getAllByRole('cell');
    expect(celdasAnil[1]).toHaveTextContent('-');

    // Fila Total: 6 celdas (th) y el margen en la 2ª.
    const tfoot = document.querySelector('tfoot') as HTMLElement;
    const total = within(tfoot).getAllByRole('row')[0];
    const celdasTotal = within(total).getAllByRole('columnheader');
    expect(celdasTotal).toHaveLength(6);
    expect(celdasTotal[0]).toHaveTextContent('Total');
    expect(celdasTotal[1]).toHaveTextContent('30.0 %');
  });

  it('formatea sin toLocale* ni new Date (render determinista, D3)', () => {
    const fs = jest.requireActual<typeof import('fs')>('fs');
    const path = jest.requireActual<typeof import('path')>('path');
    const src = fs.readFileSync(
      path.join(process.cwd(), 'app', '(app)', 'vendedores', 'ComisionesPanel.tsx'),
      'utf8'
    );
    expect(src).not.toMatch(/toLocale/);
    expect(src).not.toMatch(/new Date/);
  });
});

describe('s14b: sin permiso para editar el % (puedeEditarPct=false)', () => {
  it('muestra el % como texto de solo lectura y no ofrece input ni Guardar', async () => {
    const fn = fetchMock();
    render(<ComisionesPanel puedeEditarPct={false} />);
    await screen.findByText('ANGELA');

    expect(screen.queryByLabelText('% de comisión')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
    expect(screen.getByText(/Comisión:\s*0\.50\s*%/)).toBeInTheDocument();
    expect(puts(fn)).toHaveLength(0);
  });

  it('cambiar de mes sigue funcionando y nunca hace PUT', async () => {
    const fn = fetchMock();
    render(<ComisionesPanel puedeEditarPct={false} />);
    await screen.findByText('ANGELA');

    fireEvent.change(inputMes(), { target: { value: '2026-10' } });
    expect(await screen.findByText(/octubre 2026/)).toBeInTheDocument();
    expect(fn.mock.calls.some((c) => String(c[0]).includes('mes=2026-10'))).toBe(true);
    expect(puts(fn)).toHaveLength(0);
  });

  it('la tabla, los totales y la exportacion se mantienen', async () => {
    render(<ComisionesPanel puedeEditarPct={false} />);
    await screen.findByText('ANGELA');
    expect(screen.getByText('ANIL CHANDNANI')).toBeInTheDocument();
    expect(screen.getAllByText('$10,980.10').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Exportar' })).toHaveAttribute(
      'href',
      '/api/vendedores/comisiones?mes=2026-11&formato=xlsx'
    );
  });
});

describe('guardar el % (R9)', () => {
  it('manda {mes, comision_pct} y pinta el informe recalculado que devuelve la API', async () => {
    const fn = await montar();
    fireEvent.change(inputPct(), { target: { value: '1' } });
    fireEvent.click(boton());

    await waitFor(() => expect(puts(fn)).toHaveLength(1));
    const body = JSON.parse(String((puts(fn)[0][1] as RequestInit).body));
    expect(body).toEqual({ mes: '2026-11', comision_pct: 1 });

    expect((await screen.findAllByText('$109.80')).length).toBeGreaterThan(0);
    expect(inputPct().value).toBe('1.00');
  });

  it('acepta coma decimal en el campo y la manda como numero', async () => {
    const fn = await montar();
    fireEvent.change(inputPct(), { target: { value: '1,5' } });
    fireEvent.click(boton());
    await waitFor(() => expect(puts(fn)).toHaveLength(1));
    const body = JSON.parse(String((puts(fn)[0][1] as RequestInit).body));
    expect(body.comision_pct).toBe(1.5);
  });

  it.each(['-1', '101', '0,555', 'abc', ''])('%p invalido: error visible, Guardar deshabilitado y sin PUT', async (valor) => {
    const fn = await montar();
    fireEvent.change(inputPct(), { target: { value: valor } });
    expect(screen.getByText(/Porcentaje inválido|Ingresa el porcentaje/)).toBeInTheDocument();
    expect(boton().disabled).toBe(true);
    fireEvent.click(boton());
    expect(puts(fn)).toHaveLength(0);
  });

  it('doble clic en Guardar hace un solo PUT', async () => {
    const fn = await montar();
    fireEvent.change(inputPct(), { target: { value: '1' } });
    fireEvent.click(boton());
    fireEvent.click(boton());
    await waitFor(() => expect(puts(fn)).toHaveLength(1));
    await screen.findAllByText('$109.80');
    expect(puts(fn)).toHaveLength(1);
  });

  it('si guardar falla avisa y deja reintentar', async () => {
    await montar({ putOk: false });
    fireEvent.change(inputPct(), { target: { value: '1' } });
    fireEvent.click(boton());
    expect(await screen.findByText(/No se pudo guardar el porcentaje/)).toBeInTheDocument();
    expect(boton().disabled).toBe(false);
  });
});

describe('aviso de exito al guardar el %', () => {
  it('si el PUT responde OK avisa "Comisión guardada", aunque el % no haya cambiado', async () => {
    await montar();
    fireEvent.click(boton());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Comisión guardada'));
  });

  it('si el PUT falla no avisa exito', async () => {
    await montar({ putOk: false });
    fireEvent.click(boton());
    await screen.findByText(/No se pudo guardar el porcentaje/);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
