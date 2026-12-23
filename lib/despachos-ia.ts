import { callGeminiText } from '@/lib/gemini';

const NULL_RESPONSES = new Set(['null', '0', '00', '000', '', 'none', 'n/a']);

export function normalizarFolio(digitos: string): string {
  return digitos.length < 6 ? digitos.padStart(6, '0') : digitos;
}

// Devuelve los digitos crudos que propone la IA, o null si no hay folio.
// Lanza si Gemini no respondio (sin claves o todos los modelos fallaron).
export async function leerFolioIA(b64Image: string, mime: string): Promise<string | null> {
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
  if (text === null) throw new Error('Gemini no respondió');
  const limpio = text.trim();
  if (NULL_RESPONSES.has(limpio.toLowerCase())) return null;
  return limpio;
}
