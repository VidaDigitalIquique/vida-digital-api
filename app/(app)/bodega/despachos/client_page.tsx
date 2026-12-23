'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { Search, Camera, MessageCircle } from 'lucide-react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import Image from 'next/image';
import flags from '@/config/feature-flags.json';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Despacho = {
  id: number;
  folio: string;
  imagen_url: string;
  empresa_nombre: string;
  created_at: string;
  subido_por: string;
};

type ColaItem = { file: File; empresaId: number };

const NOMBRE_EMPRESA: Record<number, string> = {
  1: 'Sanjh',
  2: 'Vida Digital',
};

export function DespachosClient({ session }: { session: any }) {
  const rol = session?.user?.rol as string;
  const puedeSubir = ['admin', 'bodeguero'].includes(rol);
  const empresasUsuario = ((session?.user?.empresas ?? []) as unknown[])
    .map(Number)
    .filter((id) => id === 1 || id === 2);

  const [folio, setFolio] = useState('');
  const [resultados, setResultados] = useState<Despacho[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queueRef = useRef<ColaItem[]>([]);
  const processingRef = useRef(false);
  const pendingEmpresaRef = useRef<number | null>(null);
  const eligiendoRef = useRef(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [queueCount, setQueueCount] = useState(0);
  const [queueEmpresaId, setQueueEmpresaId] = useState<number | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [editFolio, setEditFolio] = useState('');

  const buscar = useCallback(async (folioStr: string) => {
    setBuscando(true);
    try {
      const res = await fetch(`/api/despachos/buscar?folio=${encodeURIComponent(folioStr.trim())}`);
      const { data } = await res.json();
      setResultados(data || []);
    } catch {
      toast.error('Error al buscar');
    } finally {
      setBuscando(false);
    }
  }, []);

  const handleBuscar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (folio.trim().length < 2) return;
    await buscar(folio);
  };

  const handleGuardarFolio = async (despacho: Despacho) => {
    const folioNuevo = editFolio.trim();
    if (!/^\d+$/.test(folioNuevo)) {
      toast.error('Folio inválido: solo dígitos');
      return;
    }
    try {
      const res = await fetch(`/api/bodega/despachos/${despacho.id}/folio`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folio_nuevo: folioNuevo }),
      });
      const body = await res.json();
      if (!res.ok) {
        toast.error(body?.error || 'Error al corregir folio');
        return;
      }
      toast.success(`✅ Folio corregido a ${body.folio_nuevo}`);
      setEditId(null);
      await buscar(folio); // refrescar resultados
    } catch {
      toast.error('Error al corregir folio');
    }
  };

  const processNext = useCallback(async () => {
    if (processingRef.current || queueRef.current.length === 0) return;
    processingRef.current = true;

    const { file, empresaId } = queueRef.current[0];
    setQueueEmpresaId(empresaId);
    try {
      const compressed = await compressImage(file, 1200, 0.75);
      const base64 = compressed.split(',')[1];
      const res = await fetch('/api/despachos/procesar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: 'image/jpeg',
          empresaId,
        }),
      });
      const body = await res.json();
      if (res.ok) {
        toast.success(`✅ Nota ${body.folio} registrada en ${NOMBRE_EMPRESA[empresaId]}`);
      } else if (res.status === 422) {
        toast.error(`❌ No se pudo identificar el folio en "${file.name}"`, { duration: Infinity });
      } else {
        toast.error(
          body?.error
            ? `❌ No se pudo subir "${file.name}": ${body.error}`
            : `❌ No se pudo subir "${file.name}"`,
          { duration: Infinity },
        );
      }
    } catch {
      toast.error(`❌ Error procesando "${file.name}"`, { duration: Infinity });
    } finally {
      queueRef.current.shift();
      setQueueCount(queueRef.current.length);
      setQueueEmpresaId(queueRef.current[0]?.empresaId ?? null);
      processingRef.current = false;
      if (queueRef.current.length > 0) {
        processNext();
      }
    }
  }, []);

  const handleCamaraClick = () => {
    if (empresasUsuario.length === 0) {
      toast.error('❌ Tu usuario no tiene una empresa habilitada para despachos');
      return;
    }
    if (empresasUsuario.length === 1) {
      pendingEmpresaRef.current = empresasUsuario[0];
      fileInputRef.current?.click();
      return;
    }
    pendingEmpresaRef.current = null;
    eligiendoRef.current = false;
    setDialogOpen(true);
  };

  const elegirEmpresa = (id: number) => {
    if (eligiendoRef.current) return;
    eligiendoRef.current = true;
    pendingEmpresaRef.current = id;
    setDialogOpen(false);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const empresaId = pendingEmpresaRef.current;
    if (empresaId == null) return;
    queueRef.current.push(...files.map((file) => ({ file, empresaId })));
    pendingEmpresaRef.current = null;
    setQueueCount(queueRef.current.length);
    if (fileInputRef.current) fileInputRef.current.value = '';
    processNext();
  };

  const handleShareWhatsApp = async (despacho: Despacho) => {
    const texto = `Despacho Nota N° ${despacho.folio}\nFecha: ${format(new Date(despacho.created_at), 'dd MMM yyyy, HH:mm', { locale: es })}`;
    try {
      const response = await fetch(despacho.imagen_url);
      const blob = await response.blob();
      const file = new File([blob], `despacho_${despacho.folio}.jpg`, { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: texto });
      } else {
        // Fallback: compartir solo texto con link
        await navigator.share({ text: `${texto}\n${despacho.imagen_url}` });
      }
    } catch (error: any) {
      if (error?.name !== 'AbortError') {
        toast.error('No se pudo compartir la imagen');
      }
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full fade-in zoom-in-95 duration-200">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Despachos de Bodega</h1>
        <p className="text-zinc-500 mt-1">Verifica si una nota de venta fue despachada</p>
      </div>

      {/* Buscador */}
      <form role="form" onSubmit={handleBuscar} className="flex gap-2 max-w-lg">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
          <Input
            type="text"
            placeholder="Número de nota de venta..."
            className="pl-9"
            value={folio}
            onChange={e => setFolio(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={buscando || folio.trim().length < 2}>
          {buscando ? 'Buscando...' : 'Buscar'}
        </Button>
      </form>

      {/* Resultado búsqueda */}
      {resultados !== null && (
        <div>
          {resultados.length === 0 ? (
            <div className="py-12 text-center text-zinc-500">
              <p className="text-lg font-medium">No se encontró despacho para este folio</p>
              <p className="text-sm mt-1">La nota N° {folio} aún no ha sido registrada como despachada</p>
            </div>
          ) : (
            <div className="flex flex-col gap-4 max-w-lg">
              {resultados.map(d => (
                <div key={d.id} className="border rounded-xl overflow-hidden bg-white dark:bg-zinc-900 shadow-sm">
                  <div className="p-4 border-b">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs text-zinc-400 uppercase tracking-wide">Nota de Venta</p>
                        <p className="text-2xl font-black text-emerald-600">{d.folio}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-zinc-400">{d.empresa_nombre}</p>
                        <p className="text-sm font-medium">
                          {format(new Date(d.created_at), 'dd MMM yyyy, HH:mm', { locale: es })}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="relative aspect-[4/3] bg-zinc-100 dark:bg-zinc-800">
                    <Image
                      src={d.imagen_url}
                      alt={`Despacho nota ${d.folio}`}
                      fill
                      className="object-contain"
                    />
                  </div>
                  <div className="p-3">
                    <button
                      type="button"
                      onClick={() => handleShareWhatsApp(d)}
                      aria-label="Compartir por WhatsApp"
                      className="flex items-center justify-center gap-2 w-full bg-emerald-500 hover:bg-emerald-600 text-white font-semibold py-2 px-4 rounded-lg transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Compartir imagen
                    </button>

                    {puedeSubir && flags['bodega_despachos_editar_folio'] && (
                      editId === d.id ? (
                        <div className="flex gap-2 mt-2">
                          <Input
                            value={editFolio}
                            onChange={e => setEditFolio(e.target.value)}
                            placeholder="Folio correcto"
                            className="font-mono"
                          />
                          <Button onClick={() => handleGuardarFolio(d)}>Guardar</Button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setEditId(d.id); setEditFolio(d.folio); }}
                          className="mt-2 w-full text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 py-1 transition-colors"
                        >
                          Corregir folio
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {queueCount > 0 && (
        <div className="fixed bottom-40 right-4 md:bottom-28 md:right-8 z-50 bg-blue-600 text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-lg flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-white animate-pulse" />
          {queueCount} en cola{queueEmpresaId != null ? ` · ${NOMBRE_EMPRESA[queueEmpresaId]}` : ''}
        </div>
      )}

      {/* Botón flotante cámara — solo bodeguero y admin */}
      {puedeSubir && (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            aria-label="Registrar nuevo despacho con foto"
            onClick={handleCamaraClick}
            className="fixed bottom-20 right-4 md:bottom-8 md:right-8 z-50 w-16 h-16 bg-blue-600 hover:bg-blue-700 text-white rounded-full shadow-2xl flex items-center justify-center transition-colors"
          >
            <Camera className="w-7 h-7" />
          </button>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>¿De qué empresa son estas notas?</DialogTitle>
              </DialogHeader>
              <div className="flex flex-col gap-3">
                {empresasUsuario.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => elegirEmpresa(id)}
                    className="w-full min-h-12 py-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {NOMBRE_EMPRESA[id]}
                  </button>
                ))}
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}

// Comprime imagen a maxWidth px y calidad dada (0-1)
async function compressImage(file: File, maxWidth: number, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas error'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = url;
  });
}
