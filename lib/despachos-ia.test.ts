import { normalizarFolio } from './despachos-ia';

describe('normalizarFolio (s35a)', () => {
  it.each([
    ['1', '000001'],
    ['2642', '002642'],
    ['002642', '002642'],
    ['1234567', '1234567'],
    ['123456', '123456'],
  ])('normaliza %p a %p', (entrada, esperado) => {
    expect(normalizarFolio(entrada)).toBe(esperado);
  });
});
