"""
Migra la PK de vida.itemdcto y sanjh.itemdcto a (knumfoli, kdocitem,
docuzofr) (s10h, D13/D14). Destino TEST_DATABASE_URL por defecto; sin
--apply solo lee (readonly) y muestra el PLAN; DATABASE_URL se avisa
PRODUCCION. Nunca se imprime el valor de la variable ni la URL. Cada
esquema, en UNA transaccion con advisory lock y LOCK TABLE ACCESS
EXCLUSIVE: idempotente con la PK nueva, aborta con otra PK, rollback ante
cualquier error.

    python scripts/migrar_pk_itemdcto.py --apply [--database-env DATABASE_URL]
"""

import argparse
import os
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(BASE, "sync-neon"))

import reconciliacion as R  # noqa: E402

PK_VIEJA = ("knumfoli", "kdocitem")
PK_NUEVA = ("knumfoli", "kdocitem", "docuzofr")
TABLA = "itemdcto"
SCHEMAS = ("vida", "sanjh")


def _consultar(conn, sql, params=None):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def _contar(conn, tabla, condicion=""):
    sql = f"SELECT count(*) FROM {tabla}"
    if condicion:
        sql += f" WHERE {condicion}"
    return _consultar(conn, sql)[0][0]


def nombre_pk(conn, schema):
    """Nombre real de la constraint PRIMARY KEY, leido de information_schema."""
    filas = _consultar(
        conn,
        "SELECT tc.constraint_name FROM information_schema.table_constraints tc "
        "WHERE tc.constraint_type = 'PRIMARY KEY' "
        "AND tc.table_schema = %s AND tc.table_name = %s",
        (schema, TABLA))
    return filas[0][0] if filas else None


def medir(conn, schema):
    """Diagnostico de solo lectura. Devuelve el dict e imprime la linea."""
    tabla = f"{schema}.{TABLA}"
    m = {
        "pk": R.pk_actual(conn, schema, TABLA),
        "pk_constraint": nombre_pk(conn, schema),
        "nulls_docuzofr": _contar(conn, tabla, "docuzofr IS NULL"),
        "vacios_docuzofr": _contar(conn, tabla, "btrim(docuzofr) = ''"),
        "espacios_docuzofr": _contar(conn, tabla,
                                     "docuzofr <> btrim(docuzofr)"),
        "duplicados_pk_nueva": _consultar(
            conn,
            f"SELECT count(*) FROM (SELECT 1 FROM {tabla} "
            "GROUP BY knumfoli, kdocitem, docuzofr HAVING count(*) > 1) d")[0][0],
    }
    print(f"{tabla}  PK actual: {m['pk']}  constraint: {m['pk_constraint']}")
    print(f"  nulls_docuzofr={m['nulls_docuzofr']} "
          f"vacios_docuzofr={m['vacios_docuzofr']} "
          f"espacios_docuzofr={m['espacios_docuzofr']} "
          f"duplicados_pk_nueva={m['duplicados_pk_nueva']}")
    return m


def migrar(conn, schema, aplicar=False):
    """Migra un esquema. 0 ok/ya migrado, 1 error, 2 precondicion."""
    tabla = f"{schema}.{TABLA}"
    try:
        with conn.cursor() as cur:
            cur.execute(f"SET LOCAL lock_timeout = '{R.LOCK_TIMEOUT}'")
            cur.execute(
                "SELECT pg_advisory_xact_lock(hashtext(%s), hashtext(%s))",
                (schema, TABLA))
            cur.execute(f"LOCK TABLE {tabla} IN ACCESS EXCLUSIVE MODE")

        m = medir(conn, schema)

        if m["pk"] == PK_NUEVA:
            conn.rollback()
            print(f"  ya migrado: PK = {PK_NUEVA}; no se toco nada")
            return 0
        if m["pk"] != PK_VIEJA:
            conn.rollback()
            print(f"  ABORTA: PK inesperada {m['pk']}; se esperaba {PK_VIEJA}")
            return 2
        for campo in ("nulls_docuzofr", "vacios_docuzofr",
                      "duplicados_pk_nueva"):
            if m[campo]:
                conn.rollback()
                print(f"  ABORTA: {campo}={m[campo]}; no se puede migrar")
                return 2
        if not m["pk_constraint"]:
            conn.rollback()
            print("  ABORTA: no se encontro la constraint PRIMARY KEY")
            return 2
        if m["espacios_docuzofr"]:
            print(f"  INFO: {m['espacios_docuzofr']} filas con docuzofr con "
                  "espacios quedaran obsoletas hasta la limpieza")

        columnas = ", ".join(PK_NUEVA)
        if not aplicar:
            conn.rollback()
            print(f"  PLAN: DROP CONSTRAINT {m['pk_constraint']}; "
                  "ALTER COLUMN docuzofr SET NOT NULL; "
                  f"ADD CONSTRAINT {TABLA}_pkey PRIMARY KEY ({columnas})")
            print("  dry-run: no se escribio nada")
            return 0

        with conn.cursor() as cur:
            cur.execute(f"ALTER TABLE {tabla} DROP CONSTRAINT "
                        f"{m['pk_constraint']}")
            cur.execute(f"ALTER TABLE {tabla} ALTER COLUMN docuzofr "
                        "SET NOT NULL")
            cur.execute(f"ALTER TABLE {tabla} ADD CONSTRAINT {TABLA}_pkey "
                        f"PRIMARY KEY ({columnas})")
        conn.commit()
        print(f"  RESULTADO: PK migrada a ({columnas})")
        return 0
    except Exception as e:
        conn.rollback()
        print(f"  ERROR: no se migro {tabla}: {e}")
        return 1


def _cargar_dotenv():
    """Carga .env del directorio del script o del actual, sin imprimirlo."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    for carpeta in (os.path.dirname(os.path.abspath(__file__)), os.getcwd()):
        ruta = os.path.join(carpeta, ".env")
        if os.path.isfile(ruta):
            load_dotenv(ruta)
            return


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        print(f"ERROR: {message}")
        raise SystemExit(3)


def _argumentos(argv):
    p = _Parser(description="Migra la PK de itemdcto a 3 columnas (s10h)")
    p.add_argument("--schema", action="append", choices=SCHEMAS,
                   help="esquema a migrar (repetible; default: ambos)")
    p.add_argument("--database-env", default="TEST_DATABASE_URL",
                   help="variable con la URL (default: TEST_DATABASE_URL)")
    p.add_argument("--apply", action="store_true",
                   help="escribe; sin esto es dry-run de solo lectura")
    return p.parse_args(argv)


def main(argv=None, env=None, conectar=None):
    args = _argumentos(argv)
    if env is None:
        _cargar_dotenv()
        env = os.environ
    url = env.get(args.database_env)
    if not url:
        print(f"ABORTA: {args.database_env} no definida")
        return 2
    destino = "PRODUCCION" if args.database_env == "DATABASE_URL" else args.database_env
    print(f"Destino: {destino} ({'apply' if args.apply else 'dry-run'})")
    if conectar is None:
        import psycopg2
        conectar = psycopg2.connect
    try:
        conn = conectar(url)
    except Exception as e:
        print(f"ABORTA: no se pudo conectar: {e}")
        return 2
    try:
        if not args.apply:
            conn.set_session(readonly=True)
        codigos = [migrar(conn, s, args.apply)
                   for s in (args.schema or SCHEMAS)]
    finally:
        conn.close()
    if 1 in codigos:
        return 1
    return 2 if 2 in codigos else 0


if __name__ == "__main__":
    sys.exit(main())
