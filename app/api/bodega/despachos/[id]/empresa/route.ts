import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { sql } from '@/lib/db';
import { EMPRESAS_DOBLE } from '@/lib/bodega-despachos-doble';
import flags from '@/config/feature-flags.json';
import { NextRequest, NextResponse } from 'next/server';

type RouteContext = { params: { id: string } };
const ROLES_PERMITIDOS = ['admin', 'bodeguero'];

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!(flags as Record<string, boolean>)['bodega_despachos_doble']) {
    return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  }

  const user = (session.user || {}) as { rol?: string; empresas?: number[] };
  if (!ROLES_PERMITIDOS.includes(String(user.rol || ''))) {
    return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
  }

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'id inválido' }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const empresaId = body?.empresa_id;
  if (typeof empresaId !== 'number' || (empresaId !== 1 && empresaId !== 2)) {
    return NextResponse.json({ error: 'Selecciona VIDA DIGITAL o SANJH' }, { status: 400 });
  }
  if (!(user.empresas || []).includes(empresaId)) {
    return NextResponse.json({ error: 'Acceso denegado a esta empresa' }, { status: 403 });
  }

  try {
    const rows = (await sql`
      SELECT id, empresa_origen FROM public.despachos_bodega WHERE id = ${id}
    `) as { id: number; empresa_origen: string | null }[];
    if (!rows[0]) {
      return NextResponse.json({ error: 'Despacho no encontrado' }, { status: 404 });
    }
    if (rows[0].empresa_origen !== null && rows[0].empresa_origen !== undefined) {
      return NextResponse.json(
        { error: 'La empresa de este despacho ya está confirmada' },
        { status: 409 }
      );
    }

    await sql`
      UPDATE public.despachos_bodega
      SET empresa_id = ${empresaId}, empresa_origen = 'manual'
      WHERE id = ${id}
    `;

    const empresa =
      empresaId === EMPRESAS_DOBLE.vida.empresa_id ? EMPRESAS_DOBLE.vida : EMPRESAS_DOBLE.sanjh;
    return NextResponse.json({
      id,
      empresa_id: empresaId,
      empresa_origen: 'manual',
      empresa_nombre: empresa.empresa_nombre,
    });
  } catch (error) {
    console.error('PATCH /api/bodega/despachos/[id]/empresa error:', error);
    return NextResponse.json({ error: 'Error al asignar la empresa' }, { status: 500 });
  }
}
