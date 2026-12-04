import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import flags from '@/config/feature-flags.json';
import { resumenPrecios } from '@/lib/precios-ventas';
import { puedeVerGananciaVendedores, puedeVerVendedores } from '@/lib/roles';
import { lineasDeProducto, schemaDeEmpresa } from '@/lib/ventas-producto';
import { porcentajeSobreCosto } from '@/lib/vendedores-detalle';
import { historialUnificado } from '@/lib/historial-unificado';

export const dynamic = 'force-dynamic';

const NOMBRE_EMPRESA = { vida: 'Vida Digital', sanjh: 'SANJH' } as const;
const SIN_VENDEDOR = 'Sin vendedor';

interface FilaHistorial {
  fecha: string;
  nota: string;
  cliente: string | null;
  precio: number;
  cajas: number;
  costo?: number;
  porcentaje?: number | null;
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const rol = (session.user as unknown as { rol?: string })?.rol;
  if (!puedeVerVendedores(rol)) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });

  if (!flags['vendedores-historial-codigo']) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  const { searchParams } = new URL(request.url);
  const codigo = searchParams.get('codigo');
  const todas = searchParams.get('empresaSlug') === 'todas' && Boolean(flags['vendedores-historial-unificado']);
  const schema = schemaDeEmpresa(searchParams.get('empresaSlug'));
  if (!codigo?.trim() || (!schema && !todas)) {
    return NextResponse.json({ error: 'Faltan parametros (codigo, empresaSlug)' }, { status: 400 });
  }

  const verCosto = puedeVerGananciaVendedores(rol);

  try {
    if (todas) return NextResponse.json(await historialUnificado(codigo, verCosto));
    if (!schema) throw new Error('empresa invalida');
    const { lineas, patronesExcluidos } = await lineasDeProducto(schema, codigo);

    const porVendedor = new Map<string, FilaHistorial[]>();
    for (const l of lineas) {
      const fila: FilaHistorial = {
        fecha: l.fecha,
        nota: l.nota,
        cliente: l.cliente,
        precio: l.precio,
        cajas: l.cajas,
        ...(verCosto ? { costo: l.costo, porcentaje: porcentajeSobreCosto(l.precio, l.costo) } : {}),
      };
      const vendedor = l.vendedor?.trim() || SIN_VENDEDOR;
      const filas = porVendedor.get(vendedor) ?? [];
      filas.push(fila);
      porVendedor.set(vendedor, filas);
    }

    const grupos = Array.from(porVendedor.entries())
      .map(([vendedor, filas]) => ({ vendedor, filas }))
      .sort((a, b) => {
        if (a.vendedor === SIN_VENDEDOR) return 1;
        if (b.vendedor === SIN_VENDEDOR) return -1;
        return a.vendedor.localeCompare(b.vendedor);
      });

    return NextResponse.json({
      codigo,
      empresa: schema,
      empresa_nombre: NOMBRE_EMPRESA[schema],
      ver_costo: verCosto,
      precios: { ...resumenPrecios(lineas.map(l => l.precio)), clientes_excluidos: patronesExcluidos },
      grupos,
    });
  } catch (error) {
    console.error('GET /api/vendedores/historial error:', error);
    return NextResponse.json({ error: 'Error al consultar historial' }, { status: 500 });
  }
}
