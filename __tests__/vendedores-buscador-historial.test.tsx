/**
 * @jest-environment jsdom
 *
 * s28 S5 — Fase B: el buscador ofrece "Historial del codigo" como primera opcion.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BuscadorNotas } from '@/app/(app)/vendedores/BuscadorNotas';

const ETIQUETA = 'Buscar por N° de nota, cliente o código de producto';

type Codigo = { empresa: 'vida' | 'sanjh'; empresa_nombre: string; codigo: string };

function fila(over: Record<string, unknown> = {}) {
  return {
    empresa: 'vida',
    nota: '002578',
    fecha: '2026-11-20',
    cliente: 'ANGELA',
    total: 1234.5,
    estado: 'Facturada',
    ...over,
  };
}

const CODIGO: Codigo = { empresa: 'vida', empresa_nombre: 'Vida Digital', codigo: 'A-610' };

const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

const input = () => screen.getByRole('combobox', { name: ETIQUETA });
const opciones = () => screen.queryAllByRole('option');

async function buscar(valor = 'A-610') {
  fireEvent.change(input(), { target: { value: valor } });
  await act(async () => {
    jest.advanceTimersByTime(250);
  });
}

function montar(props: React.ComponentProps<typeof BuscadorNotas>) {
  render(<BuscadorNotas {...props} />);
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe('lista unica: codigos primero, notas despues', () => {
  it('la opcion de historial es la primera y muestra el codigo y la empresa', async () => {
    global.fetch = jest.fn(() => ok({ codigos: [CODIGO], notas: [fila()] })) as unknown as typeof fetch;
    montar({ puedeVerDetalle: true, onVerDetalle: jest.fn(), onVerHistorial: jest.fn(), buscadorCodigoActivo: true });

    await buscar();
    const lista = opciones();
    expect(lista).toHaveLength(2);
    expect(lista[0]).toHaveTextContent('Historial del código «A-610» · Vida Digital');
    expect(lista[0].id).toBe('buscador-nota-op-0');
    expect(lista[1]).toHaveTextContent('002578');
    expect(lista[1].id).toBe('buscador-nota-op-1');
  });

  it('Enter sobre la opcion de historial llama onVerHistorial, no onVerDetalle', async () => {
    global.fetch = jest.fn(() => ok({ codigos: [CODIGO], notas: [fila()] })) as unknown as typeof fetch;
    const onVerDetalle = jest.fn();
    const onVerHistorial = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle, onVerHistorial, buscadorCodigoActivo: true });

    await buscar();
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input()).toHaveAttribute('aria-activedescendant', 'buscador-nota-op-0');
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onVerHistorial).toHaveBeenCalledWith('vida', 'A-610');
    expect(onVerDetalle).not.toHaveBeenCalled();
    expect(input()).toHaveAttribute('aria-expanded', 'false');
  });

  it('ArrowDown recorre historial y nota; Enter en la nota abre el detalle', async () => {
    global.fetch = jest.fn(() => ok({ codigos: [CODIGO], notas: [fila()] })) as unknown as typeof fetch;
    const onVerDetalle = jest.fn();
    const onVerHistorial = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle, onVerHistorial, buscadorCodigoActivo: true });

    await buscar();
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input()).toHaveAttribute('aria-activedescendant', 'buscador-nota-op-1');
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(input()).toHaveAttribute('aria-activedescendant', 'buscador-nota-op-0');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onVerDetalle).toHaveBeenCalledWith('vida', '002578');
    expect(onVerHistorial).not.toHaveBeenCalled();
  });

  it('clic en la opcion de historial llama onVerHistorial', async () => {
    global.fetch = jest.fn(() => ok({ codigos: [CODIGO], notas: [fila()] })) as unknown as typeof fetch;
    const onVerHistorial = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle: jest.fn(), onVerHistorial, buscadorCodigoActivo: true });

    await buscar();
    fireEvent.click(screen.getByRole('option', { name: /Historial del código/ }));
    expect(onVerHistorial).toHaveBeenCalledWith('vida', 'A-610');
  });

  it('sin la prop onVerHistorial no aparece la opcion aunque el servidor mande codigos', async () => {
    global.fetch = jest.fn(() => ok({ codigos: [CODIGO], notas: [fila()] })) as unknown as typeof fetch;
    const onVerDetalle = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle, buscadorCodigoActivo: true });

    await buscar();
    expect(opciones()).toHaveLength(1);
    expect(screen.queryByText(/Historial del código/)).toBeNull();
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onVerDetalle).toHaveBeenCalledWith('vida', '002578');
  });

  it('s29: Enter sin resaltado abre el primer Historial y no el detalle', async () => {
    global.fetch = jest.fn(() => ok({ codigos: [CODIGO], notas: [fila()] })) as unknown as typeof fetch;
    const onVerDetalle = jest.fn();
    const onVerHistorial = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle, onVerHistorial, buscadorCodigoActivo: true });

    await buscar();
    const noPrevenido = fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onVerHistorial).toHaveBeenCalledWith('vida', 'A-610');
    expect(onVerDetalle).not.toHaveBeenCalled();
    expect(input()).toHaveAttribute('aria-expanded', 'false');
    // El Enter se consume porque abrio algo (fireEvent devuelve false si hubo preventDefault).
    expect(noPrevenido).toBe(false);
  });

  it('s29: con dos codigos, Enter sin resaltado abre el primero', async () => {
    const segundo: Codigo = { empresa: 'sanjh', empresa_nombre: 'SANJH', codigo: 'B-902' };
    global.fetch = jest.fn(() => ok({ codigos: [CODIGO, segundo], notas: [fila()] })) as unknown as typeof fetch;
    const onVerHistorial = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle: jest.fn(), onVerHistorial, buscadorCodigoActivo: true });

    await buscar();
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onVerHistorial).toHaveBeenCalledTimes(1);
    expect(onVerHistorial).toHaveBeenCalledWith('vida', 'A-610');
  });

  it('s29: sin codigos (busqueda por nota) Enter no abre nada ni consume la tecla', async () => {
    global.fetch = jest.fn(() => ok({ notas: [fila()] })) as unknown as typeof fetch;
    const onVerDetalle = jest.fn();
    const onVerHistorial = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle, onVerHistorial, buscadorCodigoActivo: true });

    await buscar('002578');
    const noPrevenido = fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onVerHistorial).not.toHaveBeenCalled();
    expect(onVerDetalle).not.toHaveBeenCalled();
    expect(input()).toHaveAttribute('aria-expanded', 'true');
    // Sin nada que abrir, el comportamiento previo queda intacto: no se consume el Enter.
    expect(noPrevenido).toBe(true);
  });

  it('s29 regresion: con una nota resaltada Enter abre esa nota (sin codigos)', async () => {
    global.fetch = jest.fn(() => ok({ notas: [fila()] })) as unknown as typeof fetch;
    const onVerDetalle = jest.fn();
    montar({ puedeVerDetalle: true, onVerDetalle, onVerHistorial: jest.fn(), buscadorCodigoActivo: true });

    await buscar('002578');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onVerDetalle).toHaveBeenCalledWith('vida', '002578');
  });

  it('dos busquedas rapidas no mezclan respuestas', async () => {
    const pendientes: Array<(v: unknown) => void> = [];
    global.fetch = jest.fn(() => new Promise((r) => pendientes.push(r))) as unknown as typeof fetch;
    montar({ puedeVerDetalle: true, onVerDetalle: jest.fn(), onVerHistorial: jest.fn(), buscadorCodigoActivo: true });

    await buscar('aa');
    await buscar('bb');
    expect(pendientes).toHaveLength(2);

    await act(async () => {
      pendientes[1](ok({ codigos: [], notas: [fila({ nota: 'B-200' })] }));
    });
    await act(async () => {
      pendientes[0](ok({ codigos: [CODIGO], notas: [fila({ nota: 'A-100' })] }));
    });

    expect(screen.getByText('B-200')).toBeInTheDocument();
    expect(screen.queryByText('A-100')).toBeNull();
    expect(screen.queryByText(/Historial del código/)).toBeNull();
  });
});
