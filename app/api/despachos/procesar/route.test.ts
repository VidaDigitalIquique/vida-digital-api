/**
 * @jest-environment node
 */
// Fase B — /api/despachos/procesar conserva su control de sesion y empresa.
// s25: se retiro el lado muerto de despachos, asi que este test ya no
// compara contra esa ruta.
const getServerSession = jest.fn();
const sqlMock = jest.fn();
const callGeminiTextMock = jest.fn();
const uploadImageMock = jest.fn();
const determinarEmpresaMock = jest.fn();

jest.mock('next-auth', () => ({
  getServerSession: (...args: any[]) => getServerSession(...args),
}));

jest.mock('@/lib/db', () => ({
  sql: (...args: any[]) => sqlMock(...args),
}));

jest.mock('@/config/feature-flags.json', () => ({ bodega_despachos_empresa_auto: false }));

jest.mock('@/lib/auth', () => ({ authOptions: {} }));

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: any, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

jest.mock('@/lib/gemini', () => ({
  callGeminiText: (...args: any[]) => callGeminiTextMock(...args),
}));
jest.mock('@/lib/cloudinary', () => ({
  uploadImage: (...args: any[]) => uploadImageMock(...args),
}));
jest.mock('@/lib/despacho-empresa', () => ({
  ...jest.requireActual('@/lib/despacho-empresa'),
  determinarEmpresaDespacho: (...args: any[]) => determinarEmpresaMock(...args),
}));

let procesarPOST: any;

const reqProcesar = () =>
  ({
    json: async () => ({ imageBase64: 'abc', mimeType: 'image/jpeg', empresaId: 2 }),
  } as any);

const sesion = (rol: string, empresas: number[]) => ({ user: { rol, empresas } });

