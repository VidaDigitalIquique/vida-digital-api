import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from './route';
import { sql } from '@/lib/db';
import { getServerSession } from 'next-auth';
import flags from '@/config/feature-flags.json';

vi.mock('@/lib/db', () => ({ sql: vi.fn() }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/config/feature-flags.json', () => ({ default: { bodega_despachos_doble: true } }));

const mockSql = vi.mocked(sql);
const mockSession = vi.mocked(getServerSession);
const flag = flags as unknown as Record<string, boolean>;

const makeReq = (body: unknown, raw = false): any =>
  new Request('http://localhost/api/bodega/despachos/5/empresa', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: raw ? String(body) : JSON.stringify(body),
  });

const asQuery = (call: any) => (Array.isArray(call) ? call.join(' ') : String(call));

const adminAmbas = { user: { nombre: 'A', rol: 'admin', empresas: [1, 2] } };
const bodegueroUna = { user: { nombre: 'B', rol: 'bodeguero', empresas: [1] } };
const vendedor = { user: { nombre: 'V', rol: 'vendedor', empresas: [1, 2] } };

const ctx = { params: { id: '5' } } as any;

describe('PATCH /api/bodega/despachos/[id]/empresa', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flag.bodega_despachos_doble = true;
    mockSession.mockResolvedValue(adminAmbas as any);
  });

  it('16. sin sesion devuelve 401 sin UPDATE', async () => {
    mockSession.mockResolvedValue(null as any);
    const res = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res.status).toBe(401);
    expect(mockSql).not.toHaveBeenCalled();
  });

  it('17. flag OFF devuelve 404 sin consultar la base', async () => {
    flag.bodega_despachos_doble = false;
    const res = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('No encontrado');
    expect(mockSql).not.toHaveBeenCalled();
  });

  it('18. rol vendedor devuelve 403 sin UPDATE', async () => {
    mockSession.mockResolvedValue(vendedor as any);
    const res = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Acceso denegado');
    expect(mockSql).not.toHaveBeenCalled();
  });

  it.each(['abc', '1.5', '0', '-2'])('19. id "%s" devuelve 400', async (id) => {
    const res = await PATCH(makeReq({ empresa_id: 1 }), { params: { id } } as any);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('id inválido');
    expect(mockSql).not.toHaveBeenCalled();
  });

  it.each([
    ['empresa_id=0', { empresa_id: 0 }],
    ['empresa_id=3', { empresa_id: 3 }],
    ['empresa_id="1"', { empresa_id: '1' }],
    ['empresa_id=null', { empresa_id: null }],
    ['body vacio', {}],
  ])('20. %s devuelve 400', async (_n, body) => {
    const res = await PATCH(makeReq(body), ctx);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Selecciona VIDA DIGITAL o SANJH');
    expect(mockSql).not.toHaveBeenCalled();
  });

  it('20b. JSON roto devuelve 400', async () => {
    const res = await PATCH(makeReq('{no es json', true), ctx);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Selecciona VIDA DIGITAL o SANJH');
    expect(mockSql).not.toHaveBeenCalled();
  });

  it('21. empresa fuera de las del usuario devuelve 403 sin UPDATE', async () => {
    mockSession.mockResolvedValue(bodegueroUna as any);
    const res = await PATCH(makeReq({ empresa_id: 2 }), ctx);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Acceso denegado a esta empresa');
    expect(mockSql).not.toHaveBeenCalled();
  });

  it('22. despacho inexistente devuelve 404', async () => {
    mockSql.mockResolvedValueOnce([] as any);
    const res = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Despacho no encontrado');
    expect(mockSql).toHaveBeenCalledTimes(1);
  });

  it.each(['auto', 'manual'])('23. despacho con empresa_origen=%s devuelve 409 sin UPDATE', async (origen) => {
    mockSql.mockResolvedValueOnce([{ id: 5, empresa_origen: origen }] as any);
    const res = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('La empresa de este despacho ya está confirmada');
    expect(mockSql).toHaveBeenCalledTimes(1);
  });

  it('24. empresa_origen NULL y empresa_id distinto: 200 y UPDATE a destino + manual', async () => {
    mockSql
      .mockResolvedValueOnce([{ id: 5, empresa_origen: null }] as any)
      .mockResolvedValueOnce([] as any);
    const res = await PATCH(makeReq({ empresa_id: 2 }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 5,
      empresa_id: 2,
      empresa_origen: 'manual',
      empresa_nombre: 'VIDA DIGITAL',
    });
    expect(mockSql).toHaveBeenCalledTimes(2);
    const update = mockSql.mock.calls[1] as any[];
    const texto = asQuery(update[0]);
    expect(texto).toContain('UPDATE public.despachos_bodega');
    expect(texto).toContain("empresa_origen = 'manual'");
    expect(update.slice(1)).toEqual([2, 5]);
  });

  it('25. empresa_origen NULL y misma empresa: 200 y queda manual', async () => {
    mockSql
      .mockResolvedValueOnce([{ id: 5, empresa_origen: null }] as any)
      .mockResolvedValueOnce([] as any);
    const res = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).empresa_origen).toBe('manual');
    const update = mockSql.mock.calls[1] as any[];
    expect(update.slice(1)).toEqual([1, 5]);
  });

  it('26. admin con ambas empresas asigna a 1 y luego a 2', async () => {
    mockSql
      .mockResolvedValueOnce([{ id: 5, empresa_origen: null }] as any)
      .mockResolvedValueOnce([] as any);
    const res1 = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res1.status).toBe(200);
    expect((await res1.json()).empresa_nombre).toBe('SANJH');

    mockSql
      .mockResolvedValueOnce([{ id: 6, empresa_origen: null }] as any)
      .mockResolvedValueOnce([] as any);
    const res2 = await PATCH(makeReq({ empresa_id: 2 }), { params: { id: '6' } } as any);
    expect(res2.status).toBe(200);
    expect((await res2.json()).empresa_nombre).toBe('VIDA DIGITAL');
  });

  it('27. error de base devuelve 500 generico', async () => {
    mockSql.mockRejectedValueOnce(new Error('detalle interno'));
    const res = await PATCH(makeReq({ empresa_id: 1 }), ctx);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Error al asignar la empresa' });
  });
});
