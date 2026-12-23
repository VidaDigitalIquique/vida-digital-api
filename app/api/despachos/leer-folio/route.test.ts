/**
 * @jest-environment node
 */
// Fase B s35a: POST /api/despachos/leer-folio propone el folio con la misma IA
// (prompt y maxOutputTokens: 50 intactos); NULL/vacio -> 200 {folio:null};
// fallo real de Gemini (null o excepcion) -> 502.
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/gemini', () => ({ callGeminiText: jest.fn() }));
jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      body,
      json: async () => body,
    }),
  },
}));

import { getServerSession } from 'next-auth';
import { callGeminiText } from '@/lib/gemini';
import { POST } from './route';

type Res = { status: number; body: { error?: string; folio?: string | null } };

const sessionMock = getServerSession as unknown as jest.Mock;
const geminiMock = callGeminiText as jest.Mock;

const sesion = { user: { name: 'bodeguero1', rol: 'bodeguero', empresas: [1, 2] } };

function req(payload: Record<string, unknown>) {
  return { json: async () => payload } as unknown as Request;
}

async function llamar(payload: Record<string, unknown>): Promise<Res> {
  return (await POST(req(payload))) as unknown as Res;
}

const base = { imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg' };

describe('POST /api/despachos/leer-folio (s35a)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    geminiMock.mockResolvedValue('002642');
  });

  it('sin sesion responde 401 y no llama IA', async () => {
    sessionMock.mockResolvedValue(null);
    const res = await llamar(base);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('No autorizado');
    expect(geminiMock).not.toHaveBeenCalled();
  });

  it('faltan imageBase64 o mimeType responde 400 y no llama IA', async () => {
    sessionMock.mockResolvedValue(sesion);
    const sinImagen = await llamar({ mimeType: 'image/jpeg' });
    expect(sinImagen.status).toBe(400);
    expect(sinImagen.body.error).toBe('Faltan datos requeridos');
    const sinMime = await llamar({ imageBase64: 'aGVsbG8=' });
    expect(sinMime.status).toBe(400);
    expect(sinMime.body.error).toBe('Faltan datos requeridos');
    expect(geminiMock).not.toHaveBeenCalled();
  });

  it('llama a Gemini con el prompt y opciones originales', async () => {
    sessionMock.mockResolvedValue(sesion);
    const res = await llamar(base);
    expect(res.status).toBe(200);
    expect(geminiMock).toHaveBeenCalledTimes(1);
    const [prompt, opciones] = geminiMock.mock.calls[0];
    expect(prompt).toBe('Cual es el numero de folio/nota/guia de este documento? Responde SOLO digitos o NULL.');
    expect(opciones.temperature).toBe(0);
    expect(opciones.maxOutputTokens).toBe(50);
    expect(opciones.systemInstruction).toContain('Responde SOLO con los digitos del numero de folio');
    expect(opciones.systemInstruction).toContain('responde exactamente: NULL');
    expect(opciones.images).toEqual([{ base64: 'aGVsbG8=', mimeType: 'image/jpeg' }]);
  });

  it.each(['NULL', 'null', '0', '00', '000', 'none', 'n/a', ''])(
    'si la IA responde %p devuelve 200 con folio null',
    async (texto) => {
      sessionMock.mockResolvedValue(sesion);
      geminiMock.mockResolvedValue(texto);
      const res = await llamar(base);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ folio: null });
    },
  );

  it.each([
    ['002642', '002642'],
    ['2642', '002642'],
    ['1', '000001'],
    ['1234567', '1234567'],
  ])('si la IA responde %p devuelve folio normalizado %p', async (texto, esperado) => {
    sessionMock.mockResolvedValue(sesion);
    geminiMock.mockResolvedValue(texto);
    const res = await llamar(base);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ folio: esperado });
  });

  it.each(['abc', '12 34', '12.642'])('si la IA responde %p (no digitos) devuelve folio null', async (texto) => {
    sessionMock.mockResolvedValue(sesion);
    geminiMock.mockResolvedValue(texto);
    const res = await llamar(base);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ folio: null });
  });

  it('si callGeminiText devuelve null (sin claves o todos fallan) responde 502', async () => {
    sessionMock.mockResolvedValue(sesion);
    geminiMock.mockResolvedValue(null);
    const res = await llamar(base);
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('No se pudo leer el número');
  });

  it('si callGeminiText lanza excepcion responde 502', async () => {
    sessionMock.mockResolvedValue(sesion);
    geminiMock.mockRejectedValue(new Error('boom'));
    const res = await llamar(base);
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('No se pudo leer el número');
  });
});
