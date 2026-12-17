import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { DespachosClient } from './client_page';
import { toast } from 'sonner';

jest.mock('./client_page', () => {
  const actual = jest.requireActual('./client_page');
  return {
    ...actual,
    __esModule: true,
  };
});

jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@/config/feature-flags.json', () => ({
  bodega_despachos_editar_folio: true,
  bodega_despachos_doble: false,
}));

const flagsMock = require('@/config/feature-flags.json') as Record<string, boolean>;

global.fetch = jest.fn();
global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
global.URL.revokeObjectURL = jest.fn();
HTMLCanvasElement.prototype.getContext = jest.fn(() => ({
  drawImage: jest.fn(),
})) as any;
HTMLCanvasElement.prototype.toDataURL = jest.fn(() => 'data:image/jpeg;base64,mockdata');

const mockImage = {
  onload: null as any,
  onerror: null as any,
  src: '',
};
jest.spyOn(window, 'Image' as any).mockImplementation(() => {
  setTimeout(() => mockImage.onload?.(), 0);
  return mockImage;
});

const mockSession = {
  user: { name: 'Test User', rol: 'bodeguero', empresas: [1] }
};

describe('DespachosClient', () => {
  beforeEach(() => {
    (global.fetch as jest.Mock).mockReset();
    flagsMock.bodega_despachos_doble = false;
  });

  it('muestra input de búsqueda al cargar', () => {
    render(<DespachosClient session={mockSession} empresaId={1} />);
    expect(screen.getByPlaceholderText(/número de nota/i)).toBeInTheDocument();
  });

  it('busca despacho al enviar el formulario', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: [] }),
    });

    render(<DespachosClient session={mockSession} empresaId={1} />);
    fireEvent.change(screen.getByPlaceholderText(/número de nota/i), {
      target: { value: '12345' },
    });
    fireEvent.submit(screen.getByRole('form'));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('folio=12345')
      );
    });
  });

  it('muestra mensaje cuando no se encuentra despacho', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: [] }),
    });

    render(<DespachosClient session={mockSession} empresaId={1} />);
    fireEvent.change(screen.getByPlaceholderText(/número de nota/i), {
      target: { value: '99999' },
    });
    fireEvent.submit(screen.getByRole('form'));

    await waitFor(() => {
      expect(screen.getByText(/no se encontró despacho/i)).toBeInTheDocument();
    });
  });

  it('muestra resultado cuando se encuentra despacho', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [{
          id: 1,
          folio: '12345',
          imagen_url: 'https://res.cloudinary.com/test/image.jpg',
          empresa_nombre: 'SANJH',
          created_at: '2026-04-10T10:00:00Z',
          subido_por: 'bodeguero1',
        }],
      }),
    });

    render(<DespachosClient session={mockSession} empresaId={1} />);
    fireEvent.change(screen.getByPlaceholderText(/número de nota/i), {
      target: { value: '12345' },
    });
    fireEvent.submit(screen.getByRole('form'));

    await waitFor(() => {
      expect(screen.getByText('12345', { selector: 'p' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /compartir por whatsapp/i })).toBeInTheDocument();
    });
  });

  it('muestra botón de cámara solo para bodeguero y admin', () => {
    const { rerender } = render(
      <DespachosClient session={{ user: { rol: 'vendedor', empresas: [1] } }} empresaId={1} />
    );
    expect(screen.queryByRole('button', { name: /cámara|foto|despacho/i })).toBeNull();

    rerender(
      <DespachosClient session={{ user: { rol: 'bodeguero', empresas: [1] } }} empresaId={1} />
    );
    expect(screen.getByRole('button', { name: /cámara|foto|despacho/i })).toBeInTheDocument();
  });

  it('procesa imagen y muestra toast de éxito', async () => {

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true, folio: '99887' }),
    });

    render(<DespachosClient session={mockSession} empresaId={1} />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['dummy'], 'nota.jpg', { type: 'image/jpeg' });

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringContaining('99887')
      );
    });
  });

  it('permite corregir folio desde una tarjeta de resultado', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{
            id: 1,
            folio: '123',
            imagen_url: 'https://res.cloudinary.com/test/image.jpg',
            empresa_nombre: 'SANJH',
            created_at: '2026-08-21T10:00:00Z',
            subido_por: 'bodeguero1',
          }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 1,
          folio_anterior: '123',
          folio_nuevo: '999',
          corregido_por: 'bodeguero1',
          corregido_en: '2026-08-21T10:01:00Z',
        }),
      });

    render(<DespachosClient session={mockSession} empresaId={1} />);
    fireEvent.change(screen.getByPlaceholderText(/número de nota/i), {
      target: { value: '123' },
    });
    fireEvent.submit(screen.getByRole('form'));

    const corregirBtn = await screen.findByRole('button', { name: /corregir folio/i });
    fireEvent.click(corregirBtn);

    const input = screen.getByPlaceholderText('Folio correcto');
    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/bodega/despachos/1/folio'),
        expect.objectContaining({ method: 'PATCH' })
      );
    });
  });
});

