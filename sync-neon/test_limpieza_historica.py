"""
Tests de la limpieza historica D13/D14 (s10f-3, s10h-3).

Ejecutar: python -m unittest discover -s sync-neon -p "test_*.py" -v

No usan dbfread real ni se conectan a ninguna base: inyectan lector, campos y
conexion falsos. Nunca leen DATABASE_URL.
"""
import contextlib
import csv
import importlib.util
import io
import os
import shutil
import sys
import tempfile
import types
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))

import reconciliacion as R  # noqa: E402

RUTA = os.path.join(os.path.dirname(__file__), "..", "scripts",
                    "limpiar_winfac_historico.py")
_spec = importlib.util.spec_from_file_location("limpiar_historico", RUTA)
L = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(L)

COLUMNAS = ("knumfoli", "kdocitem", "docuzofr", "totalrea")
PK_ITEMDCTO = ("knumfoli", "kdocitem", "docuzofr")
PK_MOVIDCTO = ("knumfoli",)

FILAS_DBF = [
    {"knumfoli": "002499", "kdocitem": " 1", "docuzofr": "1", "totalrea": 100},
    {"knumfoli": "002499", "kdocitem": "2", "docuzofr": "1", "totalrea": 50},
]
URL_PRUEBAS = {"TEST_DATABASE_URL": "postgresql://pruebas"}


class FakeCursor:
    def __init__(self, conn):
        self.conn = conn
        self._all = []
        self._una = None

    def execute(self, sql, params=None):
        low = sql.lower()
        self.conn.sql.append(sql)
        if self.conn.readonly and low.lstrip().startswith(
                ("insert", "update", "delete", "create", "drop")):
            raise AssertionError(f"escritura con conexion readonly: {sql}")
        if "table_constraints" in low or "key_column_usage" in low:
            self._all = [(c,) for c in self.conn.pk_real]
        elif "information_schema.columns" in low:
            self._all = [(c,) for c in self.conn.columnas]
        elif "::text" in sql:
            self._all = self.conn.pks
        elif "select *" in low:
            self._all = self.conn.filas
        elif "totalrea" in low:
            self._all = self.conn.lineas_item
        elif "val_rea" in low:
            self._all = self.conn.lineas_mov
        else:
            self._all = []

    def fetchall(self):
        return self._all

    def fetchone(self):
        return self._una

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeConn:
    def __init__(self, pks=(), filas=(), lineas_item=(), lineas_mov=(),
                 columnas=COLUMNAS, pk_real=PK_ITEMDCTO):
        self.pks = list(pks)
        self.filas = list(filas)
        self.lineas_item = list(lineas_item)
        self.lineas_mov = list(lineas_mov)
        self.columnas = list(columnas)
        self.pk_real = tuple(pk_real)
        self.sql = []
        self.readonly = False
        self.cerrada = False

    def set_session(self, readonly=False):
        self.readonly = readonly

    def cursor(self):
        return FakeCursor(self)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        self.cerrada = True


def correr(conn, argv, env=None, leer=lambda path: FILAS_DBF,
           campos=lambda path: [c for c in COLUMNAS]):
    urls = []

    def conectar(url):
        urls.append(url)
        return conn

    salida = io.StringIO()
    with contextlib.redirect_stdout(salida):
        rc = L.main(argv, env=env or {}, conectar=conectar, leer=leer,
                    campos=campos)
    return rc, salida.getvalue(), urls, conn


def backup_temporal(test):
    fd, ruta = tempfile.mkstemp(suffix=".csv")
    os.close(fd)
    test.addCleanup(lambda: os.path.exists(ruta) and os.remove(ruta))
    return ruta


