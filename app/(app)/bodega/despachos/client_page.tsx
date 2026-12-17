'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Search, Camera, MessageCircle, ImageOff } from 'lucide-react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import Image from 'next/image';
import flags from '@/config/feature-flags.json';

type Despacho = {
  id: number;
  folio: string;
  imagen_url: string;
  empresa_nombre: string;
  created_at: string;
  subido_por: string;
};

type DespachoDoble = { id: number; folio: string; imagen_url: string | null; created_at: string; subido_por: string | null; empresa_id: number; empresa_origen: 'auto' | 'manual' | null };
type VentaDoble = { folio: string; fecha: string; cliente: string };
type EmpresaDoble = { empresa_id: number; empresa_nombre: string; venta: VentaDoble | null; despachos: DespachoDoble[] };
type Doble = { vida: EmpresaDoble; sanjh: EmpresaDoble; por_confirmar: DespachoDoble[] };
type Asignando = { id: number; empresaId: number } | null;
type Handlers = { puedeSubir: boolean; editarFolio: boolean; editId: number | null; editFolio: string; asignando: Asignando; empresasUsuario: number[]; onEditFolio: (v: string) => void; onAbrirEdicion: (d: DespachoDoble) => void; onGuardarFolio: (d: DespachoDoble) => void; onCompartir: (d: DespachoDoble) => void; onAsignar: (d: DespachoDoble, empresaId: number, empresaNombre: string) => void };
const EMPRESAS_ASIGNAR = [{ id: 2, nombre: 'VIDA DIGITAL' }, { id: 1, nombre: 'SANJH' }];
const fechaHora = (iso: string) => format(new Date(iso), 'dd MMM yyyy, HH:mm', { locale: es });
const fechaVenta = (fecha: string) => format(new Date(`${fecha}T12:00:00`), 'dd MMM yyyy', { locale: es });

