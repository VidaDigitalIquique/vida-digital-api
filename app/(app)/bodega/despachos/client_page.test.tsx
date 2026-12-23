import { render, screen, fireEvent, waitFor, act, configure } from '@testing-library/react';
import { DespachosClient } from './client_page';

jest.setTimeout(20000);
configure({ asyncUtilTimeout: 5000 });

jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@/config/feature-flags.json', () => ({
  bodega_despachos_editar_folio: true,
}));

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
  user: { name: 'Test User', rol: 'bodeguero', empresas: [1] },
};
const mockSessionDos = {
  user: { name: 'Test User', rol: 'bodeguero', empresas: [1, 2] },
};

function archivo(nombre = 'nota.jpg') {
  return new File(['dummy'], nombre, { type: 'image/jpeg' });
}

function inputArchivo() {
  return document.querySelector('input[type="file"]') as HTMLInputElement;
}

async function elegirEmpresa(nombre: 'Sanjh' | 'Vida Digital') {
  fireEvent.click(screen.getByRole('button', { name: nombre }));
}

function abrirCamara() {
  fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
}

async function subirArchivos(files: File[]) {
  await act(async () => {
    fireEvent.change(inputArchivo(), { target: { files } });
  });
}

function llamadasProcesar() {
  return (global.fetch as jest.Mock).mock.calls
    .filter((c) => typeof c[0] === 'string' && c[0].includes('/api/despachos/procesar'))
    .map((c) => JSON.parse(c[1].body));
}

function respuestaOk(folio = '99887') {
  return { ok: true, status: 200, json: async () => ({ ok: true, folio }) };
}