class TestDestino(unittest.TestCase):

    def test_sin_test_database_url_aborta_sin_conectar(self):
        rc, out, urls, conn = correr(
            FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto"],
            env={"DATABASE_URL": "postgresql://produccion"})
        self.assertNotEqual(rc, 0)
        self.assertEqual(urls, [])
        self.assertIn("TEST_DATABASE_URL", out)

    def test_usa_test_database_url_por_defecto(self):
        rc, out, urls, conn = correr(
            FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto"],
            env={"DATABASE_URL": "postgresql://produccion",
                 "TEST_DATABASE_URL": "postgresql://pruebas"})
        self.assertEqual(rc, 0)
        self.assertEqual(urls, ["postgresql://pruebas"])

    def test_database_env_explicito_permite_produccion(self):
        rc, out, urls, conn = correr(
            FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto",
                         "--database-env", "DATABASE_URL"],
            env={"DATABASE_URL": "postgresql://produccion"})
        self.assertEqual(rc, 0)
        self.assertEqual(urls, ["postgresql://produccion"])
        self.assertIn("produccion", out.lower())


class TestDryRun(unittest.TestCase):

    def test_dry_run_solo_lee(self):
        conn = FakeConn(pks=[("002499", "1", "1"), ("002499", "2", "1")])
        rc, out, urls, conn = correr(
            conn, ["--empresa", "vida", "--tabla", "itemdcto"],
            env=URL_PRUEBAS)
        self.assertEqual(rc, 0)
        self.assertTrue(conn.readonly)
        self.assertTrue(conn.cerrada)
        self.assertFalse(any(s.lower().lstrip().startswith(
            ("insert", "update", "delete", "create", "drop"))
            for s in conn.sql))

    def test_dry_run_muestra_conteos(self):
        conn = FakeConn(pks=[("002499", "1", "1"), ("002499", "2", "1"),
                             ("002499", "9", "1")])
        rc, out, urls, conn = correr(
            conn, ["--empresa", "vida", "--tabla", "itemdcto"],
            env=URL_PRUEBAS)
        self.assertEqual(rc, 0)
        self.assertIn("vida.itemdcto", out)
        self.assertIn("ausentes", out.lower())
        self.assertIn("1", out)  # una PK de Neon ausente del DBF

    def test_dry_run_usa_pk_de_tres_columnas(self):
        conn = FakeConn(pks=[("002499", "1", "1"), ("002499", "2", "1")])
        rc, out, urls, conn = correr(
            conn, ["--empresa", "vida", "--tabla", "itemdcto"],
            env=URL_PRUEBAS)
        self.assertEqual(rc, 0)
        sql = " ".join(conn.sql)
        self.assertIn("knumfoli::text, kdocitem::text, docuzofr::text", sql)
        self.assertIn("omitidas=0", out)
        self.assertIn("conflictos=0", out)

    def test_dry_run_distingue_candidatos_d13_y_d14(self):
        conn = FakeConn(pks=[("002499", " 1", "1"), ("002499", "9", "1"),
                             ("002499", "2", "1")])
        rc, out, urls, conn = correr(
            conn, ["--empresa", "vida", "--tabla", "itemdcto"],
            env=URL_PRUEBAS)
        self.assertEqual(rc, 0)
        self.assertIn("candidatos a borrar: 2", out)
        self.assertIn("D14 kdocitem con espacios: 1", out)
        self.assertIn("D13 ausentes del DBF: 1", out)

    def test_dry_run_movidcto_sigue_con_pk_de_una_columna(self):
        conn = FakeConn(pks=[("000812",)], pk_real=PK_MOVIDCTO)
        rc, out, urls, conn = correr(
            conn, ["--empresa", "vida", "--tabla", "movidcto"],
            env=URL_PRUEBAS,
            leer=lambda path: [{"knumfoli": "000812", "tipomovi": "N"}])
        self.assertEqual(rc, 0)
        sql = " ".join(conn.sql)
        self.assertIn("knumfoli::text FROM vida.movidcto", sql)
        self.assertNotIn("kdocitem::text", sql)

    def test_dry_run_pk_vieja_aborta(self):
        conn = FakeConn(pk_real=("knumfoli", "kdocitem"))
        rc, out, urls, conn = correr(
            conn, ["--empresa", "vida", "--tabla", "itemdcto"],
            env=URL_PRUEBAS)
        self.assertNotEqual(rc, 0)
        self.assertIn("PK real", out)
        self.assertNotIn("candidatos a borrar", out)

    def test_dbf_invalido_aborta_sin_escribir(self):
        def leer(path):
            raise RuntimeError("dbf ilegible")
        rc, out, urls, conn = correr(
            FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto"],
            env=URL_PRUEBAS, leer=leer)
        self.assertNotEqual(rc, 0)
        self.assertIn("dbf", out.lower())
        self.assertTrue(conn.cerrada)


