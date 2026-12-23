/**
 * @jest-environment node
 */
// Fase B s34: /api/despachos/procesar solo acepta empresa 1 o 2 (numero entero),
// valida pertenencia y guarda empresa_origen = 'bodeguero'. La IA no cambia.
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/db', () => ({ sql: jest.fn() }));
jest.mock('@/lib/gemini', () => ({ callGeminiText: jest.fn() }));
jest.mock('@/lib/cloudinary', () => ({ uploadImage: jest.fn() }));
jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: any, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      body,
      json: async () => body,
    }),
  },
}));

import { getServerSession } from 'next-auth';
import { sql } from '@/lib/db';
import { callGeminiText } from '@/lib/gemini';
import { uploadImage } from '@/lib/cloudinary';
import { POST } from './route';

const sesion = (empresas: number[]) => ({
  user: { name: 'bodeguero1', rol: 'bodeguero', empresas },
});

function req(payload: Record<string, unknown>) {
  return { json: async () => payload } as any;
}

const base = {
  imageBase64: 'aGVsbG8=',
  mimeType: 'image/jpeg',
  empresaId: 1,
};

describe('POST /api/despachos/procesar (s34)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (sql as unknown as jest.Mock).mockResolvedValue([]);
    (callGeminiText as jest.Mock).mockResolvedValue('002642');
    (uploadImage as jest.Mock).mockResolvedValue({ secure_url: 'https://res.cloudinary.com/x/y.jpg' });
  });

  it('sin sesion responde 401 y no llama IA', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);
    const res: any = await POST(req(base));
    expect(res.status).toBe(401);
    expect(callGeminiText).not.toHaveBeenCalled();
  });

  it('faltan datos responde 400 y no llama IA', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1, 2]));
    const res: any = await POST(req({ mimeType: 'image/jpeg', empresaId: 1 }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Faltan datos requeridos');
    expect(callGeminiText).not.toHaveBeenCalled();
  });

  it.each([3, -1, 'sanjh', '2', '1'])('empresaId %p responde 400 Empresa inválida sin llamar IA', async (empresaId) => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1, 2]));
    const res: any = await POST(req({ ...base, empresaId }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Empresa inválida');
    expect(callGeminiText).not.toHaveBeenCalled();
    expect(uploadImage).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  it.each([0, null])('empresaId %p responde 400 sin llamar IA', async (empresaId) => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1, 2]));
    const res: any = await POST(req({ ...base, empresaId }));
    expect(res.status).toBe(400);
    expect(callGeminiText).not.toHaveBeenCalled();
    expect(uploadImage).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  it('usuario sin la empresa enviada responde 403 y no llama IA', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1]));
    const res: any = await POST(req({ ...base, empresaId: 2 }));
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Acceso denegado a esta empresa');
    expect(callGeminiText).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  it('empresa 1 valida: guarda empresa_id 1 y empresa_origen bodeguero, IA intacta', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1, 2]));
    const res: any = await POST(req({ ...base, empresaId: 1 }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, folio: '002642', imagen_url: 'https://res.cloudinary.com/x/y.jpg' });

    expect(callGeminiText).toHaveBeenCalledTimes(1);
    const opciones = (callGeminiText as jest.Mock).mock.calls[0][1];
    expect(opciones.maxOutputTokens).toBe(50);
    expect(opciones.temperature).toBe(0);

    expect(sql).toHaveBeenCalledTimes(1);
    const [strings, ...valores] = (sql as unknown as jest.Mock).mock.calls[0];
    const texto = (strings as string[]).join('?');
    expect(texto).toContain('empresa_origen');
    expect(texto).toContain("'bodeguero'");
    expect(valores).toContain(1);
  });

  it('empresa 2 valida: guarda empresa_id 2 y empresa_origen bodeguero', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1, 2]));
    const res: any = await POST(req({ ...base, empresaId: 2 }));
    expect(res.status).toBe(200);
    const [, ...valores] = (sql as unknown as jest.Mock).mock.calls[0];
    expect(valores).toContain(2);
    expect((sql as unknown as jest.Mock).mock.calls[0][0].join('?')).toContain("'bodeguero'");
  });

  it.each(['NULL', 'null', 'none', ''])('si la IA no identifica (%p) responde 422 sin subir ni guardar', async (texto) => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1, 2]));
    (callGeminiText as jest.Mock).mockResolvedValue(texto);
    const res: any = await POST(req({ ...base, empresaId: 1 }));
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error: 'No se pudo identificar el folio', folio: null });
    expect(uploadImage).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  it('error inesperado de IA responde 500 sin guardar', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(sesion([1, 2]));
    (callGeminiText as jest.Mock).mockRejectedValue(new Error('boom'));
    const res: any = await POST(req({ ...base, empresaId: 1 }));
    expect(res.status).toBe(500);
    expect(uploadImage).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });
});
