/**
 * @jest-environment node
 */
// Fase B — s32: cruce folio+codigos contra vida/sanjh.itemdcto.
const sqlMock = jest.fn();

jest.mock('@/lib/db', () => ({
  sql: (...args: any[]) => sqlMock(...args),
}));

import {
  determinarEmpresaDespacho,
  normalizarCodigosDespacho,
  normalizarFolioDespacho,
} from './despacho-empresa';

const ultimaLlamada = () => sqlMock.mock.calls[sqlMock.mock.calls.length - 1] as any[];

describe('lib/despacho-empresa', () => {
  beforeEach(() => {
    sqlMock.mockReset();
  });

  it('ejemplo real 1: vida=2, sanjh=0 -> vida/2', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'vida', coincidencias: 2 },
      { esquema: 'sanjh', coincidencias: 0 },
    ]);
    await expect(determinarEmpresaDespacho('002559', ['J4610', 'J3410'])).resolves.toEqual({
      esquema: 'vida',
      empresaId: 2,
    });
  });

  it('ejemplo real 2: sanjh=1, vida=0 -> sanjh/1', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'vida', coincidencias: 0 },
      { esquema: 'sanjh', coincidencias: 1 },
    ]);
    await expect(determinarEmpresaDespacho('002532', ['PP-019202'])).resolves.toEqual({
      esquema: 'sanjh',
      empresaId: 1,
    });
  });

  it('empate 1-1 -> null aunque el folio exista en una empresa', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'vida', coincidencias: 1 },
      { esquema: 'sanjh', coincidencias: 1 },
    ]);
    await expect(determinarEmpresaDespacho('002532', ['PP-019202'])).resolves.toBeNull();
  });

  it('cero coincidencias 0-0 con folio existente -> null', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'vida', coincidencias: 0 },
      { esquema: 'sanjh', coincidencias: 0 },
    ]);
    await expect(determinarEmpresaDespacho('002559', ['XXXX'])).resolves.toBeNull();
  });

  it('folio con ceros/espacios se normaliza sin ceros a la izquierda', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'vida', coincidencias: 1 },
      { esquema: 'sanjh', coincidencias: 0 },
    ]);
    expect(normalizarFolioDespacho(' 0002559 ')).toBe('2559');
    await determinarEmpresaDespacho(' 0002559 ', ['J4610']);
    const llamada = ultimaLlamada();
    expect(llamada[1]).toBe('2559');
    expect(llamada[3]).toBe('2559');
  });

  it('codigos en minuscula/espacios/duplicados se normalizan y deduplican', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'vida', coincidencias: 1 },
      { esquema: 'sanjh', coincidencias: 0 },
    ]);
    expect(normalizarCodigosDespacho([' j4610 ', 'J4610', '', 123])).toEqual(['J4610', '123']);
    await determinarEmpresaDespacho('2559', [' j4610 ', 'J4610', '']);
    const llamada = ultimaLlamada();
    expect(llamada[2]).toEqual(['J4610']);
    expect(llamada[4]).toEqual(['J4610']);
  });

  it('codigos vacios o folio sin digitos -> null sin consultar DB', async () => {
    await expect(determinarEmpresaDespacho('002559', [])).resolves.toBeNull();
    await expect(determinarEmpresaDespacho('000', ['J4610'])).resolves.toBeNull();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it('coincidencias como string se parsean numericamente', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'vida', coincidencias: '2' },
      { esquema: 'sanjh', coincidencias: '0' },
    ]);
    await expect(determinarEmpresaDespacho('002559', ['J4610'])).resolves.toEqual({
      esquema: 'vida',
      empresaId: 2,
    });
  });

  it('el SQL usa las columnas y funciones esperadas', async () => {
    sqlMock.mockResolvedValue([]);
    await determinarEmpresaDespacho('2559', ['J4610']);
    const sqlTexto = ultimaLlamada()[0].join('?');
    for (const frag of [
      'vida.itemdcto',
      'sanjh.itemdcto',
      'ltrim(btrim',
      'upper(btrim',
      'ANY(',
      'count(DISTINCT',
    ]) {
      expect(sqlTexto).toContain(frag);
    }
  });

  it('esquema desconocido o fila sin esquema no revienta', async () => {
    sqlMock.mockResolvedValue([
      { esquema: 'otro', coincidencias: 5 },
      { coincidencias: 3 },
    ]);
    await expect(determinarEmpresaDespacho('2559', ['J4610'])).resolves.toBeNull();
    sqlMock.mockResolvedValue([
      { esquema: 'otro', coincidencias: 5 },
      { esquema: 'sanjh', coincidencias: 1 },
    ]);
    await expect(determinarEmpresaDespacho('2559', ['J4610'])).resolves.toEqual({
      esquema: 'sanjh',
      empresaId: 1,
    });
  });
});