class TestMetricas(unittest.TestCase):

    def test_varias_lineas_no_multiplican_cabeceras(self):
        lineas = [("A", "1", "1", 100), ("A", "2", "1", 100),
                  ("A", "3", "1", 100), ("B", "1", "1", 50),
                  ("B", "2", "1", 50)]
        movs = [("A", 250, "2026-01-10"), ("B", 200, "2025-05-05"),
                ("C", 10, "2026-02-01")]
        m = L.calcular_metricas(set(), frozenset(), lineas, movs)
        self.assertEqual(m["notas_sobre_rea"], 1)
        self.assertEqual(m["notas_sobre_rea_2026"], 1)

    def test_espacios_y_duplicados_por_trim(self):
        lineas = [("000812", "  1", "1", 10), ("000812", "1", "1", 10),
                  ("000812", "2", "1", 10)]
        m = L.calcular_metricas(set(), frozenset(), lineas, [])
        self.assertEqual(m["kdocitem_con_espacios"], 1)
        self.assertEqual(m["grupos_duplicados"], 1)
        self.assertEqual(m["filas_excedentes"], 1)

    def test_duplicados_distinguen_docuzofr(self):
        distintos = [("000812", "1", "1", 10), ("000812", "1", "2", 10)]
        m = L.calcular_metricas(set(), frozenset(), distintos, [])
        self.assertEqual(m["grupos_duplicados"], 0)
        iguales = [("000812", "1", "1", 10), ("000812", "1", "1", 20)]
        m = L.calcular_metricas(set(), frozenset(), iguales, [])
        self.assertEqual(m["grupos_duplicados"], 1)
        self.assertEqual(m["filas_excedentes"], 1)

    def test_pks_ausentes_compara_neon_sin_recortar(self):
        neon = {("1", "  1", "1"), ("1", "1", "1"), ("1", "2", "1"),
                ("1", "3", "1")}
        snap = frozenset({("1", "1", "1"), ("1", "2", "1")})
        m = L.calcular_metricas(neon, snap, [], [])
        self.assertEqual(m["pks_ausentes"], 2)


class TestCargarDBF(unittest.TestCase):

    def leer_registro(self, registro, existe=True):
        falso = types.ModuleType("dbfread")
        falso.DBF = lambda *a, **k: [registro]
        with mock.patch.dict(sys.modules, {"dbfread": falso}), \
                mock.patch.object(os.path, "exists", return_value=existe):
            return L.cargar_dbf("X:/fake.dbf")

    def test_normaliza_docuzofr_y_recorta_kdocitem(self):
        filas = self.leer_registro({"KNUMFOLI": "002499",
                                    "KDOCITEM": " 1 ",
                                    "DOCUZOFR": " 2 ",
                                    "TOTALREA": 10})
        self.assertEqual(filas, [{"knumfoli": "002499", "kdocitem": "1",
                                  "docuzofr": "2", "totalrea": 10}])

    def test_docuzofr_vacio_queda_en_none(self):
        filas = self.leer_registro({"KNUMFOLI": "002499",
                                    "KDOCITEM": "1",
                                    "DOCUZOFR": "  "})
        self.assertIsNone(filas[0]["docuzofr"])

    def test_archivo_inexistente_aborta(self):
        with self.assertRaises(RuntimeError):
            self.leer_registro({}, existe=False)


