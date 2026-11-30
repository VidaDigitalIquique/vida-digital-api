/**
 * @jest-environment jsdom
 *
 * s28-3 S4 — Fase B: contratos de CSS que evitan el desborde del panel
 * "Historial de codigo" (QA-S28-02/06/07, EXP-1/EXP-2).
 *
 * jsdom no calcula layout: fijamos la estructura que impide que un bloque
 * crezca por encima de su columna y que la pagina haga scroll horizontal.
 */
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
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
  precio_medio_status: 'ok' as const,
  total_ventas: 7,
  clientes_excluidos: 2,
};

function respuesta(over: Record<string, unknown> = {}) {
  return {
    codigo: 'GS-002',
    empresa: 'vida',
    empresa_nombre: 'Vida Digital',
    ver_costo: true,
    precios: PRECIOS,
    grupos: [{ vendedor: 'PRAVIN', filas: [filaH()] }],
    ...over,
  };
}

const okJson = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

function mockHistorial(body: unknown) {
  global.fetch = jest.fn(() => okJson(body)) as unknown as typeof fetch;
}

async function renderCon(body: unknown) {
  mockHistorial(body);
  const { container } = render(<HistorialCodigo empresa="vida" codigo="GS-002" onVolver={jest.fn()} />);
  await screen.findAllByRole('table');
  return container;
}

const bloqueDe = (vendedor: string) =>
  screen.getByRole('heading', { name: vendedor }).closest('section') as HTMLElement;

afterEach(cleanup);

describe('historial layout: cada bloque se encoge dentro de su columna', () => {
  it('todo bloque por vendedor tiene min-w-0', async () => {
    await renderCon(respuesta({
      grupos: [
        { vendedor: 'PRAVIN', filas: [filaH()] },
        { vendedor: 'ANIL CHANDNANI', filas: [filaH({ nota: '002579' })] },
      ],
    }));

    for (const vendedor of ['PRAVIN', 'ANIL CHANDNANI']) {
      expect(bloqueDe(vendedor).className).toContain('min-w-0');
    }
  });

  it('s29: la tabla ya no tiene scroll vertical ni altura acotada; solo overflow-x-auto de red', async () => {
    // Cambiado POR PEDIDO (s29): todas las filas visibles, sin marcos dentro de
    // marcos. El bloque crece con su contenido y la pagina hace el scroll.
    const container = await renderCon(respuesta());

    const tablas = Array.from(container.querySelectorAll('table'));
    expect(tablas).toHaveLength(1);

    const wrapper = tablas[0].parentElement as HTMLElement;
    expect(wrapper.tagName).toBe('DIV');
    expect(wrapper.className).toContain('overflow-x-auto');
    expect(wrapper.className).not.toContain('overflow-y-auto');
    expect(wrapper.className).not.toMatch(/max-h-/);
    expect(bloqueDe('PRAVIN').contains(wrapper)).toBe(true);
  });

  it('s29: el wrapper no puede recuperar max-h ni overflow-y-auto (anti-regresion)', async () => {
    const container = await renderCon(respuesta({
      grupos: [
        { vendedor: 'PRAVIN', filas: Array.from({ length: 30 }, (_, i) => filaH({ nota: String(1000 + i) })) },
      ],
    }));

    const wrapper = Array.from(container.querySelectorAll('table'))[0].parentElement as HTMLElement;
    expect(wrapper.className).not.toMatch(/max-h-/);
    expect(wrapper.className).not.toContain('overflow-y-auto');
    // Las 30 filas estan en el DOM: nada queda oculto tras un scroll interno.
    expect(within(wrapper).getAllByRole('row')).toHaveLength(31);
  });

  it('s29: el encabezado deja de ser sticky (sin scroll interno no aporta) y conserva su fondo', async () => {
    await renderCon(respuesta());

    const tabla = screen.getAllByRole('table')[0];
    for (const cabecera of within(tabla).getAllByRole('columnheader')) {
      expect(cabecera.className).not.toContain('sticky');
      expect(cabecera.className).not.toContain('top-0');
      expect(cabecera.className).toMatch(/bg-zinc-50|bg-zinc-900/);
    }
  });
});

