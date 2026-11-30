import * as XLSX from 'xlsx';
import type { InformeComisiones } from '@/lib/comisiones-utils';

const ENCABEZADOS = ['Vendedor', 'Notas facturadas', 'Total vendido USD', '% comisión', 'Comisión USD'];
const MONEDA = '"$"#,##0.00';
// Formato literal: el valor de la API es 0.5 (0,5 %), no la fraccion 0.005.
const PORCENTAJE = '0.00"%"';
const MARGEN = '0.0"%"';

/** Hoja del informe ya calculado (mismas filas y totales que la pantalla). */
export function generarComisionesXlsx(informe: InformeComisiones, incluirMargen = false): Buffer {
  const filas: (string | number)[][] = [
    incluirMargen
      ? [ENCABEZADOS[0], '% promedio sobre el costo', ...ENCABEZADOS.slice(1)]
      : ENCABEZADOS,
    ...informe.filas.map((f) => {
      const base = [f.vendedor, f.notas, f.total_usd, f.comision_pct, f.comision_usd];
      return incluirMargen ? [base[0], f.margen_pct ?? '-', ...base.slice(1)] : base;
    }),
    incluirMargen
      ? ['TOTAL', informe.totales.margen_pct ?? '-', informe.totales.notas, informe.totales.total_usd, informe.comision_pct, informe.totales.comision_usd]
      : ['TOTAL', informe.totales.notas, informe.totales.total_usd, informe.comision_pct, informe.totales.comision_usd],
  ];
  const ws = XLSX.utils.aoa_to_sheet(filas);

  // Un solo lugar define el formato por columna: los indices no se desalinean.
  const FORMATOS = incluirMargen
    ? ['', MARGEN, '0', MONEDA, PORCENTAJE, MONEDA]
    : ['', '0', MONEDA, PORCENTAJE, MONEDA];
  const totales = informe.filas.length + 2;
  for (let r = 2; r <= totales; r++) {
    const nombre = ws[`A${r}`];
    if (nombre) {
      // Frontera de confianza: un nombre que empieza con "=" debe quedar como texto.
      delete (nombre as { f?: string }).f;
      nombre.t = 's';
    }
    FORMATOS.forEach((formato, i) => {
      if (!formato) return;
      const celda = ws[`${XLSX.utils.encode_col(i)}${r}`];
      if (celda && !(i === 1 && incluirMargen && celda.t !== 'n')) celda.z = formato;
    });
  }
  ws['!cols'] = (incluirMargen ? [24, 24, 18, 22, 14, 18] : [24, 18, 22, 14, 18]).map((wch) => ({ wch }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, informe.mes_etiqueta);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
