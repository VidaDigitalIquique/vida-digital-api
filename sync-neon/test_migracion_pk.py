"""
Tests de la migracion de la PK de itemdcto (s10h-2).

Ejecutar: python -m unittest discover -s sync-neon -p "test_*.py" -v

No se conectan a ninguna base: FakeConn/FakeCursor en memoria. Nunca leen
DATABASE_URL ni TEST_DATABASE_URL reales.
"""
import contextlib
import importlib.util
import io
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))

RUTA = os.path.join(os.path.dirname(__file__), "..", "scripts",
                    "migrar_pk_itemdcto.py")
_spec = importlib.util.spec_from_file_location("migrar_pk", RUTA)
M = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(M)

ENTORNO = {"TEST_DATABASE_URL": "postgresql://pruebas"}
ARGS = ["--schema", "vida"]
ESCRITURAS = ("insert", "update", "delete", "create", "drop", "alter")


class FakeCursor:
    def __init__(self, conn):
        self.conn = conn
        self._all = []

    def execute(self, sql, params=None):
        low = sql.lower()
        self.conn.sql.append(sql)
        self.conn.params.append(params)
        if self.conn.readonly and low.lstrip().startswith(ESCRITURAS):
            raise AssertionError(f"escritura con conexion readonly: {sql}")
        if self.conn.falla and "alter table" in low:
            raise RuntimeError("fallo simulado en ALTER")
        if "key_column_usage" in low:
            self._all = [(c,) for c in self.conn.pk]
        elif "constraint_name" in low:
            self._all = [(self.conn.nombre_pk,)]
        elif "docuzofr is null" in low:
            self._all = [(self.conn.nulls,)]
        elif "btrim(docuzofr) = ''" in low:
            self._all = [(self.conn.vacios,)]
        elif "docuzofr <> btrim(docuzofr)" in low:
            self._all = [(self.conn.espacios,)]
        elif "group by" in low:
            self._all = [(self.conn.duplicados,)]
        else:
            self._all = []

    def fetchall(self):
        return self._all

    def fetchone(self):
        return self._all[0] if self._all else None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeConn:
    def __init__(self, pk=None, nombre_pk="itemdcto_pkey", nulls=0, vacios=0,
                 espacios=0, duplicados=0, falla=None):
        self.pk = list(M.PK_VIEJA if pk is None else pk)
        self.nombre_pk = nombre_pk
        self.nulls = nulls
        self.vacios = vacios
        self.espacios = espacios
        self.duplicados = duplicados
        self.falla = falla
        self.sql = []
        self.params = []
        self.readonly = False
        self.commits = 0
        self.rollbacks = 0
        self.cerrada = False

    def set_session(self, readonly=False):
        self.readonly = readonly

    def cursor(self):
        return FakeCursor(self)

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1

    def close(self):
        self.cerrada = True


def correr(conn, argv, env=None):
    urls = []

    def conectar(url):
        urls.append(url)
        return conn

    salida = io.StringIO()
    with contextlib.redirect_stdout(salida):
        rc = M.main(argv, env=env if env is not None else {}, conectar=conectar)
    return rc, salida.getvalue(), urls, conn


def sentencias(conn):
    return [s for s in conn.sql]


class TestDestino(unittest.TestCase):
    """Modelo de seguridad del destino (nunca produce escrituras)."""

    def test_apply_sin_test_database_url_aborta_sin_conectar(self):
        rc, out, urls, conn = correr(
            FakeConn(), ["--apply"], env={"DATABASE_URL": "postgresql://prod"})
        self.assertEqual(rc, 2)
        self.assertEqual(urls, [])
        self.assertIn("TEST_DATABASE_URL", out)

    def test_variable_elegida_inexistente_aborta_sin_conectar(self):
        rc, out, urls, _ = correr(
            FakeConn(), ["--database-env", "OTRA"], env=ENTORNO)
        self.assertEqual(rc, 2)
        self.assertEqual(urls, [])
        self.assertIn("OTRA", out)

    def test_por_defecto_usa_test_database_url(self):
        rc, out, urls, _ = correr(FakeConn(pk=M.PK_NUEVA), ARGS, env=ENTORNO)
        self.assertEqual(rc, 0)
        self.assertEqual(urls, ["postgresql://pruebas"])

    def test_database_url_se_avisa_como_produccion(self):
        rc, out, urls, _ = correr(
            FakeConn(pk=M.PK_NUEVA), ARGS + ["--database-env", "DATABASE_URL"],
            env={"DATABASE_URL": "postgresql://produccion"})
        self.assertEqual(rc, 0)
        self.assertEqual(urls, ["postgresql://produccion"])
        self.assertIn("PRODUCCION", out)

    def test_argumento_invalido_sale_con_codigo_3(self):
        with contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(SystemExit) as ctx:
                M.main(["--schema", "otra"], env=ENTORNO,
                       conectar=lambda url: FakeConn())
        self.assertEqual(ctx.exception.code, 3)


class TestDryRun(unittest.TestCase):
    """Migracion destructiva: el dry-run (default) no escribe nada."""

    def test_dry_run_solo_lee_y_cierra(self):
        conn = FakeConn()
        rc, out, urls, conn = correr(conn, ARGS, env=ENTORNO)
        self.assertEqual(rc, 0)
        self.assertTrue(conn.readonly)
        self.assertTrue(conn.cerrada)
        self.assertEqual(conn.commits, 0)
        self.assertFalse(any(s.lower().lstrip().startswith(ESCRITURAS)
                             for s in sentencias(conn)))

    def test_dry_run_muestra_conteos_y_plan(self):
        rc, out, _, _ = correr(FakeConn(), ARGS, env=ENTORNO)
        self.assertEqual(rc, 0)
        self.assertIn("vida.itemdcto", out)
        self.assertIn("nulls_docuzofr=0", out)
        self.assertIn("vacios_docuzofr=0", out)
        self.assertIn("espacios_docuzofr=0", out)
        self.assertIn("duplicados_pk_nueva=0", out)
        self.assertIn("PLAN", out)
        self.assertIn("dry-run", out)


