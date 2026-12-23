import { render, screen, fireEvent, waitFor, act, configure } from '@testing-library/react';
import { toast } from 'sonner';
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
let objectUrlSeq = 0;
global.URL.createObjectURL = jest.fn() as unknown as typeof URL.createObjectURL;
global.URL.revokeObjectURL = jest.fn();
HTMLCanvasElement.prototype.getContext = jest.fn(() => ({
  drawImage: jest.fn(),
})) as unknown as typeof HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.toDataURL = jest.fn(
  () => 'data:image/jpeg;base64,mockdata',
) as unknown as typeof HTMLCanvasElement.prototype.toDataURL;

(window as unknown as { Image: unknown }).Image = jest.fn(() => {
  const img = {
    onload: null as (() => void) | null,
    onerror: null as (() => void) | null,
    width: 100,
    height: 100,
    _src: '',
    get src() {
      return this._src;
    },
    set src(v: string) {
      this._src = v;
      setTimeout(() => img.onload?.(), 0);
    },
  };
  return img;
});

const mockSession = {
  user: { name: 'Test User', rol: 'bodeguero', empresas: [1] },
};
const mockSessionDos = {
  user: { name: 'Test User', rol: 'bodeguero', empresas: [1, 2] },
};

type RespuestaMock = {
  ok: boolean;
  status: number;
  json: () => Promise<Record<string, unknown>>;
};

type BodyProcesar = {
  imageBase64: string;
  mimeType: string;
  empresaId: number;
  folio: string;
};

type OpcionesFetch = {
  leer?: (n: number) => RespuestaMock | Promise<RespuestaMock>;
  procesar?: (body: BodyProcesar, n: number) => RespuestaMock | Promise<RespuestaMock>;
};

let leerCount = 0;
let procesarCount = 0;

function respuestaFolio(folio: string | null): RespuestaMock {
  return { ok: true, status: 200, json: async () => ({ folio }) };
}

function respuestaOk(folio: string): RespuestaMock {
  return {
    ok: true,
    status: 200,
    json: async () => ({ ok: true, folio, imagen_url: 'https://res.cloudinary.com/x/y.jpg' }),
  };
}

function respuestaError(status: number, error: string): RespuestaMock {
  return { ok: false, status, json: async () => ({ error }) };
}

function mockFetch(opts: OpcionesFetch = {}) {
  leerCount = 0;
  procesarCount = 0;
  (global.fetch as jest.Mock).mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes('/api/despachos/leer-folio')) {
      leerCount += 1;
      return opts.leer ? opts.leer(leerCount) : respuestaFolio('002642');
    }
    if (url.includes('/api/despachos/procesar')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as BodyProcesar;
      procesarCount += 1;
      return opts.procesar ? opts.procesar(body, procesarCount) : respuestaOk(body.folio);
    }
    return { ok: true, status: 200, json: async () => ({ data: [] }) };
  });
}

function diferido<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function archivo(nombre = 'nota.jpg') {
  return new File(['dummy'], nombre, { type: 'image/jpeg' });
}

function inputArchivo() {
  return document.querySelector('input[type="file"]') as HTMLInputElement;
}

function abrirCamara() {
  fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));
}

async function subirArchivos(files: File[]) {
  await act(async () => {
    fireEvent.change(inputArchivo(), { target: { files } });
  });
}

function llamadasProcesar(): BodyProcesar[] {
  return (global.fetch as jest.Mock).mock.calls
    .filter((c) => typeof c[0] === 'string' && c[0].includes('/api/despachos/procesar'))
    .map((c) => JSON.parse(c[1].body) as BodyProcesar);
}

function campoNumero() {
  return screen.getByLabelText('Número de nota') as HTMLInputElement;
}

async function esperarFolio(valor: string) {
  await waitFor(() => {
    expect(campoNumero().value).toBe(valor);
  });
}

const toastMock = toast as unknown as { success: jest.Mock; error: jest.Mock };

