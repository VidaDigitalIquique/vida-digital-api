import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { resumenPrecios } from "@/lib/precios-ventas";
import { lineasDeProducto, type EmpresaVentas } from "@/lib/ventas-producto";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const codigo = searchParams.get("codigo");
  const empresaSlug = searchParams.get("empresaSlug");

  if (!codigo || !empresaSlug) {
    return NextResponse.json({ error: "Faltan parametros (codigo, empresaSlug)" }, { status: 400 });
  }

  // Se conserva el comportamiento historico: todo lo que no sea sanjh usa vida
  // (lo consumen ProductCard y /ventas/kardex con empresaSlug=vida).
  const schema: EmpresaVentas = empresaSlug === "sanjh" ? "sanjh" : "vida";

  try {
    const { lineas, patronesExcluidos } = await lineasDeProducto(schema, codigo);

    if (lineas.length === 0) {
      return NextResponse.json({
        precio_minimo: null,
        precio_maximo: null,
        precio_medio: null,
        precio_medio_status: 'sin_ventas',
        total_ventas: 0,
        clientes_excluidos: patronesExcluidos,
      });
    }

    return NextResponse.json({
      ...resumenPrecios(lineas.map(l => l.precio)),
      clientes_excluidos: patronesExcluidos,
    });
  } catch (error) {
    console.error("GET /api/kardex error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
