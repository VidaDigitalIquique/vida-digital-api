/**
 * @jest-environment node
 */
const getServerSession = jest.fn();
const sql = jest.fn();

jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('next-auth', () => ({ getServerSession: (...a: any[]) => getServerSession(...a) }));
jest.mock('@/lib/db', () => ({ sql: (...a: any[]) => sql(...a) }));

import { POST } from './route';
import { PATCH } from './[intId]/route';

const req = (body: any) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) });
const ctxPost = { params: { id: '1' } };
const ctxPatch = { params: { id: '1', intId: '2' } };

beforeEach(() => {
  jest.clearAllMocks();
  getServerSession.mockResolvedValue({ user: { rol: 'vendedor', id: '7' } });
  sql.mockResolvedValue([{ id: 1 }]);
});

describe('interacciones sin contenido (exige observacion o proximo contacto)', () => {
  const vacios = [
    { resultado: null, proximo_contacto: null },
    { resultado: '', proximo_contacto: '' },
    { resultado: '   ', proximo_contacto: null },
    {},
  ];

  it.each(vacios)('POST %j -> 400 y no inserta', async (v) => {
    const res = await POST(req({ tipo: 'llamada', ...v }), ctxPost);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/observaci/i);
    expect(sql).not.toHaveBeenCalled();
  });

  it.each(vacios)('PATCH %j -> 400 y no actualiza', async (v) => {
    const res = await PATCH(req(v), ctxPatch);
    expect(res.status).toBe(400);
    expect(sql).not.toHaveBeenCalled();
  });

  it('POST con solo observacion -> 201', async () => {
    const res = await POST(req({ tipo: 'nota', resultado: 'hola' }), ctxPost);
    expect(res.status).toBe(201);
  });

  it('POST con solo fecha -> 201', async () => {
    const res = await POST(req({ tipo: 'nota', proximo_contacto: '2026-12-10' }), ctxPost);
    expect(res.status).toBe(201);
  });

  it('PATCH con solo observacion -> 200', async () => {
    const res = await PATCH(req({ resultado: 'hola' }), ctxPatch);
    expect(res.status).toBe(200);
  });
});
