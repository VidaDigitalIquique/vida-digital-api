/**
 * @jest-environment node
 */
// Fase B s35a: /api/despachos/procesar ya no llama a Gemini; exige folio (string
// 1 a 10 digitos), lo normaliza en servidor y mantiene permisos y empresa_origen.
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/db', () => ({ sql: jest.fn() }));
jest.mock('@/lib/gemini', () => ({ callGeminiText: jest.fn() }));
jest.mock('@/lib/cloudinary', () => ({ uploadImage: jest.fn() }));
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
import { sql } from '@/lib/db';
import { callGeminiText } from '@/lib/gemini';
import { uploadImage } from '@/lib/cloudinary';
import { POST } from './route';

type Res = {
  status: number;
  body: { error?: string; folio?: string; ok?: boolean; imagen_url?: string };
};

const sessionMock = getServerSession as unknown as jest.Mock;
const sqlMock = sql as unknown as jest.Mock;
const geminiMock = callGeminiText as jest.Mock;
const uploadMock = uploadImage as unknown as jest.Mock;

const sesion = (empresas: number[]) => ({
  user: { name: 'bodeguero1', rol: 'bodeguero', empresas },
});

function req(payload: Record<string, unknown>) {
  return { json: async () => payload } as unknown as Request;
}

async function llamar(payload: Record<string, unknown>): Promise<Res> {
  return (await POST(req(payload))) as unknown as Res;
}

const base = {
  imageBase64: 'aGVsbG8=',
  mimeType: 'image/jpeg',
  empresaId: 1,
  folio: '002642',
};

describe('POST /api/despachos/procesar (s35a)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    sqlMock.mockResolvedValue([]);
    uploadMock.mockResolvedValue({ secure_url: 'https://res.cloudinary.com/x/y.jpg' });
  });

  it('sin sesion responde 401 y no sube ni guarda', async () => {
    sessionMock.mockResolvedValue(null);
    const res = await llamar(base);
    expect(res.status).toBe(401);
    expect(uploadMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
    expect(geminiMock).not.toHaveBeenCalled();
  });

  it('faltan imageBase64 o mimeType responde 400 sin subir ni guardar', async () => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    const sinImagen = await llamar({ mimeType: 'image/jpeg', empresaId: 1, folio: '002642' });
    expect(sinImagen.status).toBe(400);
    expect(sinImagen.body.error).toBe('Faltan datos requeridos');
    const sinMime = await llamar({ imageBase64: 'aGVsbG8=', empresaId: 1, folio: '002642' });
    expect(sinMime.status).toBe(400);
    expect(sinMime.body.error).toBe('Faltan datos requeridos');
    expect(uploadMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it.each([3, -1, 'sanjh', '2', '1', 0, null])(
    'empresaId %p responde 400 Empresa inválida sin subir ni guardar',
    async (empresaId) => {
      sessionMock.mockResolvedValue(sesion([1, 2]));
      const res = await llamar({ ...base, empresaId });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Empresa inválida');
      expect(uploadMock).not.toHaveBeenCalled();
      expect(sqlMock).not.toHaveBeenCalled();
      expect(geminiMock).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, null, '', 'abc', '12 34', '-1', '12345678901', 2642])(
    'folio %p responde 400 Número de nota inválido sin subir ni guardar',
    async (folio) => {
      sessionMock.mockResolvedValue(sesion([1, 2]));
      const payload: Record<string, unknown> = { ...base, empresaId: 1 };
      if (folio === undefined) delete payload.folio;
      else payload.folio = folio;
      const res = await llamar(payload);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Número de nota inválido');
      expect(uploadMock).not.toHaveBeenCalled();
      expect(sqlMock).not.toHaveBeenCalled();
      expect(geminiMock).not.toHaveBeenCalled();
    },
  );

  it('usuario sin la empresa enviada responde 403 sin subir ni guardar', async () => {
    sessionMock.mockResolvedValue(sesion([1]));
    const res = await llamar({ ...base, empresaId: 2 });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Acceso denegado a esta empresa');
    expect(uploadMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it.each([
    ['1', '000001'],
    ['2642', '002642'],
    ['002642', '002642'],
    ['1234567', '1234567'],
  ])('folio %p se normaliza a %p en respuesta, Cloudinary e INSERT', async (folio, esperado) => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    const res = await llamar({ ...base, folio });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      folio: esperado,
      imagen_url: 'https://res.cloudinary.com/x/y.jpg',
    });

    expect(uploadMock).toHaveBeenCalledTimes(1);
    const [, folder, publicId] = uploadMock.mock.calls[0];
    expect(folder).toBe('despachos');
    expect(publicId).toContain(`/${esperado}_`);

    expect(sqlMock).toHaveBeenCalledTimes(1);
    const [strings, ...valores] = sqlMock.mock.calls[0];
    const texto = (strings as string[]).join('?');
    expect(valores).toContain(esperado);
    expect(texto).toContain('empresa_origen');
    expect(texto).toContain("'bodeguero'");
  });

  it('no llama a Gemini en ningun caso valido', async () => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    const res = await llamar(base);
    expect(res.status).toBe(200);
    expect(geminiMock).not.toHaveBeenCalled();
  });

  it('empresa 1 valida: guarda empresa_id 1', async () => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    const res = await llamar({ ...base, empresaId: 1 });
    expect(res.status).toBe(200);
    const [, ...valores] = sqlMock.mock.calls[0];
    expect(valores).toContain(1);
  });

  it('empresa 2 valida: guarda empresa_id 2 y empresa_origen bodeguero', async () => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    const res = await llamar({ ...base, empresaId: 2 });
    expect(res.status).toBe(200);
    const [strings, ...valores] = sqlMock.mock.calls[0];
    expect(valores).toContain(2);
    expect((strings as string[]).join('?')).toContain("'bodeguero'");
  });

  it('si Cloudinary falla responde 500 sin guardar', async () => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    uploadMock.mockRejectedValue(new Error('cloudinary caido'));
    const res = await llamar(base);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('cloudinary caido');
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('si Cloudinary rechaza con objeto plano extrae su message', async () => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    uploadMock.mockRejectedValue({ message: 'Must supply api_key', http_code: 400 });
    const res = await llamar(base);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Must supply api_key');
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('si Cloudinary rechaza con objeto sin message responde mensaje genérico', async () => {
    sessionMock.mockResolvedValue(sesion([1, 2]));
    uploadMock.mockRejectedValue({});
    const res = await llamar(base);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudo guardar la nota');
    expect(sqlMock).not.toHaveBeenCalled();
  });
});