describe('DespachosClient — flag bodega_despachos_doble ON', () => {
  const fotoVida = {
    id: 14,
    folio: '002532',
    imagen_url: 'https://res.cloudinary.com/test/despacho.jpg',
    created_at: '2026-12-11T14:02:00.000Z',
    subido_por: 'Bodega 1',
    empresa_id: 2,
    empresa_origen: 'auto',
  };
  const fotoPendiente = {
    id: 7,
    folio: '002532',
    imagen_url: 'https://res.cloudinary.com/test/otra.jpg',
    created_at: '2026-12-12T10:00:00.000Z',
    subido_por: 'Bodega 2',
    empresa_id: 1,
    empresa_origen: null,
  };
  const respuestaDoble = (extra: Record<string, unknown> = {}) => ({
    data: [],
    doble: {
      vida: {
        empresa_id: 2,
        empresa_nombre: 'VIDA DIGITAL',
        venta: { folio: '002532', fecha: '2026-12-10', cliente: 'DILIP MAYANI' },
        despachos: [fotoVida],
      },
      sanjh: {
        empresa_id: 1,
        empresa_nombre: 'SANJH',
        venta: { folio: '002532', fecha: '2026-12-09', cliente: 'OTRO CLIENTE' },
        despachos: [],
      },
      por_confirmar: [],
      ...extra,
    },
  });
  const vaciaDoble = {
    data: [],
    doble: {
      vida: { empresa_id: 2, empresa_nombre: 'VIDA DIGITAL', venta: null, despachos: [] },
      sanjh: { empresa_id: 1, empresa_nombre: 'SANJH', venta: null, despachos: [] },
      por_confirmar: [],
    },
  };
  const buscar = async (valor: string) => {
    fireEvent.change(screen.getByPlaceholderText(/número de nota/i), { target: { value: valor } });
    fireEvent.submit(screen.getByRole('form'));
  };

  beforeEach(() => {
    (global.fetch as jest.Mock).mockReset();
    (toast.success as jest.Mock).mockClear();
    (toast.error as jest.Mock).mockClear();
    flagsMock.bodega_despachos_doble = true;
  });

  it('pinta dos tarjetas con venta, fotos y "Sin foto de despacho" (caso 29)', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => respuestaDoble() });
    render(<DespachosClient session={mockSession} empresaId={1} />);
    await buscar('2532');
    await waitFor(() => expect(screen.getByText('VIDA DIGITAL')).toBeInTheDocument());
    expect(screen.getByText('SANJH')).toBeInTheDocument();
    expect(screen.getByText(/DILIP MAYANI/)).toBeInTheDocument();
    expect(screen.getByText(/OTRO CLIENTE/)).toBeInTheDocument();
    expect(screen.getAllByText(/Fecha de venta:.*2026/)).toHaveLength(2);
    expect(screen.getByText('Sin foto de despacho')).toBeInTheDocument();
  });

  it('con por_confirmar muestra la seccion, badge y botones segun rol/empresas (caso 30)', async () => {
    const { rerender } = render(<DespachosClient session={mockSession} empresaId={1} />);
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => respuestaDoble({ por_confirmar: [fotoPendiente] }),
    });
    await buscar('2532');
    await waitFor(() => expect(screen.getByText('Fotos con empresa por confirmar')).toBeInTheDocument());
    expect(screen.getAllByText('Empresa por confirmar').length).toBeGreaterThan(0);
    expect(screen.getByText('Sin foto confirmada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Asignar despacho 7 a SANJH' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Asignar despacho 7 a VIDA DIGITAL/ })).toBeNull();

    rerender(<DespachosClient session={{ user: { rol: 'vendedor', empresas: [1, 2] } }} empresaId={1} />);
    expect(screen.queryByRole('button', { name: /Asignar despacho/i })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Compartir por WhatsApp' }).length).toBeGreaterThan(1);
  });

  it('asigna a SANJH con PATCH, toast y refresca la busqueda (caso 31)', async () => {
    let asignado = false;
    (global.fetch as jest.Mock).mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url === '/api/bodega/despachos/7/empresa' && init?.method === 'PATCH') {
        asignado = true;
        return { ok: true, json: async () => ({ id: 7, empresa_id: 1, empresa_origen: 'manual', empresa_nombre: 'SANJH' }) };
      }
      if (url.startsWith('/api/despachos/buscar')) {
        return { ok: true, json: async () => respuestaDoble({ por_confirmar: asignado ? [] : [fotoPendiente] }) };
      }
      return { ok: true, json: async () => ({}) };
    });
    render(<DespachosClient session={{ user: { rol: 'bodeguero', empresas: [1, 2] } }} empresaId={1} />);
    await buscar('2532');
    fireEvent.click(await screen.findByRole('button', { name: 'Asignar despacho 7 a SANJH' }));
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/bodega/despachos/7/empresa',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ empresa_id: 1 }) })
      );
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Despacho asignado a SANJH'));
    await waitFor(() => expect(screen.getByText('Sin foto de despacho')).toBeInTheDocument());
    const llamadasApi = (global.fetch as jest.Mock).mock.calls.filter((c: unknown[]) =>
      String(c[0]).startsWith('/api/')
    );
    expect(llamadasApi.map((c: unknown[]) => c[0])).toEqual([
      '/api/despachos/buscar?folio=2532',
      '/api/bodega/despachos/7/empresa',
      '/api/despachos/buscar?folio=2532',
    ]);
  });

  it('PATCH 409 muestra el mensaje del API y no cambia la tarjeta (caso 32)', async () => {
    (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
      if (url === '/api/bodega/despachos/7/empresa') {
        return { ok: false, status: 409, json: async () => ({ error: 'La empresa de este despacho ya está confirmada' }) };
      }
      return { ok: true, json: async () => respuestaDoble({ por_confirmar: [fotoPendiente] }) };
    });
    render(<DespachosClient session={{ user: { rol: 'bodeguero', empresas: [1, 2] } }} empresaId={1} />);
    await buscar('2532');
    fireEvent.click(await screen.findByRole('button', { name: 'Asignar despacho 7 a SANJH' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('La empresa de este despacho ya está confirmada')
    );
    expect(screen.getByText('Fotos con empresa por confirmar')).toBeInTheDocument();
  });

  it('sin venta ni fotos muestra estado vacio sin tarjetas (caso 33)', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => vaciaDoble });
    render(<DespachosClient session={mockSession} empresaId={1} />);
    await buscar('25');
    await waitFor(() =>
      expect(screen.getByText('No se encontró la nota N° 25 en ninguna empresa')).toBeInTheDocument()
    );
    expect(screen.queryByText('VIDA DIGITAL')).toBeNull();
  });

  it('fetch rechazado muestra error inline y Reintentar vuelve a llamar (caso 34)', async () => {
    let intentos = 0;
    (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
      if (url.startsWith('/api/despachos/buscar')) {
        intentos++;
        if (intentos === 1) throw new Error('offline');
        return { ok: true, json: async () => respuestaDoble() };
      }
      return { ok: true, json: async () => ({}) };
    });
    render(<DespachosClient session={mockSession} empresaId={1} />);
    await buscar('2532');
    await waitFor(() =>
      expect(screen.getByText('No se pudo buscar la nota. Revisa la conexión e inténtalo de nuevo.')).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByText('VIDA DIGITAL')).toBeInTheDocument());
    const llamadasBuscar = (global.fetch as jest.Mock).mock.calls.filter((c: unknown[]) =>
      String(c[0]).startsWith('/api/despachos/buscar')
    );
    expect(llamadasBuscar.length).toBe(2);
    // (LanguageTool del Input no cuenta como llamada de busqueda)
  });

  it('folio no numerico avisa y no llama a fetch (caso 35)', async () => {
    render(<DespachosClient session={mockSession} empresaId={1} />);
    await buscar('25a');
    expect(toast.error).toHaveBeenCalledWith('El número de nota debe tener solo dígitos');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('Corregir folio y Compartir siguen en la tarjeta con foto (caso 36)', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => respuestaDoble() });
    render(<DespachosClient session={{ user: { rol: 'bodeguero', empresas: [1, 2] } }} empresaId={1} />);
    await buscar('2532');
    expect(await screen.findByRole('button', { name: 'Compartir por WhatsApp' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /corregir folio/i }));
    fireEvent.change(screen.getByLabelText('Folio correcto'), { target: { value: '2533' } });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ folio_nuevo: '2533' }),
    });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/bodega/despachos/14/folio',
        expect.objectContaining({ method: 'PATCH' })
      )
    );
  });

  it('respuesta sin doble (flag servidor OFF) se ve como hoy (caso 28)', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [{
          id: 1, folio: '12345', imagen_url: 'https://res.cloudinary.com/test/image.jpg',
          empresa_nombre: 'SANJH', created_at: '2026-04-10T10:00:00Z', subido_por: 'bodeguero1',
        }],
      }),
    });
    render(<DespachosClient session={mockSession} empresaId={1} />);
    await buscar('12345');
    await waitFor(() => expect(screen.getByText('12345', { selector: 'p' })).toBeInTheDocument());
    expect(screen.queryByText('VIDA DIGITAL')).toBeNull();
  });
});
