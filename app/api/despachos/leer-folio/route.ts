import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { NextResponse } from 'next/server';
import { leerFolioIA, normalizarFolio } from '@/lib/despachos-ia';

const FOLIO_RE = /^\d{1,10}$/;

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { imageBase64?: unknown; mimeType?: unknown };
    const { imageBase64, mimeType } = body;

    if (!imageBase64 || !mimeType) {
      return NextResponse.json({ error: 'Faltan datos requeridos' }, { status: 400 });
    }

    const raw = await leerFolioIA(String(imageBase64), String(mimeType));
    if (!raw || !FOLIO_RE.test(raw)) {
      return NextResponse.json({ folio: null });
    }
    return NextResponse.json({ folio: normalizarFolio(raw) });
  } catch (error: unknown) {
    console.error('POST /api/despachos/leer-folio error:', error);
    return NextResponse.json({ error: 'No se pudo leer el número' }, { status: 502 });
  }
}
