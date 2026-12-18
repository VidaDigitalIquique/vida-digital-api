import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { SeguimientoDetalleClient } from './SeguimientoDetalleClient';

jest.mock('next/navigation', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const nota = {
  knumfoli: 'F1', empresa: 'vida', fechanvt: '2026-11-01', vendedor: 'V',
  cliente_comprador: { nombress: 'Cliente' }, items: [],
  seguimiento: { id: 5, estado: 'activo' },
};
const inter = { id: 9, tipo: 'nota', resultado: 'algo', proximo_contacto: null, created_at: '2026-11-02' };

const llamadasEscritura = () =>
  (global.fetch as jest.Mock).mock.calls.filter(([, o]) => o && ['POST', 'PATCH'].includes(o.method));

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn(async (url: string) => ({
    ok: true,
    json: async () => (url.includes('/interacciones') ? [inter] : { data: [nota] }),
  })) as any;
});

describe('SeguimientoDetalleClient — interaccion sin contenido', () => {
  it('crear con observacion y fecha vacias: toast.error y no llama a la API', async () => {
    render(<SeguimientoDetalleClient empresa="vida" folio="F1" />);
    fireEvent.click(await screen.findByText('Registrar interacción'));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/observaci/i));
    expect(llamadasEscritura()).toHaveLength(0);
  });

  it('crear con solo espacios en la observacion: toast.error y no llama a la API', async () => {
    render(<SeguimientoDetalleClient empresa="vida" folio="F1" />);
    fireEvent.change(await screen.findByPlaceholderText('Escribe tu observación...'), { target: { value: '   ' } });
    fireEvent.click(screen.getByText('Registrar interacción'));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/observaci/i));
    expect(llamadasEscritura()).toHaveLength(0);
  });

  it('crear con observacion: llama a la API', async () => {
    render(<SeguimientoDetalleClient empresa="vida" folio="F1" />);
    fireEvent.change(await screen.findByPlaceholderText('Escribe tu observación...'), { target: { value: 'hola' } });
    fireEvent.click(screen.getByText('Registrar interacción'));
    await waitFor(() => expect(llamadasEscritura()).toHaveLength(1));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('nota resuelta: pide estado=todos y muestra el detalle', async () => {
    global.fetch = jest.fn(async (url: string) => {
      const u = new URL(url, 'http://localhost');
      if (u.pathname === '/api/seguimientos') {
        const estado = u.searchParams.get('estado') ?? 'activo';
        const resuelta = { ...nota, knumfoli: '002433', seguimiento: { id: 5, estado: 'resuelto' } };
        return { ok: true, json: async () => ({ data: estado === 'todos' ? [resuelta] : [] }) };
      }
      return { ok: true, json: async () => [inter] };
    }) as any;
    render(<SeguimientoDetalleClient empresa="vida" folio="002433" />);
    expect(await screen.findByText('002433')).toBeTruthy();
    expect(screen.queryByText('Nota no encontrada.')).toBeNull();
  });

  it('editar dejando ambos vacios: toast.error y no llama a la API', async () => {
    const { container } = render(<SeguimientoDetalleClient empresa="vida" folio="F1" />);
    await screen.findByText('algo');
    // botones del historial: lapiz (1o), papelera (2o)
    const lapiz = container.querySelector('svg.lucide-pencil')!.closest('button')!;
    fireEvent.click(lapiz);
    fireEvent.change(container.querySelectorAll('textarea')[1], { target: { value: '' } });
    fireEvent.click(container.querySelector('svg.lucide-check')!.closest('button')!);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/observaci/i));
    expect(llamadasEscritura()).toHaveLength(0);
  });
});