class TestApply(unittest.TestCase):

    def test_apply_exige_limite_explicito(self):
        rc, out, urls, conn = correr(
            FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto",
                         "--apply", "--backup-csv",
                         backup_temporal(self)],
            env=URL_PRUEBAS)
        self.assertNotEqual(rc, 0)
        self.assertEqual(urls, [])
        self.assertIn("max-delete-rows", out)

    def test_apply_exige_backup_csv(self):
        rc, out, urls, conn = correr(
            FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto",
                         "--apply", "--max-delete-rows", "10"],
            env=URL_PRUEBAS)
        self.assertNotEqual(rc, 0)
        self.assertEqual(urls, [])
        self.assertIn("backup-csv", out)

    def test_apply_reutiliza_el_motor_con_el_limite(self):
        conn = FakeConn()
        resultado = R.Resultado("OK", "", upsert=2, candidatos=3, limite=20000,
                                borrados=3)
        with mock.patch.object(L.R, "reconciliar_tabla",
                               return_value=resultado) as motor:
            rc, out, urls, conn = correr(
                conn, ["--empresa", "sanjh", "--tabla", "itemdcto",
                       "--apply", "--max-delete-rows", "20000",
                       "--backup-csv", backup_temporal(self)],
                env=URL_PRUEBAS)
        self.assertEqual(rc, 0)
        self.assertTrue(motor.called)
        args, kwargs = motor.call_args
        self.assertEqual(args[1:3], ("sanjh", "itemdcto"))
        self.assertEqual(args[4], PK_ITEMDCTO)
        self.assertEqual(kwargs["config"], R.ConfigBorrado(True, 20000))
        self.assertIn("borrados=3", out.lower())

    def test_apply_aborta_si_la_pk_no_es_de_tres_columnas(self):
        backup = backup_temporal(self)
        conn = FakeConn(pk_real=("knumfoli", "kdocitem"))
        with mock.patch.object(L.R, "reconciliar_tabla") as motor:
            rc, out, urls, conn = correr(
                conn, ["--empresa", "vida", "--tabla", "itemdcto",
                       "--apply", "--max-delete-rows", "10",
                       "--backup-csv", backup],
                env=URL_PRUEBAS)
        self.assertNotEqual(rc, 0)
        self.assertFalse(motor.called)
        self.assertIn("PK real", out)
        self.assertEqual(os.path.getsize(backup), 0)

    def test_respaldo_csv_escrito_antes_del_delete(self):
        backup = backup_temporal(self)
        conn = FakeConn(filas=[("002499", "9", "1", 5)])
        visto = {}

        def motor(*a, **k):
            with open(backup, newline="", encoding="utf-8") as f:
                visto["filas"] = list(csv.reader(f))
            return R.Resultado("OK", "", upsert=2, candidatos=1, limite=100,
                               borrados=1)

        with mock.patch.object(L.R, "reconciliar_tabla", side_effect=motor):
            rc, out, urls, conn = correr(
                conn, ["--empresa", "vida", "--tabla", "itemdcto",
                       "--apply", "--max-delete-rows", "100",
                       "--backup-csv", backup],
                env=URL_PRUEBAS)
        self.assertEqual(rc, 0)
        self.assertEqual(visto["filas"][0], list(COLUMNAS))
        self.assertEqual(visto["filas"][1],
                         ["002499", "9", "1", "5"])

    def test_respaldo_falla_aborta_sin_motor(self):
        base = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, base, True)
        destino = os.path.join(base, "no-existe", "respaldo.csv")
        with mock.patch.object(L.R, "reconciliar_tabla") as motor:
            rc, out, urls, conn = correr(
                FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto",
                             "--apply", "--max-delete-rows", "100",
                             "--backup-csv", destino],
                env=URL_PRUEBAS)
        self.assertNotEqual(rc, 0)
        self.assertFalse(motor.called)
        self.assertIn("respaldo", out.lower())
        self.assertFalse(os.path.exists(destino))

    def test_conflictos_protegidos_del_respaldo(self):
        backup = backup_temporal(self)
        filas_dbf = [
            {"knumfoli": "000001", "kdocitem": "1", "docuzofr": "1",
             "totalrea": 10},
            {"knumfoli": "000001", "kdocitem": "1", "docuzofr": "1",
             "totalrea": 99},
            {"knumfoli": "000002", "kdocitem": "1", "docuzofr": "1",
             "totalrea": 10},
        ]
        conn = FakeConn(filas=[("000001", "1", "1", 10),
                               ("000002", "1", "1", 10)])
        resultado = R.Resultado("OK", "", upsert=1, candidatos=0, limite=100)
        with mock.patch.object(L.R, "reconciliar_tabla",
                               return_value=resultado):
            rc, out, urls, conn = correr(
                conn, ["--empresa", "vida", "--tabla", "itemdcto",
                       "--apply", "--max-delete-rows", "100",
                       "--backup-csv", backup],
                env=URL_PRUEBAS, leer=lambda path: filas_dbf)
        self.assertEqual(rc, 0)
        with open(backup, newline="", encoding="utf-8") as f:
            data = list(csv.reader(f))
        self.assertEqual(len(data), 1)  # solo cabecera: ambas PK protegidas
        self.assertEqual(data[0], list(COLUMNAS))

    def test_apply_movidcto_usa_pk_de_una_columna(self):
        backup = backup_temporal(self)
        conn = FakeConn(pk_real=PK_MOVIDCTO,
                        columnas=("knumfoli", "tipomovi"),
                        filas=[("000812", "N")])
        resultado = R.Resultado("OK", "", upsert=1, candidatos=0, limite=10)
        with mock.patch.object(L.R, "reconciliar_tabla",
                               return_value=resultado) as motor:
            rc, out, urls, conn = correr(
                conn, ["--empresa", "vida", "--tabla", "movidcto",
                       "--apply", "--max-delete-rows", "10",
                       "--backup-csv", backup],
                env=URL_PRUEBAS,
                leer=lambda path: [{"knumfoli": "000812",
                                    "tipomovi": "N"}],
                campos=lambda path: ["knumfoli", "tipomovi"])
        self.assertEqual(rc, 0)
        args, kwargs = motor.call_args
        self.assertEqual(args[4], PK_MOVIDCTO)

    def test_apply_idempotente_segunda_corrida_sin_borrados(self):
        primera = R.Resultado("OK", "", upsert=2, candidatos=2, limite=100,
                              borrados=2)
        segunda = R.Resultado("OK", "", upsert=2, candidatos=0, limite=100,
                              borrados=0)
        with mock.patch.object(L.R, "reconciliar_tabla",
                               side_effect=[primera, segunda]):
            rc1, out1, _, _ = correr(
                FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto",
                             "--apply", "--max-delete-rows", "100",
                             "--backup-csv", backup_temporal(self)],
                env=URL_PRUEBAS)
            rc2, out2, _, _ = correr(
                FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto",
                             "--apply", "--max-delete-rows", "100",
                             "--backup-csv", backup_temporal(self)],
                env=URL_PRUEBAS)
        self.assertEqual((rc1, rc2), (0, 0))
        self.assertIn("borrados=2", out1.lower())
        self.assertIn("borrados=0", out2.lower())

    def test_apply_limite_excedido_muestra_motivo(self):
        resultado = R.Resultado("BORRADO_OMITIDO", "limite_excedido (5 > 1)",
                                upsert=2, candidatos=5, limite=1)
        with mock.patch.object(L.R, "reconciliar_tabla",
                               return_value=resultado):
            rc, out, urls, conn = correr(
                FakeConn(), ["--empresa", "vida", "--tabla", "itemdcto",
                             "--apply", "--max-delete-rows", "1",
                             "--backup-csv", backup_temporal(self)],
                env=URL_PRUEBAS)
        self.assertEqual(rc, 0)
        self.assertIn("BORRADO_OMITIDO", out)
        self.assertIn("limite_excedido", out)


if __name__ == "__main__":
    unittest.main()
