import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { sql } from '@/lib/db';
import { hoyCL } from '@/lib/fechas';
import {
  armarDoble,
  buscarDespachosPorClave,
  buscarVenta,
  normalizarFolio,
} from '@/lib/bodega-despachos-doble';
import flags from '@/config/feature-flags.json';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const folio = searchParams.get('folio')?.trim();

  if (!(flags as Record<string, boolean>)['bodega_despachos_doble']) {
    if (!folio || folio.length < 2) {
      return NextResponse.json({ error: 'Folio requerido' }, { status: 400 });
    }

    try {
      const rows = await sql`
        SELECT
          d.id,
          d.folio,
          d.imagen_url,
          d.empresa_id,
          d.subido_por,
          d.created_at,
          e.nombre as empresa_nombre
        FROM public.despachos_bodega d
        LEFT JOIN public.empresas e ON e.id = d.empresa_id
        WHERE d.folio ILIKE ${'%' + folio + '%'}
        ORDER BY d.created_at DESC
        LIMIT 10
      `;

      return NextResponse.json({ data: rows });
    } catch (error: any) {
      console.error('GET /api/despachos/buscar error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  const norm = normalizarFolio(folio);
  if ('error' in norm) {
    return NextResponse.json({ error: norm.error }, { status: 400 });
  }

  try {
    const hoy = hoyCL();
    const despachos = await buscarDespachosPorClave(norm.clave);
    const [ventaVida, ventaSanjh] = await Promise.all([
      buscarVenta('vida', norm.clave, hoy),
      buscarVenta('sanjh', norm.clave, hoy),
    ]);
    const data = despachos.map((d) => ({
      id: d.id,
      folio: d.folio,
      imagen_url: d.imagen_url,
      empresa_id: d.empresa_id,
      subido_por: d.subido_por,
      created_at: d.created_at,
      empresa_nombre: d.empresa_nombre,
    }));
    return NextResponse.json({
      data,
      doble: armarDoble(despachos, { vida: ventaVida, sanjh: ventaSanjh }),
    });
  } catch (error) {
    console.error('GET /api/despachos/buscar error:', error);
    return NextResponse.json({ error: 'Error al buscar despachos' }, { status: 500 });
  }
}