describe('/api/despachos/procesar — autorizacion por sesion y empresa', () => {
  beforeAll(async () => {
    procesarPOST = (await import('./route')).POST;
  });

  beforeEach(() => {
    getServerSession.mockReset();
    sqlMock.mockReset();
    callGeminiTextMock.mockReset();
    uploadImageMock.mockReset();

    callGeminiTextMock.mockResolvedValue('123');
    uploadImageMock.mockResolvedValue({ secure_url: 'https://x/a.jpg', public_id: 'p' });
    sqlMock.mockImplementation(async (strings: any) => {
      if (/SELECT\s+slug/i.test(strings.join('?'))) return [{ slug: 'demo' }];
      return [];
    });
  });

  it('sin sesion: procesar responde 401', async () => {
    getServerSession.mockResolvedValue(null);

    expect((await procesarPOST(reqProcesar())).status).toBe(401);
    expect(callGeminiTextMock).not.toHaveBeenCalled();
    expect(uploadImageMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('usuario autenticado de OTRA empresa: responde 403 sin llamar IA', async () => {
    getServerSession.mockResolvedValue(sesion('admin', [1]));

    expect((await procesarPOST(reqProcesar())).status).toBe(403);
    expect(callGeminiTextMock).not.toHaveBeenCalled();
    expect(uploadImageMock).not.toHaveBeenCalled();
  });

  it('bodeguero con empresa propia: responde 200 (no 403)', async () => {
    getServerSession.mockResolvedValue(sesion('bodeguero', [2]));

    expect((await procesarPOST(reqProcesar())).status).toBe(200);
  });

  it('usuario autorizado: procesar sigue funcionando con el mismo contrato', async () => {
    getServerSession.mockResolvedValue(sesion('admin', [2]));

    const res = await procesarPOST(reqProcesar());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, folio: '123', imagen_url: 'https://x/a.jpg' });
    expect(callGeminiTextMock).toHaveBeenCalledTimes(1);
    expect(uploadImageMock).toHaveBeenCalledTimes(1);
    expect(sqlMock).toHaveBeenCalledTimes(1);
  });
});

describe('/api/despachos/procesar — s32 empresa desde foto (flag)', () => {
  const flagsMock = jest.requireMock('@/config/feature-flags.json') as Record<string, boolean>;
  const reqConEmpresa = (empresaId: number) =>
    ({
      json: async () => ({ imageBase64: 'abc', mimeType: 'image/jpeg', empresaId }),
    } as any);
  const insertCall = () =>
    sqlMock.mock.calls.find((c: any[]) => /despachos_bodega/.test(c[0].join('?'))) as any[];

  beforeAll(async () => {
    procesarPOST = (await import('./route')).POST;
  });

  beforeEach(() => {
    flagsMock.bodega_despachos_empresa_auto = false;
    getServerSession.mockReset();
    sqlMock.mockReset();
    callGeminiTextMock.mockReset();
    uploadImageMock.mockReset();
    determinarEmpresaMock.mockReset();

    getServerSession.mockResolvedValue(sesion('bodeguero', [1, 2]));
    uploadImageMock.mockResolvedValue({ secure_url: 'https://x/a.jpg', public_id: 'p' });
    sqlMock.mockResolvedValue([]);
  });

  it('flag false: INSERT sin empresa_origen y sin cruce', async () => {
    callGeminiTextMock.mockResolvedValue('123');
    const res = await procesarPOST(reqConEmpresa(1));
    expect(res.status).toBe(200);
    const ins = insertCall();
    expect(ins[0].join('?')).not.toMatch(/empresa_origen/);
    expect(ins[3]).toBe(1);
    expect(determinarEmpresaMock).not.toHaveBeenCalled();
  });

  const conFlag = () => {
    flagsMock.bodega_despachos_empresa_auto = true;
  };

  it('flag true + det vida + usuario [1,2] con empresa enviada 1 -> empresa 2/origen auto', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('{"folio":"002559","codigos":["J4610","J3410"]}');
    determinarEmpresaMock.mockResolvedValue({ esquema: 'vida', empresaId: 2 });
    const res = await procesarPOST(reqConEmpresa(1));
    const ins = insertCall();
    expect(ins[3]).toBe(2);
    expect(ins[5]).toBe('auto');
    expect(determinarEmpresaMock).toHaveBeenCalledWith('002559', ['J4610', 'J3410']);
    expect(await res.json()).toEqual({ ok: true, folio: '002559', imagen_url: 'https://x/a.jpg' });
  });

  it('flag true + det vida + usuario solo [1] -> no asigna empresa ajena', async () => {
    conFlag();
    getServerSession.mockResolvedValue(sesion('admin', [1]));
    callGeminiTextMock.mockResolvedValue('{"folio":"002559","codigos":["J4610"]}');
    determinarEmpresaMock.mockResolvedValue({ esquema: 'vida', empresaId: 2 });
    await procesarPOST(reqConEmpresa(1));
    const ins = insertCall();
    expect(ins[3]).toBe(1);
    expect(ins[5]).toBeNull();
  });

  it('flag true + indeterminada -> empresa enviada y origen NULL', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('{"folio":"002559","codigos":["J4610"]}');
    determinarEmpresaMock.mockResolvedValue(null);
    await procesarPOST(reqConEmpresa(1));
    const ins = insertCall();
    expect(ins[3]).toBe(1);
    expect(ins[5]).toBeNull();
  });

  it('flag true + respuesta no-JSON "002559" -> folio 002559, codigos [], sin cruce', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('002559');
    const res = await procesarPOST(reqConEmpresa(1));
    expect(res.status).toBe(200);
    expect(determinarEmpresaMock).not.toHaveBeenCalled();
    const ins = insertCall();
    expect(ins[1]).toBe('002559');
    expect(ins[3]).toBe(1);
    expect(ins[5]).toBeNull();
  });

  it('flag true + falta folio ("NULL", {"folio":null}, {}) -> 422 sin upload ni INSERT', async () => {
    conFlag();
    for (const respuesta of ['NULL', '{"folio":null}', '{}', '{"folio":""}']) {
      callGeminiTextMock.mockResolvedValue(respuesta);
      const res = await procesarPOST(reqConEmpresa(1));
      expect(res.status).toBe(422);
      expect(await res.json()).toEqual({ error: 'No se pudo identificar el folio', folio: null });
    }
    expect(uploadImageMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('flag true + folio numerico y codigos no-array -> folio string, codigos []', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('{"folio":2559,"codigos":"J4610"}');
    await procesarPOST(reqConEmpresa(1));
    expect(determinarEmpresaMock).not.toHaveBeenCalled();
    expect(insertCall()[1]).toBe('2559');
  });

  it('flag true + cercas ```json -> parsea correctamente', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('```json\n{"folio":"002559","codigos":["J4610"]}\n```');
    determinarEmpresaMock.mockResolvedValue(null);
    const res = await procesarPOST(reqConEmpresa(1));
    expect(res.status).toBe(200);
    expect(determinarEmpresaMock).toHaveBeenCalledWith('002559', ['J4610']);
  });

  it('flag true: una sola llamada a IA con maxOutputTokens > 50', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('{"folio":"002559","codigos":["J4610"]}');
    determinarEmpresaMock.mockResolvedValue(null);
    await procesarPOST(reqConEmpresa(1));
    expect(callGeminiTextMock).toHaveBeenCalledTimes(1);
    expect(callGeminiTextMock.mock.calls[0][1].maxOutputTokens).toBeGreaterThan(50);
  });

  it('flag true + JSON cortado -> extrae folio del texto, codigos [], sin cruce', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('{"folio":"002559","codigos":["J4610",');
    const res = await procesarPOST(reqConEmpresa(1));
    expect(res.status).toBe(200);
    expect(determinarEmpresaMock).not.toHaveBeenCalled();
    const ins = insertCall();
    expect(ins[1]).toBe('002559');
    expect(ins[3]).toBe(1);
    expect(ins[5]).toBeNull();
  });

  it('flag true + texto conversacional con "folio":"digitos" -> extrae folio', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue(
      'Aqui tienes el resultado: {"folio":"002559","codigos":["J4610"]} Gracias.',
    );
    const res = await procesarPOST(reqConEmpresa(1));
    expect(res.status).toBe(200);
    expect(determinarEmpresaMock).not.toHaveBeenCalled();
    expect(insertCall()[1]).toBe('002559');
  });

  it('flag true + texto conversacional sin folio -> 422 sin upload ni INSERT', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('No pude leer el documento, lo siento.');
    const res = await procesarPOST(reqConEmpresa(1));
    expect(res.status).toBe(422);
    expect(uploadImageMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('flag true + JSON valido con folio no numerico "N° 2559" -> 422', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('{"folio":"N° 2559","codigos":["J4610"]}');
    const res = await procesarPOST(reqConEmpresa(1));
    expect(res.status).toBe(422);
    expect(uploadImageMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('flag true: una sola llamada a IA con maxOutputTokens 2000', async () => {
    conFlag();
    callGeminiTextMock.mockResolvedValue('{"folio":"002559","codigos":["J4610"]}');
    determinarEmpresaMock.mockResolvedValue(null);
    await procesarPOST(reqConEmpresa(1));
    expect(callGeminiTextMock).toHaveBeenCalledTimes(1);
    expect(callGeminiTextMock.mock.calls[0][1].maxOutputTokens).toBe(2000);
  });

  it('flag true: guards 401/403/422 sin llamadas extra', async () => {
    conFlag();
    getServerSession.mockResolvedValue(null);
    expect((await procesarPOST(reqConEmpresa(1))).status).toBe(401);
    expect(callGeminiTextMock).not.toHaveBeenCalled();
    getServerSession.mockResolvedValue(sesion('bodeguero', [2]));
    expect((await procesarPOST(reqConEmpresa(1))).status).toBe(403);
    expect(callGeminiTextMock).not.toHaveBeenCalled();
    getServerSession.mockResolvedValue(sesion('bodeguero', [1]));
    callGeminiTextMock.mockResolvedValue('NULL');
    expect((await procesarPOST(reqConEmpresa(1))).status).toBe(422);
    expect(uploadImageMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });
});

export {};
