/**
 * @jest-environment jsdom
 *
 * s28 S4 — Fase B: panel "Historial de codigo".
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { HistorialCodigo } from '@/app/(app)/vendedores/HistorialCodigo';

type FilaH = {
  fecha: string;
  nota: string;
  cliente: string | null;
  precio: number;
  cajas: number;
  costo?: number;
  porcentaje?: number | null;
};

function filaH(over: Partial<FilaH> = {}): FilaH {
  return { fecha: '2026-11-20', nota: '002578', cliente: 'ANGELA', precio: 14, cajas: 2, costo: 11, porcentaje: 27.27, ...over };
}

const PRECIOS = {
  precio_minimo: 12,
  precio_medio: 13,
  precio_maximo: 14,
  precio_medio_status: 'ok',
  total_ventas: 7,
  clientes_excluidos: 2,
};

function respuesta(over: Record<string, unknown> = {}) {
  return {
    codigo: 'A-610',
    empresa: 'vida',
    empresa_nombre: 'Vida Digital',
    ver_costo: true,
    precios: PRECIOS,
    grupos: [{ vendedor: 'PRAVIN', filas: [filaH()] }],
    ...over,
  };
}

const okJson = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

function mockHistorial(handler: (url: string) => Promise<unknown>) {
  const fn = jest.fn((url: string) => handler(String(url)));
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

const paramsDe = (url: string) => new URL(url, 'http://localhost');

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe('historial: encabezado y precios', () => {
  it('muestra titulo, codigo mono, empresa y los tres tiles con formatUSD', async () => {
    const fn = mockHistorial(() => okJson(respuesta()));
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    await screen.findByText('Mínimo');
    expect(screen.getByText('Historial de código')).toBeInTheDocument();
    expect(screen.getByText('A-610')).toHaveClass('font-mono');
    expect(screen.getByText(/Vida Digital/)).toBeInTheDocument();

    expect(screen.getByText('Mínimo').parentElement).toHaveTextContent('$12.00');
    expect(screen.getByText('Medio').parentElement).toHaveTextContent('$13.00');
    expect(screen.getByText('Máximo').parentElement).toHaveTextContent('$14.00');

    const params = paramsDe(String(fn.mock.calls[0][0]));
    expect(params.pathname).toBe('/api/vendedores/historial');
    expect(params.searchParams.get('codigo')).toBe('A-610');
    expect(params.searchParams.get('empresaSlug')).toBe('vida');
  });

  it.each([
    ['sin_variacion', /mismo precio/i],
    ['solo_dos', /dos precios/i],
    ['empate', /empatan/i],
  ])('medio — con explicacion cuando el estado es %s', async (status, explicacion) => {
    mockHistorial(() => okJson(respuesta({ precios: { ...PRECIOS, precio_medio: null, precio_medio_status: status } })));
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    await screen.findByText('Medio');
    const tile = screen.getByText('Medio').parentElement!;
    expect(tile).toHaveTextContent('—');
    expect(tile).toHaveTextContent(explicacion);
  });
});

describe('historial: estados', () => {
  it('cargando: muestra el aviso mientras espera la respuesta', async () => {
    let resolver!: (v: unknown) => void;
    mockHistorial(() => new Promise((r) => { resolver = r; }));
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    expect(screen.getByText('Cargando...')).toBeInTheDocument();
    expect(screen.queryByText('Mínimo')).not.toBeInTheDocument();

    await act(async () => {
      resolver({ ok: true, status: 200, json: async () => respuesta() });
    });
    expect(screen.getByText('Mínimo')).toBeInTheDocument();
  });

  it('error: mensaje y Reintentar vuelve a consultar', async () => {
    let intento = 0;
    const fn = mockHistorial(() => {
      intento += 1;
      return intento === 1 ? Promise.reject(new Error('boom')) : okJson(respuesta());
    });
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    expect(await screen.findByText('No se pudo cargar el historial')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Mínimo')).toBeInTheDocument();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('vacio: sin ventas registradas', async () => {
    mockHistorial(() =>
      okJson(respuesta({
        precios: { precio_minimo: null, precio_medio: null, precio_maximo: null, precio_medio_status: 'sin_ventas', total_ventas: 0, clientes_excluidos: 0 },
        grupos: [],
      }))
    );
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    expect(await screen.findByText('Sin ventas registradas para este código.')).toBeInTheDocument();
    expect(screen.queryByText('Mínimo')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volver a la tabla de notas' })).toBeInTheDocument();
  });
});

describe('historial: bloques por vendedor', () => {
  it('admin: 4 columnas con % sobre el costo y su etiqueta larga', async () => {
    mockHistorial(() => okJson(respuesta()));
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    const tabla = (await screen.findAllByRole('table'))[0];
    const cabeceras = within(tabla).getAllByRole('columnheader');
    expect(cabeceras).toHaveLength(4);
    expect(within(tabla).getByRole('columnheader', { name: 'Cliente' })).toBeInTheDocument();
    expect(within(tabla).getByRole('columnheader', { name: 'Precio de venta' })).toBeInTheDocument();
    expect(within(tabla).getByRole('columnheader', { name: 'Cantidad de cajas' })).toBeInTheDocument();

    const pct = within(tabla).getByRole('columnheader', { name: '% de ganancia sobre el costo' });
    expect(pct).toHaveTextContent('% sobre el costo');
    expect(pct).toHaveAttribute('title', '% de ganancia sobre el costo');
  });

  it('vendedor: 3 columnas, sin costo ni ganancia', async () => {
    mockHistorial(() => okJson(respuesta({
      ver_costo: false,
      grupos: [{ vendedor: 'PRAVIN', filas: [{ fecha: '2026-11-20', nota: '002578', cliente: 'ANGELA', precio: 14, cajas: 2 }] }],
    })));
    const { container } = render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    const tabla = (await screen.findAllByRole('table'))[0];
    expect(within(tabla).getAllByRole('columnheader')).toHaveLength(3);
    expect(container.textContent).not.toMatch(/costo|ganancia/i);
  });

  it('sin vendedor, cliente nulo, cajas deterministas y rastro de la nota', async () => {
    mockHistorial(() => okJson(respuesta({
      grupos: [
        { vendedor: 'PRAVIN', filas: [filaH()] },
        { vendedor: 'Sin vendedor', filas: [filaH({ fecha: '2026-11-18', nota: '002600', cliente: null, precio: 12, cajas: 1.5, costo: 0, porcentaje: null }), filaH({ fecha: '2026-11-17', nota: '002601', cliente: 'LUIS', precio: 12, cajas: 0, costo: 10, porcentaje: 20 })] },
      ],
    })));
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    expect(await screen.findByRole('heading', { name: 'Sin vendedor' })).toBeInTheDocument();

    const conCliente = screen.getByTitle('Nota 002578 · 20-11-2026');
    expect(within(conCliente).getAllByRole('cell')[3]).toHaveTextContent('2');
    expect(within(conCliente).getAllByRole('cell')[2]).toHaveTextContent('27.27 %');

    const sinCliente = screen.getByTitle('Nota 002600 · 18-11-2026');
    const celdas = within(sinCliente).getAllByRole('cell');
    expect(celdas[0]).toHaveTextContent('—');
    expect(celdas[2]).toHaveTextContent('—');
    expect(celdas[3]).toHaveTextContent('1.50');

    const cero = screen.getByTitle('Nota 002601 · 17-11-2026');
    expect(within(cero).getAllByRole('cell')[3]).toHaveTextContent('0');
  });

  it('volver: boton de 48x48 que llama onVolver', async () => {
    mockHistorial(() => okJson(respuesta()));
    const onVolver = jest.fn();
    render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={onVolver} />);

    const boton = await screen.findByRole('button', { name: 'Volver a la tabla de notas' });
    expect(boton).toHaveClass('min-h-12', 'min-w-12');
    fireEvent.click(boton);
    expect(onVolver).toHaveBeenCalledTimes(1);
  });
});

describe('historial: layout y determinismo', () => {
  it('grilla md:2 (sin xl:3) y tabla con scroll propio dentro de cada bloque', async () => {
    mockHistorial(() => okJson(respuesta({ grupos: [{ vendedor: 'PRAVIN', filas: [filaH()] }, { vendedor: 'OTRO', filas: [filaH({ nota: '002579' })] }] })));
    const { container } = render(<HistorialCodigo empresa="vida" codigo="A-610" onVolver={jest.fn()} />);

    const grilla = (await screen.findByRole('heading', { name: 'PRAVIN' })).closest('section')!.parentElement!;
    expect(grilla.className).toContain('md:grid-cols-2');
    // 3 columnas no caben 4 columnas legibles (~420 px): bajar a 2, nunca desbordar.
    expect(grilla.className).not.toContain('xl:grid-cols-3');
    expect(grilla.className).toContain('gap-6');

    for (const tabla of Array.from(container.querySelectorAll('table'))) {
      expect(tabla.className).toContain('w-full');
      const wrapper = tabla.closest('.overflow-x-auto');
      expect(wrapper).not.toBeNull();
      expect(wrapper!.className).toContain('overflow-y-auto');
      expect(wrapper!.className).toContain('max-h-[32rem]');
    }
  });

  it('el codigo fuente no usa Date ni toLocale*', () => {
    const fuente = fs.readFileSync(
      path.join(process.cwd(), 'app', '(app)', 'vendedores', 'HistorialCodigo.tsx'),
      'utf8'
    );
    expect(fuente).not.toMatch(/new Date\s*\(/);
    expect(fuente).not.toMatch(/toLocale(String|DateString|TimeString)?\s*\(/);
  });
});