describe('DespachosClient', () => {
  let clickSpy: jest.SpyInstance;

  beforeEach(() => {
    (global.fetch as jest.Mock).mockReset();
    mockFetch();
    toastMock.success.mockReset();
    toastMock.error.mockReset();
    objectUrlSeq = 0;
    (URL.createObjectURL as jest.Mock).mockReset();
    (URL.createObjectURL as jest.Mock).mockImplementation(() => `blob:mock-url-${++objectUrlSeq}`);
    (URL.revokeObjectURL as jest.Mock).mockClear();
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

  describe('revisión por foto', () => {
    it('con dos empresas, tocar cámara abre el input y elegir archivos abre el diálogo de revisión', async () => {
      render(<DespachosClient session={mockSessionDos} />);

      abrirCamara();
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByText('¿De qué empresa son estas notas?')).toBeNull();

      await subirArchivos([archivo('a.jpg'), archivo('b.jpg')]);

      expect(screen.getByText('¿De qué empresa es esta nota?')).toBeInTheDocument();
      expect(
        screen.getByText('Foto 1 de 2 · Revisa el número y elige la empresa'),
      ).toBeInTheDocument();
      expect(screen.getByRole('img', { name: /vista previa/i })).toBeInTheDocument();
      expect(screen.queryByText('¿De qué empresa son estas notas?')).toBeNull();
    });

    it('mientras leer-folio está pendiente muestra Leyendo número… y guardar deshabilitado', async () => {
      const lectura = diferido<RespuestaMock>();
      mockFetch({ leer: () => lectura.promise });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      await waitFor(() => {
        expect(campoNumero()).toHaveAttribute('placeholder', 'Leyendo número…');
      });
      expect(campoNumero().value).toBe('');
      expect(screen.getByRole('button', { name: 'Guardar en Sanjh' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Guardar en Vida Digital' })).toBeDisabled();
    });

    it('cuando llega el folio de la IA sin que el usuario escriba, rellena el campo y habilita guardar', async () => {
      mockFetch({ leer: () => respuestaFolio('002642') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      await esperarFolio('002642');
      expect(campoNumero()).toHaveAttribute('placeholder', 'Ej. 002642');
      expect(screen.getByRole('button', { name: 'Guardar en Sanjh' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Guardar en Vida Digital' })).toBeEnabled();
    });

    it('carrera (caso 21): lo que escribe el usuario no se pisa cuando llega la respuesta de leer-folio', async () => {
      const lectura = diferido<RespuestaMock>();
      mockFetch({ leer: () => lectura.promise });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      await waitFor(() => {
        expect(leerCount).toBe(1);
      });
      fireEvent.change(campoNumero(), { target: { value: '999' } });

      await act(async () => {
        lectura.resolve(respuestaFolio('002642'));
      });

      await waitFor(() => {
        expect(campoNumero()).toHaveAttribute('placeholder', 'Ej. 002642');
      });
      expect(campoNumero().value).toBe('999');

      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Sanjh' }));
      await waitFor(() => {
        expect(llamadasProcesar()).toHaveLength(1);
      });
      expect(llamadasProcesar()[0]).toMatchObject({ empresaId: 1, folio: '999' });
    });

    it('si leer-folio responde 502 muestra aviso, deja el campo editable y escribir habilita guardar', async () => {
      mockFetch({ leer: () => respuestaError(502, 'No se pudo leer el número') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      expect(
        await screen.findByText('No se pudo leer el número. Escríbelo.'),
      ).toBeInTheDocument();
      expect(campoNumero().value).toBe('');
      expect(campoNumero()).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Guardar en Sanjh' })).toBeDisabled();

      fireEvent.change(campoNumero(), { target: { value: '55' } });
      expect(campoNumero().value).toBe('55');
      expect(screen.getByRole('button', { name: 'Guardar en Sanjh' })).toBeEnabled();
    });

    it('si leer-folio falla por red muestra el mismo aviso y permite escribir', async () => {
      mockFetch({ leer: () => Promise.reject(new Error('red caida')) });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      expect(
        await screen.findByText('No se pudo leer el número. Escríbelo.'),
      ).toBeInTheDocument();
      fireEvent.change(campoNumero(), { target: { value: '77' } });
      expect(screen.getByRole('button', { name: 'Guardar en Sanjh' })).toBeEnabled();
    });

    it('el campo filtra letras y espacios y corta a 10 dígitos', async () => {
      mockFetch({ leer: () => respuestaError(502, 'No se pudo leer el número') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      await screen.findByText('No se pudo leer el número. Escríbelo.');
      fireEvent.change(campoNumero(), { target: { value: '2a6 4-2' } });
      expect(campoNumero().value).toBe('2642');
      fireEvent.change(campoNumero(), { target: { value: '1234567890123' } });
      expect(campoNumero().value).toBe('1234567890');
    });

    it('campo vacío deshabilita ambos botones y ninguno viene preseleccionado', async () => {
      mockFetch({ leer: () => respuestaFolio(null) });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      await screen.findByText('No se pudo leer el número. Escríbelo.');
      const sanjh = screen.getByRole('button', { name: 'Guardar en Sanjh' });
      const vida = screen.getByRole('button', { name: 'Guardar en Vida Digital' });
      expect(sanjh).toBeDisabled();
      expect(vida).toBeDisabled();
      expect(sanjh).not.toHaveAttribute('aria-pressed');
      expect(vida).not.toHaveAttribute('aria-pressed');

      fireEvent.change(campoNumero(), { target: { value: '002642' } });
      expect(sanjh).toBeEnabled();
      expect(vida).toBeEnabled();
    });

    it('doble toque en Guardar en Sanjh (caso 25) hace un solo POST', async () => {
      mockFetch({ leer: () => respuestaFolio('002642') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);
      await esperarFolio('002642');

      const boton = screen.getByRole('button', { name: 'Guardar en Sanjh' });
      act(() => {
        boton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        boton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      await waitFor(() => {
        expect(llamadasProcesar()).toHaveLength(1);
      });
      expect(llamadasProcesar()[0]).toMatchObject({ empresaId: 1, folio: '002642' });
    });

    it('tanda de 3 fotos con empresas distintas (caso 26) sube cada una con su empresa y folio', async () => {
        const folios = ['002001', '002002', '003003'];
      mockFetch({ leer: (n) => respuestaFolio(folios[n - 1]) });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo('a.jpg'), archivo('b.jpg'), archivo('c.jpg')]);

      expect(
        screen.getByText('Foto 1 de 3 · Revisa el número y elige la empresa'),
      ).toBeInTheDocument();
      await esperarFolio('002001');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Sanjh' }));

      await screen.findByText('Foto 2 de 3 · Revisa el número y elige la empresa');
      await esperarFolio('002002');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Vida Digital' }));

      await screen.findByText('Foto 3 de 3 · Revisa el número y elige la empresa');
      await esperarFolio('003003');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Sanjh' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      await waitFor(() => {
        expect(llamadasProcesar()).toHaveLength(3);
      });
      expect(
        llamadasProcesar().map((b) => ({ empresaId: b.empresaId, folio: b.folio })),
      ).toEqual([
        { empresaId: 1, folio: '002001' },
        { empresaId: 2, folio: '002002' },
        { empresaId: 1, folio: '003003' },
      ]);
      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledTimes(3);
      });
      expect(toast.success).toHaveBeenCalledWith('✅ Nota 002001 registrada en Sanjh');
      expect(toast.success).toHaveBeenCalledWith('✅ Nota 002002 registrada en Vida Digital');
      expect(toast.success).toHaveBeenCalledWith('✅ Nota 003003 registrada en Sanjh');
    });

    it('descartar (caso 27) no hace POST y pasa a la siguiente; en la última cierra el diálogo', async () => {
      mockFetch({ leer: () => respuestaFolio('002642') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo('a.jpg'), archivo('b.jpg')]);
      await esperarFolio('002642');

      fireEvent.click(screen.getByRole('button', { name: 'Descartar foto' }));
      await screen.findByText('Foto 2 de 2 · Revisa el número y elige la empresa');
      expect(llamadasProcesar()).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Descartar foto' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      expect(llamadasProcesar()).toHaveLength(0);
    });

    it('Escape en medio de la tanda (caso 28) descarta solo la foto actual y avanza', async () => {
      const folios = ['002001', '002002', '003003'];
      mockFetch({ leer: (n) => respuestaFolio(folios[n - 1]) });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo('a.jpg'), archivo('b.jpg'), archivo('c.jpg')]);
      await esperarFolio('002001');

      fireEvent.keyDown(document, { key: 'Escape' });
      await screen.findByText('Foto 2 de 3 · Revisa el número y elige la empresa');
      expect(llamadasProcesar()).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: /close/i }));
      await screen.findByText('Foto 3 de 3 · Revisa el número y elige la empresa');
      expect(llamadasProcesar()).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Descartar foto' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      expect(llamadasProcesar()).toHaveLength(0);
    });

    it('clic en el backdrop no descarta la foto ni cierra el diálogo', async () => {
      mockFetch({ leer: () => respuestaFolio('002642') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo('a.jpg'), archivo('b.jpg')]);
      await esperarFolio('002642');

      const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement;
      expect(overlay).not.toBeNull();
      fireEvent.pointerDown(overlay, { button: 0 });
      fireEvent.mouseDown(overlay, { button: 0 });
      fireEvent.click(overlay);

      expect(
        screen.getByText('Foto 1 de 2 · Revisa el número y elige la empresa'),
      ).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(campoNumero().value).toBe('002642');
      expect(llamadasProcesar()).toHaveLength(0);
    });

    it('respuesta tardía de leer-folio tras descartar (caso 29) no pisa la foto siguiente', async () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const lectura1 = diferido<RespuestaMock>();
      mockFetch({
        leer: (n) => (n === 1 ? lectura1.promise : respuestaFolio('002002')),
      });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo('a.jpg'), archivo('b.jpg')]);
      await waitFor(() => {
        expect(leerCount).toBe(1);
      });

      fireEvent.click(screen.getByRole('button', { name: 'Descartar foto' }));
      await screen.findByText('Foto 2 de 2 · Revisa el número y elige la empresa');
      await esperarFolio('002002');

      await act(async () => {
        lectura1.resolve(respuestaFolio('009999'));
      });

      await waitFor(() => {
        expect(campoNumero().value).toBe('002002');
      });
      expect(campoNumero().value).not.toBe('009999');

      const mensajes = errSpy.mock.calls.flat().map((c) => String(c)).join(' ');
      expect(mensajes).not.toMatch(/unmounted|state update/i);
      errSpy.mockRestore();
    });

    it('revoica el objectURL de la miniatura al desmontar/descartar', async () => {
      mockFetch({ leer: () => respuestaFolio('002642') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);
      await esperarFolio('002642');

      const src = screen.getByRole('img', { name: /vista previa/i }).getAttribute('src');
      expect(src).toMatch(/^blob:/);
      expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(src);
      fireEvent.click(screen.getByRole('button', { name: 'Descartar foto' }));

      await waitFor(() => {
        expect(URL.revokeObjectURL).toHaveBeenCalledWith(src);
      });
    });

    it('usuario con una sola empresa ve un único botón Guardar en Sanjh y subtítulo sin contador', async () => {
      mockFetch({ leer: () => respuestaFolio('002642') });

      render(<DespachosClient session={mockSession} />);
      abrirCamara();
      await subirArchivos([archivo()]);

      expect(screen.getByText('Revisa el número y elige la empresa')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Guardar en Sanjh' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar en Vida Digital' })).toBeNull();
    });

    it('usuario sin empresas habilitadas no abre la cámara y avisa', () => {
        render(<DespachosClient session={{ user: { rol: 'bodeguero', empresas: [] } }} />);
      fireEvent.click(screen.getByRole('button', { name: /registrar nuevo despacho/i }));

      expect(clickSpy).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('❌ Tu usuario no tiene una empresa habilitada para despachos');
    });

    it('muestra el contador en cola mientras la subida está en vuelo y lo quita al terminar', async () => {
      const subida = diferido<RespuestaMock>();
      mockFetch({
        leer: () => respuestaFolio('002642'),
        procesar: () => subida.promise,
      });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);
      await esperarFolio('002642');

      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Sanjh' }));
      await screen.findByText('1 en cola · Sanjh');

      await act(async () => {
        subida.resolve(respuestaOk('002642'));
      });

      await waitFor(() => {
        expect(screen.queryByText(/en cola/i)).toBeNull();
      });
    });

    it('error 403 de procesar muestra aviso persistente y la cola sigue con la siguiente', async () => {
        const folios = ['001', '002'];
      mockFetch({
        leer: (n) => respuestaFolio(folios[n - 1]),
        procesar: (body, n) =>
          n === 1 ? respuestaError(403, 'Acceso denegado a esta empresa') : respuestaOk(body.folio),
      });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo('a.jpg'), archivo('b.jpg')]);
      await esperarFolio('001');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Sanjh' }));

      await screen.findByText('Foto 2 de 2 · Revisa el número y elige la empresa');
      await esperarFolio('002');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Sanjh' }));

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(
          '❌ No se pudo subir "a.jpg": Acceso denegado a esta empresa',
          { duration: Infinity, closeButton: true },
        );
        expect(toast.success).toHaveBeenCalledWith('✅ Nota 002 registrada en Sanjh');
      });
    });

    it('si procesar falla por red el aviso persistente incluye closeButton', async () => {
      mockFetch({
        leer: () => respuestaFolio('002642'),
        procesar: () => Promise.reject(new Error('red caida')),
      });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo('a.jpg')]);
      await esperarFolio('002642');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar en Sanjh' }));

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(
          '❌ Error procesando "a.jpg"',
          { duration: Infinity, closeButton: true },
        );
      });
    });

    it('campo con maxLength 10: teclear 12 dígitos uno a uno deja 10 y habilita guardar', async () => {
      mockFetch({ leer: () => respuestaError(502, 'No se pudo leer el número') });

      render(<DespachosClient session={mockSessionDos} />);
      abrirCamara();
      await subirArchivos([archivo()]);
      await screen.findByText('No se pudo leer el número. Escríbelo.');
      expect(campoNumero()).toHaveAttribute('maxLength', '10');

      // Simula tecleo real: el navegador no acepta caracteres pasado maxLength.
      const max = Number(campoNumero().getAttribute('maxlength'));
      for (const d of '123456789012') {
        const actual = campoNumero().value;
        if (actual.length >= max) break;
        fireEvent.change(campoNumero(), { target: { value: actual + d } });
      }

      expect(campoNumero().value).toBe('1234567890');
      expect(screen.getByRole('button', { name: 'Guardar en Sanjh' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Guardar en Vida Digital' })).toBeEnabled();
    });
  });
});
