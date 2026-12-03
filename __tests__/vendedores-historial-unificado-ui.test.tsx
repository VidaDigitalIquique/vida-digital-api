/**
 * @jest-environment jsdom
 *
 * s31-2 — Fase B: Historial de codigo unificado (empresa 'todas'), solo UI con JSON mockeado.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { HistorialCodigo } from '@/app/(app)/vendedores/HistorialCodigo';
import { BuscadorNotas } from '@/app/(app)/vendedores/BuscadorNotas';

const PRECIOS = {
  precio_minimo: 12, precio_medio: 13, precio_maximo: 14,
  precio_medio_status: 'ok', total_ventas: 2, clientes_excluidos: 0,
};

function fila(over: Record<string, unknown> = {}) {
  return {
    fecha: '2026-11-20', nota: '001001', empresa: 'vida', empresa_nombre: 'Vida Digital',
    cliente: 'ANGELA', precio: 14, cajas: 2, costo: 11, porcentaje: 27.27, ...over,
  };
}

function respuesta(over: Record<string, unknown> = {}) {
  return {
    codigo: 'AB-1', empresa: 'todas', empresa_nombre: 'Vida Digital y SANJH', ver_costo: true,
    imagen_url: 'https://res.cloudinary.com/demo/image/upload/ab1.jpeg', precios: PRECIOS,
    grupos: [{
      vendedor: 'PRAVIN',
      filas: [fila(), fila({ empresa: 'sanjh', empresa_nombre: 'SANJH' })],
    }],
    ...over,
  };
}

function mockFetch(body: unknown) {
  const fn = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => body }));
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

async function montar(body: unknown = respuesta()) {
  const fn = mockFetch(body);
  render(<HistorialCodigo empresa="todas" codigo="AB-1" onVolver={() => {}} />);
  await act(async () => {});
  return fn;
}

afterEach(() => cleanup());

describe('HistorialCodigo con empresa todas', () => {
  it('15: muestra las columnas Nota de venta y Empresa; con vida no', async () => {
    await montar();
    expect(screen.getByRole('columnheader', { name: 'Nota de venta' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Empresa' })).toBeTruthy();
    cleanup();
    mockFetch(respuesta({ empresa: 'vida', imagen_url: undefined }));
    render(<HistorialCodigo empresa="vida" codigo="AB-1" onVolver={() => {}} />);
    await act(async () => {});
    expect(screen.queryByRole('columnheader', { name: 'Nota de venta' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Empresa' })).toBeNull();
  });

  it('16: misma nota en dos empresas no genera warning de key duplicada', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await montar();
    const dup = spy.mock.calls.filter((c) => String(c[0]).includes('same key'));
    spy.mockRestore();
    expect(dup).toHaveLength(0);
    expect(screen.getAllByTestId('fila-historial')).toHaveLength(2);
  });

  it('17: ver_costo false oculta la columna % sobre el costo', async () => {
    await montar(respuesta({ ver_costo: false }));
    expect(screen.queryByRole('columnheader', { name: /% sobre el costo|% de ganancia/ })).toBeNull();
  });

  it('18: con imagen_url hay img con alt; con null, Sin imagen', async () => {
    await montar();
    expect(screen.getByAltText('Imagen del producto AB-1')).toBeTruthy();
    cleanup();
    await montar(respuesta({ imagen_url: null }));
    expect(screen.getByText('Sin imagen')).toBeTruthy();
    expect(screen.queryByAltText('Imagen del producto AB-1')).toBeNull();
  });

  it('18b: con vida no se muestra imagen ni placeholder', async () => {
    mockFetch(respuesta({ empresa: 'vida' }));
    render(<HistorialCodigo empresa="vida" codigo="AB-1" onVolver={() => {}} />);
    await act(async () => {});
    expect(screen.queryByText('Sin imagen')).toBeNull();
    expect(screen.queryByAltText('Imagen del producto AB-1')).toBeNull();
  });

  it('19: fetch con empresaSlug=todas', async () => {
    const fn = await montar();
    const url = String((fn.mock.calls[0] as unknown[])[0]);
    expect(new URL(url, 'http://localhost').searchParams.get('empresaSlug')).toBe('todas');
  });

  it('empresa de cada fila visible dentro de su fila', async () => {
    await montar();
    const [f1, f2] = screen.getAllByTestId('fila-historial');
    expect(within(f1).getAllByText('Vida Digital').length).toBeGreaterThan(0);
    expect(within(f2).getAllByText('SANJH').length).toBeGreaterThan(0);
  });

  it('tablas en una sola columna con todas; vida conserva md:grid-cols-2', async () => {
    await montar();
    expect(screen.getByTestId('grupos-historial').className).not.toContain('md:grid-cols-2');
    cleanup();
    mockFetch(respuesta({ empresa: 'vida' }));
    render(<HistorialCodigo empresa="vida" codigo="AB-1" onVolver={() => {}} />);
    await act(async () => {});
    expect(screen.getByTestId('grupos-historial').className).toContain('md:grid-cols-2');
  });
});

describe('BuscadorNotas con opcion unica', () => {
  it('20: ofrece la opcion todas y llama onVerHistorial(todas, codigo)', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(() => Promise.resolve({
      ok: true, status: 200,
      json: async () => ({ codigos: [{ empresa: 'todas', empresa_nombre: 'Vida Digital y SANJH', codigo: 'AB-1' }], notas: [] }),
    })) as unknown as typeof fetch;
    const onVerHistorial = jest.fn();
    render(<BuscadorNotas puedeVerDetalle={false} onVerHistorial={onVerHistorial} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'AB-1' } });
    await act(async () => { jest.advanceTimersByTime(250); });
    fireEvent.click(screen.getByText(/Historial del código «AB-1» · Vida Digital y SANJH/));
    expect(onVerHistorial).toHaveBeenCalledWith('todas', 'AB-1');
    jest.useRealTimers();
  });
});
