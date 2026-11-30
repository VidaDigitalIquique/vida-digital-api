/**
 * Resumen de precios de un producto (logica pura).
 * Fuente unica de /api/kardex y de /api/vendedores/historial: el algoritmo
 * es el mismo que tenia /api/kardex para que su salida no cambie.
 */
export type PrecioMedioStatus = 'sin_ventas' | 'sin_variacion' | 'solo_dos' | 'empate' | 'ok';

export interface ResumenPrecios {
  precio_minimo: number | null;
  precio_maximo: number | null;
  precio_medio: number | null;
  precio_medio_status: PrecioMedioStatus;
  total_ventas: number;
}

export function resumenPrecios(precios: number[]): ResumenPrecios {
  if (precios.length === 0) {
    return {
      precio_minimo: null,
      precio_maximo: null,
      precio_medio: null,
      precio_medio_status: 'sin_ventas',
      total_ventas: 0,
    };
  }

  const precioMin = Math.min(...precios);
  const precioMax = Math.max(...precios);
  let precioMedio: number | null = null;
  let status: PrecioMedioStatus;

  if (precioMin === precioMax) {
    status = 'sin_variacion';
  } else {
    const unicos: number[] = [];
    for (const p of precios) if (!unicos.includes(p)) unicos.push(p);
    unicos.sort((a, b) => a - b);
    if (unicos.length === 2) {
      status = 'solo_dos';
    } else {
      const puntoMedio = (precioMin + precioMax) / 2;
      const conDistancia = unicos.map((p) => ({ precio: p, dist: Math.abs(p - puntoMedio) }));
      conDistancia.sort((a, b) => a.dist - b.dist);
      const minDist = conDistancia[0].dist;
      const candidatos = conDistancia.filter((p) => p.dist === minDist);
      if (candidatos.length > 1) {
        status = 'empate';
      } else {
        precioMedio = candidatos[0].precio;
        status = 'ok';
      }
    }
  }

  return {
    precio_minimo: precioMin,
    precio_maximo: precioMax,
    precio_medio: precioMedio,
    precio_medio_status: status,
    total_ventas: precios.length,
  };
}
