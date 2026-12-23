import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { sql } from '@/lib/db';
import { NextResponse } from 'next/server';
import { uploadImage } from '@/lib/cloudinary';
import { normalizarFolio } from '@/lib/despachos-ia';

const FOLIO_RE = /^\d{1,10}$/;

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { imageBase64, mimeType, empresaId, folio } = body;

    if (!imageBase64 || !mimeType) {
      return NextResponse.json({ error: 'Faltan datos requeridos' }, { status: 400 });
    }

    // Solo Sanjh (1) y Vida Digital (2), como numero entero
    const empresaNum = Number(empresaId);
    if (typeof empresaId !== 'number' || (empresaNum !== 1 && empresaNum !== 2)) {
      return NextResponse.json({ error: 'Empresa inválida' }, { status: 400 });
    }

    if (typeof folio !== 'string' || !FOLIO_RE.test(folio)) {
      return NextResponse.json({ error: 'Número de nota inválido' }, { status: 400 });
    }

    // Mismo control de empresa que /api/despachos/process
    const empresasSesion = (session.user as { empresas?: unknown[] }).empresas ?? [];
    if (!empresasSesion.map(Number).includes(empresaNum)) {
      return NextResponse.json({ error: 'Acceso denegado a esta empresa' }, { status: 403 });
    }

    // 1. Normalizar el folio en servidor (fuente de verdad)
    const folioNorm = normalizarFolio(folio);

    // 2. Subir imagen a Cloudinary en carpeta despachos/
    const fecha = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const publicId = `${fecha}/${folioNorm}_${Date.now()}`;
    const uploadResult = await uploadImage(
      `data:${mimeType};base64,${imageBase64}`,
      'despachos',
      publicId,
    );

    // 3. Guardar en Neon
    const usuario = session.user as { name?: string; email?: string } | undefined;
    const subidoPor = usuario?.name ?? usuario?.email ?? 'desconocido';
    await sql`
      INSERT INTO public.despachos_bodega (folio, imagen_url, empresa_id, subido_por, empresa_origen)
      VALUES (${folioNorm}, ${uploadResult.secure_url}, ${empresaNum}, ${subidoPor}, 'bodeguero')
    `;

    return NextResponse.json({ ok: true, folio: folioNorm, imagen_url: uploadResult.secure_url });
  } catch (error: unknown) {
    console.error('POST /api/despachos/procesar error:', error);
    const mensaje =
      error instanceof Error
        ? error.message
        : typeof (error as { message?: unknown })?.message === 'string'
          ? (error as { message: string }).message
          : 'No se pudo guardar la nota';
    return NextResponse.json({ error: mensaje }, { status: 500 });
  }
}
