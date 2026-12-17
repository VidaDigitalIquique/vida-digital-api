import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { sql } from '@/lib/db';
import { NextResponse } from 'next/server';
import { uploadImage } from '@/lib/cloudinary';
import { callGeminiText } from '@/lib/gemini';
import flags from '@/config/feature-flags.json';
import { determinarEmpresaDespacho, normalizarCodigosDespacho } from '@/lib/despacho-empresa';

const NULL_RESPONSES = new Set(['null', '0', '00', '000', '', 'none', 'n/a']);

type LecturaDespacho = { folio: string | null; codigos: string[] };

const SOLO_DIGITOS = /^\d+$/;
const FOLIO_EN_TEXTO = /"folio"\s*:\s*"(\d+)"/i;

function folioValido(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const f = String(raw).trim();
  if (!SOLO_DIGITOS.test(f) || NULL_RESPONSES.has(f.toLowerCase())) return null;
  return f;
}

function parsearLecturaDespacho(raw: string | null | undefined): LecturaDespacho {
  const text = (raw ?? '').trim();
  if (!text) return { folio: null, codigos: [] };

  let body = text;
  if (body.startsWith('```')) {
    const lineas = body.split('\n');
    lineas.shift();
    if (lineas.length && lineas[lineas.length - 1].trim().startsWith('```')) lineas.pop();
    body = lineas.join('\n').trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    if (SOLO_DIGITOS.test(text)) return { folio: folioValido(text), codigos: [] };
    const m = FOLIO_EN_TEXTO.exec(text);
    return { folio: m ? folioValido(m[1]) : null, codigos: [] };
  }

  const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  const folio = folioValido(obj?.folio);
  const codigos = obj && Array.isArray(obj.codigos)
    ? normalizarCodigosDespacho(obj.codigos)
    : [];
  return { folio, codigos };
}

async function callGeminiDespacho(b64Image: string, mime: string): Promise<LecturaDespacho> {
  const sysPrompt =
    'Eres un asistente especializado en leer documentos comerciales chilenos. ' +
    'Devuelve SOLO un objeto JSON estricto con la forma {"folio":"<solo digitos o null>","codigos":["..."]}. ' +
    'folio: numero de folio, nota de venta o guia de despacho (solo digitos; null si no se identifica). ' +
    'codigos: codigos de producto visibles en el documento como strings. ' +
    'Ignora RUTs, telefonos, fechas, totales y numero de documento. ' +
    'Responde SOLO JSON, sin markdown.';

  const text = await callGeminiText(
    'Lee este documento y responde SOLO el JSON {"folio":"...","codigos":["..."]}.',
    {
      temperature: 0,
      maxOutputTokens: 2000,
      systemInstruction: sysPrompt,
      images: [{ base64: b64Image, mimeType: mime }],
    },
  );
  return parsearLecturaDespacho(text);
}

async function callGemini(b64Image: string, mime: string): Promise<string> {
  const sysPrompt =
    'Eres un asistente especializado en leer documentos comerciales chilenos. ' +
    'Tu unica tarea es encontrar el numero de folio, nota de venta o guia de despacho. ' +
    'Este numero suele aparecer en la parte superior, etiquetado como N, Folio, Nota N o Guia N. ' +
    'Ignora RUTs, telefonos, fechas y cualquier otro numero. ' +
    'Responde SOLO con los digitos del numero de folio, sin espacios ni puntos. ' +
    'Si no puedes identificarlo con certeza, responde exactamente: NULL';

  const text = await callGeminiText(
    'Cual es el numero de folio/nota/guia de este documento? Responde SOLO digitos o NULL.',
    {
      temperature: 0,
      maxOutputTokens: 50,
      systemInstruction: sysPrompt,
      images: [{ base64: b64Image, mimeType: mime }],
    },
  );
  if (!text) return 'NULL';
  if (NULL_RESPONSES.has(text.toLowerCase())) return 'NULL';
  return text;
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { imageBase64, mimeType, empresaId } = body;

    if (!imageBase64 || !mimeType || !empresaId) {
      return NextResponse.json({ error: 'Faltan datos requeridos' }, { status: 400 });
    }

    // Mismo control de empresa que /api/despachos/process
    if (!(session.user as any).empresas.includes(Number(empresaId))) {
      return NextResponse.json({ error: 'Acceso denegado a esta empresa' }, { status: 403 });
    }

    const flagAuto = flags.bodega_despachos_empresa_auto === true;

    // 1. Llamar a Gemini para identificar el folio (y codigos con flag encendido)
    let folio: string;
    let codigos: string[] = [];
    if (flagAuto) {
      const lectura = await callGeminiDespacho(imageBase64, mimeType);
      if (!lectura.folio) {
        return NextResponse.json({ error: 'No se pudo identificar el folio', folio: null }, { status: 422 });
      }
      folio = lectura.folio;
      codigos = lectura.codigos;
    } else {
      folio = await callGemini(imageBase64, mimeType);
      if (folio === 'NULL') {
        return NextResponse.json({ error: 'No se pudo identificar el folio', folio: null }, { status: 422 });
      }
    }

    // 2. Subir imagen a Cloudinary en carpeta despachos/
    const fecha = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const publicId = `${fecha}/${folio}_${Date.now()}`;
    const uploadResult = await uploadImage(
      `data:${mimeType};base64,${imageBase64}`,
      'despachos',
      publicId,
    );

    // 3. Guardar en Neon
    const subidoPor = (session.user as any)?.name ?? (session.user as any)?.email ?? 'desconocido';
    if (flagAuto) {
      const det = codigos.length > 0 ? await determinarEmpresaDespacho(folio, codigos) : null;
      const empresasUsuario: number[] = (session.user as { empresas?: number[] })?.empresas ?? [];
      const autorizada = det !== null && empresasUsuario.includes(det.empresaId);
      const empresaFinal = autorizada ? det!.empresaId : Number(empresaId);
      const empresaOrigen = autorizada ? 'auto' : null;
      await sql`
        INSERT INTO public.despachos_bodega (folio, imagen_url, empresa_id, subido_por, empresa_origen)
        VALUES (${folio}, ${uploadResult.secure_url}, ${empresaFinal}, ${subidoPor}, ${empresaOrigen})
      `;
    } else {
      await sql`
        INSERT INTO public.despachos_bodega (folio, imagen_url, empresa_id, subido_por)
        VALUES (${folio}, ${uploadResult.secure_url}, ${empresaId}, ${subidoPor})
      `;
    }

    return NextResponse.json({ ok: true, folio, imagen_url: uploadResult.secure_url });
  } catch (error: any) {
    console.error('POST /api/despachos/procesar error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
