/**
 * @jest-environment jsdom
 *
 * s28 S5 — Fase B: VendedoresClient alterna tabla <-> historial de codigo.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { primerDiaMesCL } from '@/lib/fechas';
import { VendedoresClient } from '@/app/(app)/vendedores/VendedoresClient';

const CODIGO = { empresa: 'vida', empresa_nombre: 'Vida Digital', codigo: 'A-610' };

function fila(nota: string, over: Record<string, unknown> = {}) {
  return {
    empresa: 'vida',
    empresa_nombre: 'Vida Digital',
    fecha_venta: '2026-11-09',
    nota,
    cliente: 'MILENKA',
    vendedor: 'PRAVIN',
    total_usd: 825,
    estado: 'facturada',
    visacion: '431033',
    fecha_facturacion: '2026-11-10',
    ...over,
  };
}

function respuestaNotas(notas: unknown[] = []) {
  return { notas, vendedores: ['PRAVIN'], total: notas.length, limit: 300 };
}

function historial() {
  return {
    codigo: 'A-610',
    empresa: 'vida',
    empresa_nombre: 'Vida Digital',
    ver_costo: true,
    precios: { precio_minimo: 12, precio_medio: 13, precio_maximo: 14, precio_medio_status: 'ok', total_ventas: 3, clientes_excluidos: 0 },
    grupos: [
      { vendedor: 'PRAVIN', filas: [{ fecha: '2026-11-20', nota: '002578', cliente: 'ANGELA', precio: 14, cajas: 2, costo: 11, porcentaje: 27.27 }] },
    ],
  };
}

const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

const esFiltros = (url: string) => url.startsWith('/api/vendedores/filtros');
const esBuscar = (url: string) => url.startsWith('/api/vendedores/buscar');
const esHistorial = (url: string) => url.startsWith('/api/vendedores/historial');
const llamadas = (fn: jest.Mock, match: (url: string) => boolean) =>
  fn.mock.calls.filter((c) => match(String(c[0])));
const notasCalls = (fn: jest.Mock) =>
  fn.mock.calls.filter((c) => !esFiltros(String(c[0])) && !esBuscar(String(c[0])) && !esHistorial(String(c[0])));

function fetchMock(codigos: unknown[] = [CODIGO], notas: unknown[] = [fila('002514')]) {
  const fn = jest.fn((url: string, init?: RequestInit) => {
    if (esFiltros(String(url))) {
      if (init?.method === 'PUT') return ok({ filtros: {} });
      return ok({ filtros: null });
    }
    if (esBuscar(String(url))) return ok({ codigos, notas: [fila('002578')] });
    if (esHistorial(String(url))) return ok(historial());
    return ok(respuestaNotas(notas));
  });
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

const combo = () =>
  screen.getByRole('combobox', { name: 'Buscar por N° de nota, cliente o código de producto' });
const inputDesde = () => screen.getByLabelText('Fecha desde') as HTMLInputElement;

async function abrirHistorial() {
  fireEvent.change(combo(), { target: { value: 'A-610' } });
  await act(async () => {
    jest.advanceTimersByTime(250);
  });
  fireEvent.click(screen.getByRole('option', { name: /Historial del código/ }));
  await screen.findByText('Historial de código');
  await screen.findByText('Mínimo');
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe('historial en VendedoresClient', () => {
  it('reemplaza filtros, tabla y paginacion; Volver restaura el estado previo', async () => {
    const fn = fetchMock();
    render(<VendedoresClient buscadorActivo buscadorCodigoActivo />);
    await waitFor(() => expect(notasCalls(fn)).toHaveLength(1));
    expect(screen.getByText('N° visación')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Paginación de notas' })).toBeInTheDocument();

    await abrirHistorial();

    expect(screen.queryByLabelText('Fecha desde')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText('N° visación')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Paginación de notas' })).toBeNull();
    expect(combo()).toBeInTheDocument();
    expect(screen.getByText('Mínimo')).toBeInTheDocument();

    const pedido = llamadas(fn, esHistorial);
    expect(pedido).toHaveLength(1);
    const params = new URL(String(pedido[0][0]), 'http://localhost').searchParams;
    expect(params.get('codigo')).toBe('A-610');
    expect(params.get('empresaSlug')).toBe('vida');

    fireEvent.click(screen.getByRole('button', { name: 'Volver a la tabla de notas' }));

    expect(screen.queryByText('Historial de código')).toBeNull();
    expect(inputDesde()).toHaveValue(primerDiaMesCL());
    expect(screen.getByText('N° visación')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Paginación de notas' })).toBeInTheDocument();
    expect(notasCalls(fn)).toHaveLength(1);
  });

  it('mientras carga los filtros solo se ve el aviso y el buscador, sin controles ni tabla', async () => {
    let resolverFiltros!: (v: unknown) => void;
    const fn = jest.fn((url: string, init?: RequestInit) => {
      if (esFiltros(String(url)) && init?.method !== 'PUT') {
        return new Promise((r) => {
          resolverFiltros = r;
        });
      }
      if (esFiltros(String(url))) return ok({ filtros: {} });
      return ok(respuestaNotas());
    });
    global.fetch = fn as unknown as typeof fetch;

    render(<VendedoresClient buscadorActivo buscadorCodigoActivo />);

    expect(screen.getByText('Cargando filtros...')).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toBeInTheDocument();
    expect(screen.queryByLabelText('Fecha desde')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText('N° visación')).toBeNull();
    expect(screen.queryByText('Historial de código')).toBeNull();

    await act(async () => {
      resolverFiltros({ ok: true, status: 200, json: async () => ({ filtros: null }) });
    });
    expect(await screen.findByLabelText('Fecha desde')).toBeInTheDocument();
  });

  it('sin codigos (bandera apagada) no ofrece historial ni consulta el endpoint', async () => {
    const fn = fetchMock([], [fila('002514')]);
    render(<VendedoresClient buscadorActivo buscadorCodigoActivo />);
    await waitFor(() => expect(notasCalls(fn)).toHaveLength(1));

    fireEvent.change(combo(), { target: { value: 'A-610' } });
    await act(async () => {
      jest.advanceTimersByTime(250);
    });

    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
    expect(screen.queryByText(/Historial del código/)).toBeNull();
    expect(llamadas(fn, esHistorial)).toHaveLength(0);
    expect(screen.getByText('N° visación')).toBeInTheDocument();
    expect(screen.queryByText('Historial de código')).toBeNull();
  });
});