describe('historial layout: celdas que ya no desbordan', () => {
  it('la celda Cliente permite partir el nombre y no fuerza nowrap', async () => {
    await renderCon(respuesta({
      grupos: [{
        vendedor: 'PRAVIN',
        filas: [filaH({ cliente: 'COMERCIALIZADORA E IMPORTADORA CAS.SPA' })],
      }],
    }));

    const fila = screen.getByTitle('Nota 002578 · 20-11-2026');
    const cliente = within(fila).getAllByRole('cell')[0];
    expect(cliente).toHaveTextContent('COMERCIALIZADORA E IMPORTADORA CAS.SPA');
    expect(cliente.className).toContain('break-words');
    expect(cliente.className).toContain('sm:min-w-[8rem]');
    expect(cliente.className).not.toContain('whitespace-nowrap');
  });

  it('los encabezados de texto largo pueden partirse en dos lineas (sin nowrap)', async () => {
    mockHistorial(respuesta());
    render(<HistorialCodigo empresa="vida" codigo="GS-002" onVolver={jest.fn()} />);

    const tabla = (await screen.findAllByRole('table'))[0];
    for (const cabecera of within(tabla).getAllByRole('columnheader')) {
      expect(cabecera.className).not.toContain('whitespace-nowrap');
    }
    expect(within(tabla).getByRole('columnheader', { name: 'Cantidad de cajas' })).toBeInTheDocument();
    expect(within(tabla).getByRole('columnheader', { name: '% de ganancia sobre el costo' })).toBeInTheDocument();
  });

  it('las celdas numericas siguen sin partirse y con numeros tabulares', async () => {
    await renderCon(respuesta());

    const fila = screen.getByTitle('Nota 002578 · 20-11-2026');
    const celdas = within(fila).getAllByRole('cell');
    expect(celdas[1]).toHaveTextContent('$14.00');
    expect(celdas[1].className).toContain('whitespace-nowrap');
    expect(celdas[1].className).toContain('tabular-nums');
    expect(celdas[2]).toHaveTextContent('27.27 %');
    expect(celdas[2].className).toContain('whitespace-nowrap');
    expect(celdas[3]).toHaveTextContent('2');
    expect(celdas[3].className).toContain('whitespace-nowrap');
  });
});

