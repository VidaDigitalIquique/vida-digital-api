'use client';

import * as React from 'react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import flags from '@/config/feature-flags.json';
import { signOut, useSession } from 'next-auth/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from './ui/dropdown-menu';
import {
  Box,
  LogOut,
  ChevronDown,
  RefreshCw,
  ImageIcon,
  Users,
  ShoppingCart,
  LayoutList,
  Filter,
  Camera,
  Tag,
  ClipboardList,
  Banknote,
  ShieldCheck,
  Landmark
} from 'lucide-react';
import { useAlertas } from '@/contexts/AlertasContext';
import { saludoPorHora } from '@/lib/saludo';

export function TopNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const { alertasCount, stockBajoCount } = useAlertas();
  const isAdmin = (session?.user as any)?.rol === 'admin';
  const rol = (session?.user as any)?.rol as string;

  const logoHref = rol === 'bodeguero' ? '/bodega' : rol === 'vendedor' ? '/precios' : '/dashboard';
  const searchParams = useSearchParams();
  const modoChina = searchParams.get('modo') === 'china';

  // El saludo depende de la hora del navegador: se fija tras montar para que el
  // primer render (servidor y cliente) sea identico y no rompa la hidratacion.
  const [saludo, setSaludo] = useState<string | null>(null);
  useEffect(() => {
    setSaludo(saludoPorHora(new Date().getHours()));
  }, []);

  const primerNombre = ((session?.user as any)?.nombre as string)?.split(' ')[0] ?? '';

  const [ventasOpen, setVentasOpen] = useState(false);
  const [catalogoOpen, setCatalogoOpen] = useState(false);
  const [bodegaOpen, setBodegaOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  const openOnly = (which: 'ventas' | 'catalogo' | 'bodega' | 'admin') => {
    setVentasOpen(which === 'ventas');
    setCatalogoOpen(which === 'catalogo');
    setBodegaOpen(which === 'bodega');
    setAdminOpen(which === 'admin');
  };

  const navLink = (active: boolean) => cn(
    'flex items-center gap-2 whitespace-nowrap px-2 xl:px-3 py-2 rounded-md text-sm xl:text-base font-medium uppercase transition-all hover:bg-zinc-100 dark:hover:bg-zinc-900',
    active ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' : 'text-zinc-600 dark:text-zinc-400'
  );

  const dropdownTrigger = (active: boolean) => cn(
    'flex items-center gap-2 whitespace-nowrap px-2 xl:px-3 py-2 rounded-md text-sm xl:text-base font-medium uppercase transition-all hover:bg-zinc-100 dark:hover:bg-zinc-900 focus:outline-none',
    active ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' : 'text-zinc-600 dark:text-zinc-400'
  );

  return (
    <header className="hidden md:flex sticky top-0 z-50 w-full h-16 border-b border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-950/70 backdrop-blur-xl transition-all">
      <div className="container flex h-16 max-w-7xl items-center justify-between mx-auto px-4">
        <div className="flex items-center gap-4 xl:gap-8">
          <Link href={logoHref} className="font-bold text-xl tracking-tight text-blue-600 dark:text-blue-400">
            VidaDigital
          </Link>
          <nav className="flex items-center space-x-1">

            {/* 2. Ventas — admin y vendedor */}
            {(isAdmin || rol === 'vendedor') && (
              <DropdownMenu open={ventasOpen} onOpenChange={setVentasOpen}>
                <DropdownMenuTrigger
                  onMouseEnter={() => openOnly('ventas')}
                  className={dropdownTrigger(
                    pathname.startsWith('/precios') ||
                    pathname.startsWith('/ventas')
                  )}
                >
                  Ventas <ChevronDown className="hidden lg:block w-4 h-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48" onMouseLeave={() => setVentasOpen(false)}>
                  <DropdownMenuItem>
                    <Link href="/precios" className="flex items-center gap-2 w-full">
                      <ShoppingCart className="w-4 h-4" /> Sala de Venta
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/ventas/kardex" className="flex items-center gap-2 w-full">
                      <Users className="w-4 h-4" /> Kardex Cliente
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/admin/importar" className="flex items-center gap-2 w-full">
                      <RefreshCw className="w-4 h-4" /> Sincronizar WinFac
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* 3. Catálogo — admin y vendedor */}
            {(isAdmin || rol === 'vendedor') && (
              <DropdownMenu open={catalogoOpen} onOpenChange={setCatalogoOpen}>
                <DropdownMenuTrigger
                  onMouseEnter={() => openOnly('catalogo')}
                  className={dropdownTrigger(
                    pathname.startsWith('/catalogo') ||
                    pathname.startsWith('/admin/categorias') ||
                    (pathname.startsWith('/deseados') && modoChina)
                  )}
                >
                  Catálogo <ChevronDown className="hidden lg:block w-4 h-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48" onMouseLeave={() => setCatalogoOpen(false)}>
                  <DropdownMenuItem>
                    <Link href="/catalogo/admin" className="flex items-center gap-2 w-full">
                      <LayoutList className="w-4 h-4" /> Crear Catálogo
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/catalogo/clientes" className="flex items-center gap-2 w-full">
                      <Users className="w-4 h-4" /> Catálogos por Cliente
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/admin/categorias" className="flex items-center gap-2 w-full">
                      <Tag className="w-4 h-4" /> Categorías
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* 4. Bodega — admin, bodeguero y vendedor */}
            {(isAdmin || rol === 'bodeguero' || rol === 'vendedor') && (
              <DropdownMenu open={bodegaOpen} onOpenChange={setBodegaOpen}>
                <DropdownMenuTrigger
                  onMouseEnter={() => openOnly('bodega')}
                  className={dropdownTrigger(pathname.startsWith('/bodega'))}
                >
                  Bodega <ChevronDown className="hidden lg:block w-4 h-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52" onMouseLeave={() => setBodegaOpen(false)}>
                  <DropdownMenuItem>
                    <Link href="/bodega" className="flex items-center gap-2 w-full">
                      <Box className="w-4 h-4" /> Ubicaciones en Bodega
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/bodega/despachos" className="flex items-center gap-2 w-full">
                      <Camera className="w-4 h-4" /> Despachos
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/bodega/registro-notas" className="flex items-center gap-2 w-full">
                      <ClipboardList className="w-4 h-4" /> Registro de Notas
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* Deudas — vendedor y bodeguero */}
            {(!isAdmin && (rol === 'vendedor' || rol === 'bodeguero')) && (
              <Link href="/deudas" className={navLink(pathname.startsWith('/deudas'))}>
                <Banknote className="w-4 h-4" />
                Deudas
              </Link>
            )}

            {/* 6. Administración — solo admin */}
            {isAdmin && (
              <DropdownMenu open={adminOpen} onOpenChange={setAdminOpen}>
                <DropdownMenuTrigger
                  onMouseEnter={() => openOnly('admin')}
                  className={dropdownTrigger(
                    pathname.startsWith('/admin') && !pathname.startsWith('/admin/categorias')
                  )}
                >
                  Administración <ChevronDown className="hidden lg:block w-4 h-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48" onMouseLeave={() => setAdminOpen(false)}>
                  <DropdownMenuItem>
                    <Link href="/admin/importar" className="flex items-center gap-2 w-full">
                      <RefreshCw className="w-4 h-4" /> Sincronizar WinFac
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/admin/subir-imagenes" className="flex items-center gap-2 w-full">
                      <ImageIcon className="w-4 h-4" /> Subir Imágenes
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/admin/usuarios" className="flex items-center gap-2 w-full">
                      <Users className="w-4 h-4" /> Usuarios
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/admin/kardex-exclusiones" className="flex items-center gap-2 w-full">
                      <Filter className="w-4 h-4" /> Exclusiones Kardex
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Link href="/admin/caja-config" className="flex items-center gap-2 w-full">
                      <Landmark className="w-4 h-4" /> Caja Mayor Config
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* VENDEDORES — admin y vendedor, con el flag encendido */}
            {(isAdmin || rol === 'vendedor') && flags['vendedores-modulo'] && (
              <Link href="/vendedores" className={navLink(pathname.startsWith('/vendedores'))}>
                <Users className="hidden lg:block w-4 h-4" />
                VENDEDORES
              </Link>
            )}

          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          {primerNombre && (
            <span className="text-sm text-blue-400 dark:text-blue-400 hidden xl:block whitespace-nowrap">
              {saludo ? `${saludo}, ` : ''}<span className="font-semibold text-zinc-700 dark:text-zinc-300">{primerNombre}</span>
            </span>
          )}
          <button onClick={() => signOut()} className="p-2 text-zinc-500 hover:text-red-500 transition-colors" title="Cerrar sesión">
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </div>
    </header>
  );
}