class TestGuardas(unittest.TestCase):
    """Estado compartido: nunca se toca una tabla que no este como se espera."""

    def test_ya_migrado_es_idempotente(self):
        conn = FakeConn(pk=M.PK_NUEVA)
        rc, out, _, conn = correr(conn, ARGS, env=ENTORNO)
        self.assertEqual(rc, 0)
        self.assertIn("ya migrado", out.lower())
        self.assertEqual(conn.commits, 0)
        self.assertFalse(any(s.lower().lstrip().startswith(ESCRITURAS)
                             for s in sentencias(conn)))

    def test_pk_inesperada_aborta_sin_alter(self):
        conn = FakeConn(pk=("knumfoli",))
        rc, out, _, conn = correr(conn, ARGS, env=ENTORNO)
        self.assertEqual(rc, 2)
        self.assertIn("PK inesperada", out)
        self.assertEqual(conn.commits, 0)
        self.assertFalse(any("alter" in s.lower() for s in sentencias(conn)))

    def test_nulls_abortan_sin_alter(self):
        conn = FakeConn(nulls=2)
        rc, out, _, conn = correr(conn, ARGS, env=ENTORNO)
        self.assertEqual(rc, 2)
        self.assertIn("nulls_docuzofr=2", out)
        self.assertEqual(conn.commits, 0)
        self.assertFalse(any("alter" in s.lower() for s in sentencias(conn)))

    def test_vacios_abortan_sin_alter(self):
        conn = FakeConn(vacios=1)
        rc, out, _, conn = correr(conn, ARGS, env=ENTORNO)
        self.assertEqual(rc, 2)
        self.assertIn("vacios_docuzofr=1", out)
        self.assertEqual(conn.commits, 0)
        self.assertFalse(any("alter" in s.lower() for s in sentencias(conn)))

    def test_duplicados_abortan_sin_alter(self):
        conn = FakeConn(duplicados=3)
        rc, out, _, conn = correr(conn, ARGS, env=ENTORNO)
        self.assertEqual(rc, 2)
        self.assertIn("duplicados_pk_nueva=3", out)
        self.assertEqual(conn.commits, 0)
        self.assertFalse(any("alter" in s.lower() for s in sentencias(conn)))

    def test_espacios_solo_avisan(self):
        conn = FakeConn(espacios=4)
        rc, out, _, _ = correr(conn, ARGS, env=ENTORNO)
        self.assertEqual(rc, 0)
        self.assertIn("espacios_docuzofr=4", out)
        self.assertIn("obsoletas", out.lower())


class TestApply(unittest.TestCase):
    """Migracion destructiva y concurrencia/lock."""

    def test_apply_usa_el_nombre_real_y_migra(self):
        conn = FakeConn(nombre_pk="pk_itemdcto_vieja")
        rc, out, _, conn = correr(conn, ARGS + ["--apply"], env=ENTORNO)
        self.assertEqual(rc, 0)
        self.assertEqual(conn.commits, 1)
        sql = " ".join(sentencias(conn))
        self.assertIn("DROP CONSTRAINT pk_itemdcto_vieja", sql)
        self.assertIn("ALTER COLUMN docuzofr SET NOT NULL", sql)
        self.assertIn("ADD CONSTRAINT itemdcto_pkey PRIMARY KEY "
                      "(knumfoli, kdocitem, docuzofr)", sql)

    def test_orden_advisory_lock_antes_de_cada_alter(self):
        conn = FakeConn()
        correr(conn, ARGS + ["--apply"], env=ENTORNO)
        sql = sentencias(conn)
        i_set = next(i for i, s in enumerate(sql) if "SET LOCAL" in s)
        i_adv = next(i for i, s in enumerate(sql)
                     if "pg_advisory_xact_lock" in s)
        i_lock = next(i for i, s in enumerate(sql)
                      if "ACCESS EXCLUSIVE" in s)
        i_alter = next(i for i, s in enumerate(sql)
                       if s.lower().lstrip().startswith("alter"))
        self.assertLess(i_set, i_adv)
        self.assertLess(i_adv, i_lock)
        self.assertLess(i_lock, i_alter)
        self.assertEqual(conn.params[i_adv], ("vida", "itemdcto"))

    def test_error_en_alter_revierte(self):
        conn = FakeConn(falla="ALTER")
        rc, out, _, conn = correr(conn, ARGS + ["--apply"], env=ENTORNO)
        self.assertEqual(rc, 1)
        self.assertEqual(conn.commits, 0)
        self.assertGreaterEqual(conn.rollbacks, 1)
        self.assertIn("ERROR", out)

    def test_por_defecto_migra_los_dos_esquemas(self):
        conn = FakeConn(pk=M.PK_NUEVA)
        rc, out, urls, _ = correr(conn, [], env=ENTORNO)
        self.assertEqual(rc, 0)
        self.assertIn("vida.itemdcto", out)
        self.assertIn("sanjh.itemdcto", out)
        self.assertEqual(len(urls), 1)


if __name__ == "__main__":
    unittest.main()
