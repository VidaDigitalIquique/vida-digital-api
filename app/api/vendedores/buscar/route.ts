import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import flags from '@/config/feature-flags.json';
import { hoyCL } from '@/lib/fechas';
import { puedeVerVendedores } from '@/lib/roles';
import { buscarCodigosExactos, buscarNotas, unificarCodigos } from '@/lib/vendedores-notas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const rol = (session.user as unknown as { rol?: string })?.rol;
  if (!puedeVerVendedores(rol)) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });

  if (!flags['vendedores-buscador']) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const q = new URL(request.url).searchParams.get('q') ?? '';
  // Menos de 2 caracteres: se responde vacio mientras el usuario tipea, sin tocar la base.
  if (q.trim().length < 2) return NextResponse.json({ notas: [] });

  const porCodigo = Boolean(flags['vendedores-buscador-codigo']);
  const todos = Boolean(flags['vendedores-buscador-todos']);

  try {
    const resultado = await buscarNotas(q, hoyCL(), porCodigo, todos);
    // Sin las DOS flags la respuesta es exactamente la de hoy (solo notas).
    if (porCodigo && flags['vendedores-historial-codigo']) {
      const codigos = await buscarCodigosExactos(q);
      return NextResponse.json({
        ...resultado,
        codigos: flags['vendedores-historial-unificado'] ? unificarCodigos(codigos) : codigos,
      });
    }
    return NextResponse.json(resultado);
  } catch (error) {
    console.error('GET /api/vendedores/buscar error:', error);
    return NextResponse.json({ error: 'Error al consultar notas' }, { status: 500 });
  }
}