describe('DespachosClient', () => {
  let clickSpy: jest.SpyInstance;

  beforeEach(() => {
    (global.fetch as jest.Mock).mockReset();
    const { toast } = require('sonner');
    toast.success.mockReset();
    toast.error.mockReset();
    clickSpy = jest.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    clickSpy.mockRestore();
  });

  it('muestra input de búsqueda al cargar', () => {
    render(<DespachosClient session={mockSession} />);
    expect(screen.getByPlaceholderText(/número de nota/i)).toBeInTheDocument();
  });

  it('busca despacho al enviar el formulario', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: [] }),
    });

    render(<DespachosClient session={mockSession} />);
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

    render(<DespachosClient session={mockSession} />);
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

    render(<DespachosClient session={mockSession} />);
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
      <DespachosClient session={{ user: { rol: 'vendedor', empresas: [1] } }} />
    );
    expect(screen.queryByRole('button', { name: /cámara|foto|despacho/i })).toBeNull();

    rerender(
      <DespachosClient session={{ user: { rol: 'bodeguero', empresas: [1] } }} />
    );
    expect(screen.getByRole('button', { name: /cámara|foto|despacho/i })).toBeInTheDocument();
  });

  it('procesa imagen y muestra toast de éxito con la empresa', async () => {
    const { toast } = require('sonner');

    (global.fetch as jest.Mock).mockResolvedValueOnce(respuestaOk('99887'));

    render(<DespachosClient session={mockSession} />);
    abrirCamara();
    await subirArchivos([archivo('nota.jpg')]);

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('✅ Nota 99887 registrada en Sanjh');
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

    render(<DespachosClient session={mockSession} />);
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

  describe('elección de empresa al subir', () => {
    it('con dos empresas, tocar cámara abre el diálogo y no abre el input', () => {
      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));

      expect(screen.getByText('¿De qué empresa son estas notas?')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sanjh' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Vida Digital' })).toBeInTheDocument();
      expect(clickSpy).not.toHaveBeenCalled();
    });

    it('las opciones no vienen preseleccionadas', () => {
      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));

      const sanjh = screen.getByRole('button', { name: 'Sanjh' });
      const vida = screen.getByRole('button', { name: 'Vida Digital' });
      expect(sanjh).not.toHaveAttribute('aria-pressed', 'true');
      expect(vida).not.toHaveAttribute('aria-pressed', 'true');
    });

    it('elegir Sanjh abre el input, sube con empresaId 1 y avisa Sanjh', async () => {
      const { toast } = require('sonner');
      (global.fetch as jest.Mock).mockResolvedValueOnce(respuestaOk('002642'));

      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      await elegirEmpresa('Sanjh');

      expect(clickSpy).toHaveBeenCalledTimes(1);
      await subirArchivos([archivo()]);

      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledWith('✅ Nota 002642 registrada en Sanjh');
      });
      expect(llamadasProcesar()[0].empresaId).toBe(1);
    });

    it('elegir Vida Digital sube con empresaId 2 y avisa Vida Digital', async () => {
      const { toast } = require('sonner');
      (global.fetch as jest.Mock).mockResolvedValueOnce(respuestaOk('002643'));

      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      await elegirEmpresa('Vida Digital');

      expect(clickSpy).toHaveBeenCalledTimes(1);
      await subirArchivos([archivo()]);

      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledWith('✅ Nota 002643 registrada en Vida Digital');
      });
      expect(llamadasProcesar()[0].empresaId).toBe(2);
    });

    it('cerrar el diálogo con la X no abre el input ni envía nada', () => {
      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      fireEvent.click(screen.getByRole('button', { name: /close/i }));

      expect(screen.queryByText('¿De qué empresa son estas notas?')).toBeNull();
      expect(clickSpy).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('cerrar el diálogo con Escape no abre el input', () => {
      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByText('¿De qué empresa son estas notas?')).toBeNull();
      expect(clickSpy).not.toHaveBeenCalled();
    });

    it('doble toque en una opción abre el input una sola vez', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce(respuestaOk('1'));
      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      const sanjh = screen.getByRole('button', { name: 'Sanjh' });
      fireEvent.click(sanjh);
      fireEvent.click(sanjh);

      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    it('cancelar el selector (sin change) no bloquea la siguiente elección', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce(respuestaOk('77'));
      render(<DespachosClient session={mockSessionDos} />);

      // Primera vez: elige Sanjh pero el selector se cancela (no llega change)
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      await elegirEmpresa('Sanjh');
      expect(clickSpy).toHaveBeenCalledTimes(1);

      // Segunda vez: vuelve a tocar cámara y elige Vida Digital
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      await elegirEmpresa('Vida Digital');
      expect(clickSpy).toHaveBeenCalledTimes(2);

      await subirArchivos([archivo()]);
      await waitFor(() => {
        expect(llamadasProcesar()).toHaveLength(1);
      });
      expect(llamadasProcesar()[0].empresaId).toBe(2);
    });

    it('usuario con una sola empresa no ve diálogo y usa esa empresa', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce(respuestaOk('55'));
      render(<DespachosClient session={mockSession} />);

      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      expect(screen.queryByText('¿De qué empresa son estas notas?')).toBeNull();
      expect(clickSpy).toHaveBeenCalledTimes(1);

      await subirArchivos([archivo()]);
      await waitFor(() => {
        expect(llamadasProcesar()).toHaveLength(1);
      });
      expect(llamadasProcesar()[0].empresaId).toBe(1);
    });

    it('usuario sin empresas habilitadas no abre la cámara y avisa', () => {
      const { toast } = require('sonner');
      render(<DespachosClient session={{ user: { rol: 'bodeguero', empresas: [] } }} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));

      expect(clickSpy).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('❌ Tu usuario no tiene una empresa habilitada para despachos');
    });

    it('una tanda multiple encola todos los archivos con la misma empresa', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(respuestaOk('1'));
      render(<DespachosClient session={mockSessionDos} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      await elegirEmpresa('Sanjh');

      await subirArchivos([archivo('a.jpg'), archivo('b.jpg')]);
      await waitFor(() => {
        expect(llamadasProcesar()).toHaveLength(2);
      });
      expect(llamadasProcesar().map((b) => b.empresaId)).toEqual([1, 1]);
    });

    it('la cola conserva la empresa de cada tanda y muestra la empresa en curso', async () => {
      const { toast } = require('sonner');
      let resolverPrimera: (v: any) => void = () => {};
      const primera = new Promise((r) => { resolverPrimera = r; });
      (global.fetch as jest.Mock)
        .mockReturnValueOnce(primera)
        .mockResolvedValueOnce(respuestaOk('200'));

      render(<DespachosClient session={mockSessionDos} />);

      // Tanda 1: Sanjh (queda en vuelo)
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      await elegirEmpresa('Sanjh');
      await subirArchivos([archivo('a.jpg')]);

      await waitFor(() => {
        expect(screen.getByText(/en cola · Sanjh/)).toBeInTheDocument();
      });

      // Tanda 2: Vida Digital, mientras la primera sigue en vuelo
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
      await elegirEmpresa('Vida Digital');
      await subirArchivos([archivo('b.jpg')]);

      expect(llamadasProcesar()).toHaveLength(1);

      await act(async () => {
        resolverPrimera(respuestaOk('100'));
      });

      await waitFor(() => {
        expect(llamadasProcesar()).toHaveLength(2);
      });
      expect(llamadasProcesar().map((b) => b.empresaId)).toEqual([1, 2]);
      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledWith('✅ Nota 100 registrada en Sanjh');
        expect(toast.success).toHaveBeenCalledWith('✅ Nota 200 registrada en Vida Digital');
      });
    });

    it('error 422 muestra el aviso y la cola sigue con el siguiente', async () => {
      const { toast } = require('sonner');
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: false,
          status: 422,
          json: async () => ({ error: 'No se pudo identificar el folio', folio: null }),
        })
        .mockResolvedValueOnce(respuestaOk('300'));

      render(<DespachosClient session={mockSession} />);
      abrirCamara();
      await subirArchivos([archivo('mala.jpg'), archivo('buena.jpg')]);

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(
          '❌ No se pudo identificar el folio en "mala.jpg"',
          { duration: Infinity }
        );
        expect(toast.success).toHaveBeenCalledWith('✅ Nota 300 registrada en Sanjh');
      });
    });

    it('error distinto de 422 muestra aviso de subida con el error del servidor', async () => {
      const { toast } = require('sonner');
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({ error: 'Acceso denegado a esta empresa' }),
      });

      render(<DespachosClient session={mockSession} />);
      abrirCamara();
      await subirArchivos([archivo('x.jpg')]);

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(
          '❌ No se pudo subir "x.jpg": Acceso denegado a esta empresa',
          { duration: Infinity }
        );
      });
    });
  });
});
