/**
 * @jest-environment jsdom
 *
 * s31-3 — Fase B: contratos de clases del pulido de UI (jsdom no calcula layout).
 * 1) Historial de codigo a 390 px: piso de Cliente para apellidos de 14 letras.
 * 2) Cabecera de escritorio: Toolbar que salta de linea y TopNav sin saludo partido.
 * 3) Categorias: la altura fija descuenta la barra secundaria de 2 filas en escritorio.
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { cleanup, render, screen, within } from '@testing-library/react';
import { HistorialCodigo } from '@/app/(app)/vendedores/HistorialCodigo';
import { Toolbar } from '@/components/Toolbar';
import { TopNav } from '@/components/TopNav';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { rol: 'admin', nombre: 'Admin Prueba' } } }),
  signOut: jest.fn(),
}));
jest.mock('next/navigation', () => ({
  usePathname: () => '/precios',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/contexts/AlertasContext', () => ({
  useAlertas: () => ({ alertasCount: 3, stockBajoCount: 2, seguimientosCount: 1 }),
}));
jest.mock('@/components/ui/dropdown-menu', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const R = require('react');
  const Mock = ({ children, className }: { children?: React.ReactNode; className?: string }) =>
    R.createElement('div', { className }, children);
  return { DropdownMenu: Mock, DropdownMenuTrigger: Mock, DropdownMenuContent: Mock, DropdownMenuItem: Mock };
});

afterEach(cleanup);

const clases = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/);

describe('s31-3 Historial: piso de Cliente para 14 letras a 390 px', () => {
  it('Cliente sube a 8.5rem desde 380 px y conserva el piso de 6rem bajo eso', async () => {
    global.fetch = jest.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        codigo: 'GS-002',
        empresa: 'todas',
        empresa_nombre: 'Todas',
        ver_costo: true,
        precios: { precio_minimo: 1, precio_medio: 2, precio_maximo: 3, precio_medio_status: 'ok', total_ventas: 1, clientes_excluidos: 0 },
        grupos: [{
          vendedor: 'PRAVIN',
          filas: [{ fecha: '2026-11-20', nota: '002578', empresa: 'vida', empresa_nombre: 'Vida', cliente: 'UTTAMCHANDANI', precio: 14, cajas: 2, porcentaje: 27.27 }],
        }],
      }),
    })) as unknown as typeof fetch;
    render(<HistorialCodigo empresa="todas" codigo="GS-002" onVolver={jest.fn()} />);
    const tabla = (await screen.findAllByRole('table'))[0];
    const celda = within(tabla).getAllByRole('cell')[0];
    expect(clases(celda)).toContain('min-[380px]:min-w-[8.5rem]');
    expect(clases(celda)).toContain('min-w-[6rem]');
    expect(clases(celda)).toContain('[overflow-wrap:anywhere]');
  });

  it("con 'todas' el contenedor de grupos gana 8 px por lado bajo sm; con una empresa no", async () => {
    // Medicion real a 390 px: el wrapper quedaba 9 px corto y cortaba "Cantidad de cajas".
    const respuesta = (empresa: string) => ({
      codigo: 'GS-002', empresa, empresa_nombre: 'X', ver_costo: true,
      precios: { precio_minimo: 1, precio_medio: 2, precio_maximo: 3, precio_medio_status: 'ok', total_ventas: 1, clientes_excluidos: 0 },
      grupos: [{ vendedor: 'PRAVIN', filas: [{ fecha: '2026-11-20', nota: '002578', cliente: 'ANA', precio: 14, cajas: 2, porcentaje: 27.27 }] }],
    });
    for (const empresa of ['todas', 'vida'] as const) {
      global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => respuesta(empresa) })) as unknown as typeof fetch;
      const { unmount } = render(<HistorialCodigo empresa={empresa} codigo="GS-002" onVolver={jest.fn()} />);
      await screen.findAllByRole('table');
      const grupos = screen.getByTestId('grupos-historial');
      if (empresa === 'todas') {
        expect(clases(grupos)).toEqual(expect.arrayContaining(['-mx-2', 'sm:mx-0']));
      } else {
        expect(clases(grupos)).not.toContain('-mx-2');
        expect(clases(grupos)).toContain('md:grid-cols-2');
      }
      unmount();
    }
  });
});

describe('s31-3 Toolbar: salta de linea sin partir rotulos', () => {
  it('el contenedor lleva flex-wrap y gap-2', () => {
    const { container } = render(<Toolbar isAdmin />);
    const fila = container.querySelector('a')!.parentElement as HTMLElement;
    expect(clases(fila)).toContain('flex-wrap');
    expect(clases(fila)).toContain('gap-2');
  });

  it('todo acceso lleva whitespace-nowrap y shrink-0', () => {
    const { container } = render(<Toolbar isAdmin />);
    const accesos = Array.from(container.querySelectorAll('a'));
    expect(accesos.length).toBeGreaterThanOrEqual(7);
    for (const a of accesos) {
      expect(clases(a)).toContain('whitespace-nowrap');
      expect(clases(a)).toContain('shrink-0');
    }
  });
});

describe('s31-3 TopNav: saludo en una linea y menu compacto bajo xl', () => {
  it('el saludo se oculta bajo xl y nunca se parte', () => {
    render(<TopNav />);
    const saludo = screen.getByText('Admin').parentElement as HTMLElement;
    expect(clases(saludo)).toEqual(expect.arrayContaining(['hidden', 'xl:block', 'whitespace-nowrap']));
    expect(clases(saludo)).not.toContain('lg:block');
  });

  it('los items del menu usan text-sm xl:text-base, px-2 xl:px-3 y nowrap', () => {
    const { container } = render(<TopNav />);
    const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent === 'VENDEDORES') as HTMLElement;
    expect(clases(link)).toEqual(expect.arrayContaining(['text-sm', 'xl:text-base', 'px-2', 'xl:px-3', 'whitespace-nowrap']));
    const triggers = screen.getAllByText(/^(Ventas|Cat.logo|Bodega|Administraci.n)\s*$/).map((e) => e.closest('div') as HTMLElement);
    for (const t of triggers) expect(clases(t)).toContain('whitespace-nowrap');
  });

  it('los chevrons y el icono de VENDEDORES solo aparecen desde lg', () => {
    const { container } = render(<TopNav />);
    const nav = container.querySelector('nav') as HTMLElement;
    const chevrons = Array.from(nav.querySelectorAll('svg.lucide-chevron-down'));
    expect(chevrons).toHaveLength(4);
    for (const c of chevrons) expect(clases(c)).toEqual(expect.arrayContaining(['hidden', 'lg:block']));
    const link = Array.from(nav.querySelectorAll('a')).find((a) => a.textContent === 'VENDEDORES') as HTMLElement;
    expect(clases(link.querySelector('svg') as Element)).toEqual(expect.arrayContaining(['hidden', 'lg:block']));
  });

  it('el contenedor izquierdo usa gap-4 xl:gap-8 y el derecho shrink-0', () => {
    const { container } = render(<TopNav />);
    const izq = container.querySelector('nav')!.parentElement as HTMLElement;
    expect(clases(izq)).toEqual(expect.arrayContaining(['gap-4', 'xl:gap-8']));
    const der = screen.getByTitle('Cerrar sesión').parentElement as HTMLElement;
    expect(clases(der)).toContain('shrink-0');
  });
});

describe('s31-3 Categorias: altura descuenta la barra de 2 filas', () => {
  const fuente = fs.readFileSync(
    path.join(process.cwd(), 'app', '(app)', 'admin', 'categorias', 'client_page.tsx'),
    'utf8',
  );
  it('movil conserva 8rem y escritorio descuenta 11rem, sin style inline de altura', () => {
    expect(fuente).toContain('h-[calc(100vh-8rem)]');
    expect(fuente).toContain('md:h-[calc(100vh-11rem)]');
    expect(fuente).not.toContain("height: 'calc(100vh - 8rem)'");
  });
});