describe('historial layout movil (390 px): las 4 columnas caen completas', () => {
  const clasesDe = (el: Element) => el.className.split(/\s+/);

  it('la tabla encoge la fuente en movil: text-xs y sm:text-sm', async () => {
    const container = await renderCon(respuesta());
    const tabla = container.querySelector('table') as HTMLElement;
    expect(clasesDe(tabla)).toContain('text-xs');
    expect(clasesDe(tabla)).toContain('sm:text-sm');
    expect(clasesDe(tabla)).not.toContain('text-sm');
  });

  it('Cliente usa px-2 en movil y px-3 desde sm', async () => {
    const container = await renderCon(respuesta());
    const tabla = container.querySelector('table') as HTMLElement;
    const thCliente = within(tabla).getByRole('columnheader', { name: 'Cliente' });
    const tdCliente = within(screen.getByTitle('Nota 002578 · 20-11-2026')).getAllByRole('cell')[0];
    for (const el of [thCliente, tdCliente]) {
      expect(clasesDe(el)).toContain('px-2');
      expect(clasesDe(el)).toContain('sm:px-3');
      expect(clasesDe(el)).not.toContain('px-3');
      expect(clasesDe(el)).not.toContain('px-1.5');
    }
  });

  it('las celdas y encabezados numericos aprietan el padding en movil: px-1.5 y sm:px-3', async () => {
    // s28-7 (QA-S28-07): con px-2 en movil la tabla seguia ~10-20 px mas ancha
    // que el bloque y el borde derecho cortaba "Cantidad de cajas". px-1.5 (12 px
    // por celda) devuelve ese margen; desde sm vuelve el aire de px-3.
    const container = await renderCon(respuesta());
    const tabla = container.querySelector('table') as HTMLElement;
    const fila = screen.getByTitle('Nota 002578 · 20-11-2026');
    const numericos = [
      within(tabla).getByRole('columnheader', { name: 'Precio de venta' }),
      within(tabla).getByRole('columnheader', { name: '% de ganancia sobre el costo' }),
      within(tabla).getByRole('columnheader', { name: 'Cantidad de cajas' }),
      ...within(fila).getAllByRole('cell').slice(1),
    ];
    for (const el of numericos) {
      expect(clasesDe(el)).toContain('px-1.5');
      expect(clasesDe(el)).toContain('sm:px-3');
      expect(clasesDe(el)).not.toContain('px-2');
      expect(clasesDe(el)).not.toContain('px-3');
    }
  });

  it('la celda Cliente tiene piso legible en movil: min-w-[6rem] y sm:min-w-[8rem]', async () => {
    // s28-6 (QA-S28-07): sin piso, Cliente se encogia hasta ~60 px y partia
    // nombres cortos a mitad de palabra ("AMBAR GERONIM/O"). s28-7 lo baja de
    // 7.5rem a 6rem (96 px) para dar ~40 px de margen real al borde derecho.
    await renderCon(respuesta());
    const cliente = within(screen.getByTitle('Nota 002578 · 20-11-2026')).getAllByRole('cell')[0];
    expect(clasesDe(cliente)).toContain('min-w-[6rem]');
    expect(clasesDe(cliente)).toContain('sm:min-w-[8rem]');
    expect(clasesDe(cliente)).not.toContain('min-w-[7.5rem]');
    expect(clasesDe(cliente)).not.toContain('min-w-[8rem]');
  });

  it('los encabezados numericos tienen min-w-[3rem] y no caen en 3 lineas', async () => {
    // "Precio de venta" caia en "Precio / de / venta" (QA-S28-07) porque la
    // columna encogia bajo ~50 px. s28-7 baja el piso a 3rem (48 px): con
    // px-1.5 el min-content real del texto ya supera ese piso, no lo fuerza.
    const container = await renderCon(respuesta());
    const tabla = container.querySelector('table') as HTMLElement;
    for (const nombre of ['Precio de venta', '% de ganancia sobre el costo', 'Cantidad de cajas']) {
      expect(clasesDe(within(tabla).getByRole('columnheader', { name: nombre }))).toContain('min-w-[3rem]');
      expect(clasesDe(within(tabla).getByRole('columnheader', { name: nombre }))).not.toContain('min-w-[3.5rem]');
    }
    expect(clasesDe(within(tabla).getByRole('columnheader', { name: 'Cliente' }))).not.toContain('min-w-[3rem]');
  });

  it('el th de Cliente no toma el piso de la celda', async () => {
    const container = await renderCon(respuesta());
    const tabla = container.querySelector('table') as HTMLElement;
    expect(clasesDe(within(tabla).getByRole('columnheader', { name: 'Cliente' }))).not.toContain('min-w-[6rem]');
  });

  it('la celda Cliente parte palabras largas con [overflow-wrap:anywhere]', async () => {
    // break-words (overflow-wrap: break-word) NO reduce el ancho minimo de la
    // celda: una palabra en mayusculas como COMERCIALIZADORA fija un min-content
    // de ~128 px y empuja la tabla fuera de los ~324 px. anywhere si reduce el
    // min-content, y es lo que deja caer las 4 columnas completas.
    await renderCon(respuesta({
      grupos: [{
        vendedor: 'PRAVIN',
        filas: [filaH({ cliente: 'COMERCIALIZADORA E IMPORTADORA CAS.SPA' })],
      }],
    }));

    const fila = screen.getByTitle('Nota 002578 · 20-11-2026');
    const cliente = within(fila).getAllByRole('cell')[0];
    expect(clasesDe(cliente)).toContain('[overflow-wrap:anywhere]');
    // La celda mantiene break-words (no se debilita el contrato previo).
    expect(clasesDe(cliente)).toContain('break-words');
  });

  it('la tabla conserva table-layout auto: los valores nowrap caben sin recortarse', async () => {
    // Con anywhere el min-content de las 4 columnas suma ~212 px (< 324 px),
    // asi que la tabla auto encoge sola y el sobrante lo absorbe Cliente.
    // table-fixed dimensionaria por el ancho declarado e ignoraria el contenido:
    // "24.56 %" o "$15.00" podrian salirse de su columna.
    const container = await renderCon(respuesta());
    const tabla = container.querySelector('table') as HTMLElement;
    expect(clasesDe(tabla)).not.toContain('table-fixed');
  });
});

describe('historial layout: columnas del grid y de la tabla', () => {
  it('la grilla usa md:2 y NO xl:3 (con 3 columnas no caben 4 columnas legibles)', async () => {
    await renderCon(respuesta({
      grupos: [
        { vendedor: 'PRAVIN', filas: [filaH()] },
        { vendedor: 'ANIL CHANDNANI', filas: [filaH({ nota: '002579' })] },
      ],
    }));

    const grilla = bloqueDe('PRAVIN').parentElement as HTMLElement;
    expect(grilla.className).toContain('md:grid-cols-2');
    expect(grilla.className).not.toContain('xl:grid-cols-3');
  });

  it('admin: 4 columnas; vendedor: 3 columnas sin costo', async () => {
    const admin = await renderCon(respuesta());
    expect(within(admin.querySelector('table') as HTMLElement).getAllByRole('columnheader')).toHaveLength(4);
    cleanup();

    const vendedor = await renderCon(respuesta({
      ver_costo: false,
      grupos: [{ vendedor: 'PRAVIN', filas: [{ fecha: '2026-11-20', nota: '002578', cliente: 'ANGELA', precio: 14, cajas: 2 }] }],
    }));
    expect(within(vendedor.querySelector('table') as HTMLElement).getAllByRole('columnheader')).toHaveLength(3);
  });
});
