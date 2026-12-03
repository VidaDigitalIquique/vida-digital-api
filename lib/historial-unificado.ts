import { sql } from '@/lib/db';
import { resumenPrecios } from '@/lib/precios-ventas';
import { porcentajeSobreCosto } from '@/lib/vendedores-detalle';
import { lineasDeCodigoPlegado, type EmpresaVentas, type LineaProducto } from '@/lib/ventas-producto';

const NOMBRE_EMPRESA = { vida: 'Vida Digital', sanjh: 'SANJH' } as const;
const SIN_VENDEDOR = 'Sin vendedor';

type LineaEmpresa = LineaProducto & { empresa: EmpresaVentas };

/** Imagen decorativa: si falla la consulta, el historial sigue sin ella. */
async function imagenDeCodigo(codigo: string): Promise<string | null> {
  try {
    const filas = await sql`
      SELECT imagen_url FROM public.productos
      WHERE upper(btrim(codigo)) = upper(btrim(${codigo}))
        AND empresa_id IN (1,2) AND imagen_url IS NOT NULL
      ORDER BY fecha_ingreso DESC NULLS LAST, id DESC LIMIT 1`;
    return (filas as { imagen_url: string | null }[])[0]?.imagen_url ?? null;
  } catch (error) {
    console.error('historial unificado: imagen no disponible', error);
    return null;
  }
}

/** Historial de un codigo con las ventas de Vida Digital y SANJH juntas. */
export async function historialUnificado(codigo: string, verCosto: boolean) {
  const [vida, sanjh, imagen_url] = await Promise.all([
    lineasDeCodigoPlegado('vida', codigo),
    lineasDeCodigoPlegado('sanjh', codigo),
    imagenDeCodigo(codigo),
  ]);

  const lineas: LineaEmpresa[] = [
    ...vida.lineas.map(l => ({ ...l, empresa: 'vida' as const })),
    ...sanjh.lineas.map(l => ({ ...l, empresa: 'sanjh' as const })),
  // Desempate por empresa: vida antes que sanjh (inverso del alfabetico).
  ].sort((a, b) =>
    b.fecha.localeCompare(a.fecha) || b.nota.localeCompare(a.nota) || b.empresa.localeCompare(a.empresa));

  // Una venta por fila: la misma nota puede existir en las dos empresas, no se deduplica.
  const porVendedor = new Map<string, { vendedor: string; filas: object[] }>();
  for (const l of lineas) {
    const nombre = l.vendedor?.trim() || SIN_VENDEDOR;
    const clave = nombre.toUpperCase();
    const grupo = porVendedor.get(clave) ?? { vendedor: nombre, filas: [] };
    grupo.filas.push({
      fecha: l.fecha,
      nota: l.nota,
      empresa: l.empresa,
      empresa_nombre: NOMBRE_EMPRESA[l.empresa],
      cliente: l.cliente,
      precio: l.precio,
      cajas: l.cajas,
      ...(verCosto ? { costo: l.costo, porcentaje: porcentajeSobreCosto(l.precio, l.costo) } : {}),
    });
    porVendedor.set(clave, grupo);
  }

  const grupos = Array.from(porVendedor.values()).sort((a, b) => {
    if (a.vendedor === SIN_VENDEDOR) return 1;
    if (b.vendedor === SIN_VENDEDOR) return -1;
    return a.vendedor.localeCompare(b.vendedor);
  });

  const empresas = new Set(lineas.map(l => l.empresa));
  const empresa_nombre = empresas.size === 1
    ? NOMBRE_EMPRESA[lineas[0].empresa]
    : `${NOMBRE_EMPRESA.vida} y ${NOMBRE_EMPRESA.sanjh}`;

  return {
    codigo,
    empresa: 'todas' as const,
    empresa_nombre,
    ver_costo: verCosto,
    imagen_url,
    precios: {
      ...resumenPrecios(lineas.map(l => l.precio)),
      clientes_excluidos: vida.patronesExcluidos + sanjh.patronesExcluidos,
    },
    grupos,
  };
}