// Componentes de tarjeta a nivel de modulo: no se remontan en cada tecleo.
function BotonCompartir({ d, h }: { d: DespachoDoble; h: Handlers }) {
  return (
    <Button type="button" aria-label="Compartir por WhatsApp" className="min-h-12 w-full gap-2" onClick={() => h.onCompartir(d)}>
      <MessageCircle className="w-4 h-4" aria-hidden="true" />Compartir imagen
    </Button>
  );
}
function BotonCorregir({ d, h }: { d: DespachoDoble; h: Handlers }) {
  if (!h.puedeSubir || !h.editarFolio) return null;
  if (h.editId !== d.id) return <Button type="button" variant="ghost" className="min-h-12" onClick={() => h.onAbrirEdicion(d)}>Corregir folio</Button>;
  return (
    <div className="flex gap-2">
      <Input value={h.editFolio} onChange={(e) => h.onEditFolio(e.target.value)} placeholder="Folio correcto" aria-label="Folio correcto" className="font-mono" />
      <Button type="button" className="min-h-12" onClick={() => h.onGuardarFolio(d)}>Guardar</Button>
    </div>
  );
}
function FotoDoble({ d }: { d: DespachoDoble }) {
  if (!d.imagen_url) return <div className="aspect-[4/3] bg-muted rounded-md flex items-center justify-center"><ImageOff className="w-6 h-6 text-muted-foreground" aria-hidden="true" /></div>;
  return <div className="relative aspect-[4/3] bg-muted rounded-md overflow-hidden"><Image src={d.imagen_url} alt={`Despacho nota ${d.folio}`} fill className="object-contain" /></div>;
}
function TarjetaEmpresa({ empresa, hayPorConfirmar, h }: { empresa: EmpresaDoble; hayPorConfirmar: boolean; h: Handlers }) {
  const folioNota = empresa.venta?.folio || empresa.despachos[0]?.folio || '';
  return (
    <Card className="rounded-md py-0 gap-0 border border-zinc-200 dark:border-zinc-800">
      <CardHeader className="p-4 border-b border-zinc-200 dark:border-zinc-800">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{empresa.empresa_nombre}</p>
        {folioNota && <p className="font-mono tabular-nums text-lg font-semibold">Nota N° {folioNota}</p>}
      </CardHeader>
      <CardContent className="p-4 flex flex-col gap-3">
        {empresa.venta ? (
          <div className="text-sm">
            <p className="tabular-nums">Fecha de venta: {fechaVenta(empresa.venta.fecha)}</p>
            <p>Cliente: {empresa.venta.cliente || 'Sin cliente registrado'}</p>
          </div>
        ) : <p className="text-sm text-muted-foreground">Sin nota de venta en {empresa.empresa_nombre}</p>}
        {empresa.despachos.length === 0 ? (
          <div className="aspect-[4/3] bg-muted rounded-md flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <ImageOff className="w-6 h-6" aria-hidden="true" /><span>{hayPorConfirmar ? 'Sin foto confirmada' : 'Sin foto de despacho'}</span>
          </div>
        ) : empresa.despachos.map((d) => (
          <div key={d.id} className="flex flex-col gap-2">
            <FotoDoble d={d} /><p className="text-xs text-muted-foreground tabular-nums">Despacho: {fechaHora(d.created_at)}</p>
            <BotonCompartir d={d} h={h} /><BotonCorregir d={d} h={h} />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
function FilaConfirmar({ d, h }: { d: DespachoDoble; h: Handlers }) {
  const empresasBoton = EMPRESAS_ASIGNAR.filter((e) => h.empresasUsuario.includes(e.id));
  return (
    <div className="flex flex-col gap-3 p-4 border border-zinc-200 dark:border-zinc-800 rounded-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono tabular-nums font-semibold">Nota N° {d.folio}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{fechaHora(d.created_at)}</p>
        </div>
        <Badge variant="secondary">Empresa por confirmar</Badge>
      </div>
      {d.imagen_url && <FotoDoble d={d} />}<BotonCompartir d={d} h={h} /><BotonCorregir d={d} h={h} />
      {h.puedeSubir && (empresasBoton.length > 0 ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          {empresasBoton.map((e) => {
            const asignandoEsta = h.asignando?.id === d.id && h.asignando.empresaId === e.id;
            return (
              <Button key={e.id} type="button" variant="outline" className="min-h-12 flex-1" disabled={h.asignando !== null} aria-label={`Asignar despacho ${d.id} a ${e.nombre}`} onClick={() => h.onAsignar(d, e.id, e.nombre)}>
                {asignandoEsta ? 'Asignando...' : `Asignar a ${e.nombre}`}
              </Button>
            );
          })}
        </div>
      ) : <p className="text-sm text-muted-foreground">Pide a bodega o administración que asigne la empresa.</p>)}
    </div>
  );
}

export function DespachosClient({
  session,
  empresaId,
}: {
  session: any;
  empresaId: number;
}) {
  const rol = session?.user?.rol as string;
  const puedeSubir = ['admin', 'bodeguero'].includes(rol);
  const empresasUsuario = (session?.user?.empresas || []) as number[]; const flagDoble = Boolean((flags as Record<string, boolean>)['bodega_despachos_doble']);

  const [folio, setFolio] = useState('');
  const [resultados, setResultados] = useState<Despacho[] | null>(null);
  const [doble, setDoble] = useState<Doble | null>(null); const [errorBusqueda, setErrorBusqueda] = useState(false);
  const [folioBuscado, setFolioBuscado] = useState(''); const [asignando, setAsignando] = useState<Asignando>(null);
  const [buscando, setBuscando] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queueRef = useRef<File[]>([]);
  const processingRef = useRef(false);
  const [queueCount, setQueueCount] = useState(0);
  const [editId, setEditId] = useState<number | null>(null);
  const [editFolio, setEditFolio] = useState('');

  const buscar = useCallback(async (folioStr: string) => {
    setBuscando(true);
    if (flagDoble) { setFolioBuscado(folioStr.trim()); setErrorBusqueda(false); }
    try {
      const res = await fetch(`/api/despachos/buscar?folio=${encodeURIComponent(folioStr.trim())}`);
      if (flagDoble && res.status === 401) { toast.error('Tu sesión expiró. Inicia sesión de nuevo.'); return; }
      if (flagDoble && !res.ok) throw new Error('buscar');
      const body = await res.json();
      setResultados(body?.data || []);
      if (flagDoble) setDoble(body?.doble ?? null);
    } catch {
      if (flagDoble) { setErrorBusqueda(true); setDoble(null); setResultados(null); } else { toast.error('Error al buscar'); }
    } finally { setBuscando(false); }
  }, [flagDoble]);

  const handleBuscar = async (e: React.FormEvent) => {
    e.preventDefault();
    const texto = folio.trim();
    if (flagDoble) {
      if (!/^\d+$/.test(texto) || !texto.replace(/^0+/, '')) {
        toast.error('El número de nota debe tener solo dígitos');
        return;
      }
    } else if (texto.length < 2) {
      return;
    }
    await buscar(texto);
  };

  const handleGuardarFolio = async (despacho: { id: number }) => {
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
      await buscar(flagDoble ? folioBuscado : folio); // refrescar resultados
    } catch {
      toast.error('Error al corregir folio');
    }
  };

  const handleAsignar = async (despacho: DespachoDoble, empresaIdDestino: number, empresaNombre: string) => {
    setAsignando({ id: despacho.id, empresaId: empresaIdDestino });
    try {
      const res = await fetch(`/api/bodega/despachos/${despacho.id}/empresa`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ empresa_id: empresaIdDestino }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) { toast.error(body?.error || 'No se pudo asignar la empresa. Inténtalo de nuevo.'); return; }
      toast.success(`Despacho asignado a ${body?.empresa_nombre || empresaNombre}`);
      setAsignando(null);
      await buscar(folioBuscado);
    } catch { toast.error('No se pudo asignar la empresa. Inténtalo de nuevo.'); }
    finally { setAsignando(null); }
  };

  const processNext = useCallback(async () => {
    if (processingRef.current || queueRef.current.length === 0) return;
    processingRef.current = true;

    const file = queueRef.current[0];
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
        toast.success(`✅ Folio ${body.folio} registrado`);
      } else {
        toast.error(`❌ No se pudo identificar el folio en "${file.name}"`, { duration: Infinity });
      }
    } catch {
      toast.error(`❌ Error procesando "${file.name}"`, { duration: Infinity });
    } finally {
      queueRef.current.shift();
      setQueueCount(queueRef.current.length);
      processingRef.current = false;
      if (queueRef.current.length > 0) {
        processNext();
      }
    }
  }, [empresaId]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    queueRef.current.push(...files);
    setQueueCount(queueRef.current.length);
    if (fileInputRef.current) fileInputRef.current.value = '';
    processNext();
  };

  const handleShareWhatsApp = async (despacho: { folio: string; created_at: string; imagen_url: string | null }) => {
    const texto = `Despacho Nota N° ${despacho.folio}\nFecha: ${format(new Date(despacho.created_at), 'dd MMM yyyy, HH:mm', { locale: es })}`;
    try {
      if (!despacho.imagen_url) {
        await navigator.share({ text: texto });
        return;
      }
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

  const modoDoble = flagDoble && doble !== null;
  const dualVacio = doble !== null && !doble.vida.venta && !doble.sanjh.venta && doble.vida.despachos.length === 0 && doble.sanjh.despachos.length === 0 && doble.por_confirmar.length === 0;
  const h: Handlers = { puedeSubir, editarFolio: Boolean(flags['bodega_despachos_editar_folio']), editId, editFolio, asignando, empresasUsuario,
    onEditFolio: setEditFolio, onAbrirEdicion: (d) => { setEditId(d.id); setEditFolio(d.folio); }, onGuardarFolio: handleGuardarFolio, onCompartir: handleShareWhatsApp, onAsignar: handleAsignar };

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
        <Button
          type="submit"
          disabled={buscando || (flagDoble ? folio.trim().length === 0 : folio.trim().length < 2)}
        >
          {buscando ? 'Buscando...' : 'Buscar'}
        </Button>
      </form>

      {flagDoble && buscando && (
        <p role="status" className="text-sm text-muted-foreground">Buscando en VIDA DIGITAL y SANJH...</p>
      )}

      {flagDoble && errorBusqueda && (
        <div role="alert" className="max-w-lg rounded-md border border-zinc-200 dark:border-zinc-800 p-4 flex flex-col items-start gap-3">
          <p className="text-sm">No se pudo buscar la nota. Revisa la conexión e inténtalo de nuevo.</p>
          <Button type="button" variant="outline" className="min-h-12" onClick={() => buscar(folioBuscado)}>Reintentar</Button>
        </div>
      )}

      {modoDoble && doble && (
        <div className="flex flex-col gap-4">
          {dualVacio ? (
            <div className="py-12 text-center text-muted-foreground">
              <p className="text-lg font-medium">No se encontró la nota N° {folioBuscado} en ninguna empresa</p>
              <p className="text-sm mt-1">Revisa el número de nota e inténtalo de nuevo.</p>
            </div>
          ) : (<>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <TarjetaEmpresa empresa={doble.vida} hayPorConfirmar={doble.por_confirmar.length > 0} h={h} />
              <TarjetaEmpresa empresa={doble.sanjh} hayPorConfirmar={doble.por_confirmar.length > 0} h={h} />
            </div>
            {doble.por_confirmar.length > 0 && (
              <section className="flex flex-col gap-3">
                <h2 className="text-lg font-semibold">Fotos con empresa por confirmar</h2>
                {doble.por_confirmar.map((d) => <FilaConfirmar key={d.id} d={d} h={h} />)}
              </section>
            )}
          </>)}
        </div>
      )}

      {/* Resultado búsqueda */}
      {resultados !== null && !modoDoble && (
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
          {queueCount} en cola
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
            onClick={() => fileInputRef.current?.click()}
            className="fixed bottom-20 right-4 md:bottom-8 md:right-8 z-50 w-16 h-16 bg-blue-600 hover:bg-blue-700 text-white rounded-full shadow-2xl flex items-center justify-center transition-colors"
          >
            <Camera className="w-7 h-7" />
          </button>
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
