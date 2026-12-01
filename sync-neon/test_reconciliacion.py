"""
Tests del motor de reconciliacion (s10f-1, PK de 3 columnas en s10h-1).
Ejecutar: python -m unittest discover -s sync-neon -p "test_*.py" -v

No tocan DATABASE_URL. El test de integracion es opcional y solo corre si
TEST_DATABASE_URL esta exportada en el entorno.
"""
import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(__file__))

import reconciliacion as R  # noqa: E402

COLUMNAS = ["knumfoli", "kdocitem", "docuzofr", "totalrea"]
PK = ("knumfoli", "kdocitem", "docuzofr")


class FakeCursor:
    def __init__(self, conn):
        self.conn = conn
        self._una = None
        self._all = []
        self.rowcount = -1

    def execute(self, sql, params=None):
        self.conn.sentencias.append(sql)
        low = sql.lower()
        if self.conn.fail == "count" and "count(*)" in sql:
            raise RuntimeError("count boom")
        if self.conn.fail == "delete" and sql.lstrip().startswith("DELETE"):
            raise RuntimeError("delete boom")
        if "information_schema" in low:
            self._all = list(self.conn.pk_real)
        elif "count(*)" in sql:
            self._una = (self.conn.candidatos,)
        if sql.lstrip().startswith("DELETE"):
            self.rowcount = self.conn.candidatos

    def fetchall(self):
        return self._all

    def fetchone(self):
        return self._una

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeConn:
    def __init__(self, candidatos=0, fail=None, pk_real=None):
        self.sentencias = []
        self.candidatos = candidatos
        self.fail = fail
        self.pk_real = list(PK if pk_real is None else pk_real)
        self.commits = 0
        self.rollbacks = 0
        self.valores = []

    def cursor(self):
        return FakeCursor(self)

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1


def instalar_execute_values(conn):
    """Reemplaza psycopg2.extras.execute_values y registra sus llamadas."""
    def fake(cur, sql, values, page_size=500):
        conn.valores.append((sql, values))
        if conn.fail == "upsert" and "ON CONFLICT" in sql:
            raise RuntimeError("upsert boom")
    return patch.object(R, "execute_values", fake)


def filas(*cuartetos):
    return [
        {"knumfoli": f, "kdocitem": d, "docuzofr": z, "totalrea": t}
        for f, d, z, t in cuartetos
    ]


def correr(conn, rows, config=None, firma=None, pk=None):
    with instalar_execute_values(conn):
        return R.reconciliar_tabla(
            conn, "vida", "itemdcto", COLUMNAS, PK,
            lambda: rows, firma_fn=firma,
            pk_fn=pk if pk is not None else (lambda: PK),
            config=config or R.ConfigBorrado(False, R.LIMITE_DEFAULT),
        )


def con_conflictos(claves, validas=1):
    """validas filas buenas + `claves` claves repetidas con datos distintos."""
    rows = filas(*[("1", str(i), "1", i) for i in range(validas)])
    for i in range(claves):
        rows += filas(("2", str(i), "1", 1), ("2", str(i), "1", 2))
    return rows


class TestConfig(unittest.TestCase):

    def test_default_apagado_y_limite_100(self):
        cfg = R.config_borrado({})
        self.assertFalse(cfg.habilitado)
        self.assertEqual(cfg.limite, 100)

    def test_activado(self):
        for valor in ("true", "1", "TRUE", "yes"):
            self.assertTrue(R.config_borrado(
                {"SYNC_DELETE_ENABLED": valor}).habilitado)

    def test_limite_invalido_bloquea(self):
        for valor in ("abc", "-1", "10.5", ""):
            cfg = R.config_borrado({"SYNC_DELETE_ENABLED": "true",
                                    "SYNC_DELETE_MAX_ROWS": valor})
            self.assertFalse(cfg.habilitado)
            self.assertTrue(cfg.advertencia)

    def test_cero_es_valido(self):
        cfg = R.config_borrado({"SYNC_DELETE_ENABLED": "true",
                                "SYNC_DELETE_MAX_ROWS": "0"})
        self.assertTrue(cfg.habilitado)
        self.assertEqual(cfg.limite, 0)


class TestConfigSnapshot(unittest.TestCase):

    def test_defaults(self):
        cfg = R.config_snapshot({})
        self.assertEqual(cfg.max_omitidas_pct, 5.0)
        self.assertEqual(cfg.max_conflictos, 25)
        self.assertIsNone(cfg.advertencia)

    def test_valores_validos(self):
        cfg = R.config_snapshot({"SYNC_MAX_OMITTED_PCT": "2.5",
                                 "SYNC_MAX_CONFLICTS": "10"})
        self.assertEqual(cfg.max_omitidas_pct, 2.5)
        self.assertEqual(cfg.max_conflictos, 10)
        self.assertIsNone(cfg.advertencia)

    def test_pct_invalido_usa_default_y_advierte(self):
        for valor in ("abc", "-1", "150", ""):
            cfg = R.config_snapshot({"SYNC_MAX_OMITTED_PCT": valor})
            self.assertEqual(cfg.max_omitidas_pct, 5.0)
            self.assertTrue(cfg.advertencia)

    def test_conflictos_invalidos_usan_default_y_advierten(self):
        for valor in ("abc", "-3", "2.5", ""):
            cfg = R.config_snapshot({"SYNC_MAX_CONFLICTS": valor})
            self.assertEqual(cfg.max_conflictos, 25)
            self.assertTrue(cfg.advertencia)


class TestDestinos(unittest.TestCase):

    def test_lista_cerrada(self):
        self.assertEqual(R.destino_pk("vida", "itemdcto"), PK)
        self.assertEqual(R.destino_pk("sanjh", "itemdcto"), PK)
        self.assertEqual(R.destino_pk("vida", "movidcto"), ("knumfoli",))
        self.assertEqual(R.destino_pk("sanjh", "movidcto"), ("knumfoli",))
        self.assertIsNone(R.destino_pk("vida", "inb"))

    def test_reconciliar_destino_rechaza_fuera_de_lista(self):
        conn = FakeConn()
        with instalar_execute_values(conn):
            res = R.reconciliar_destino(
                conn, "vida", "inb", COLUMNAS,
                lambda: filas(("1", "1", "1", 1)))
        self.assertEqual(res.estado, "DESTINO_NO_PERMITIDO")
        self.assertEqual(conn.sentencias, [])
        self.assertEqual(conn.commits, 0)


class TestSnapshot(unittest.TestCase):

    def test_espacios_convergen_a_la_misma_pk(self):
        snap = R.validar_snapshot(filas((" 1", "  1", " 9 ", 10)), PK)
        self.assertEqual(len(snap.filas), 1)
        self.assertEqual(list(snap.claves), [("1", "1", "9")])

    def test_ceros_iniciales_no_se_convierten(self):
        snap = R.validar_snapshot(
            filas(("1", "001", "1", 10), ("1", "1", "1", 20)), PK)
        self.assertEqual(len(snap.claves), 2)

    def test_pk_nula_o_vacia_se_omite(self):
        # Fixture 1/2 omitidas = 50%: se sube la guarda para probar la omision.
        for valor in (None, "", "   "):
            snap = R.validar_snapshot(
                filas(("1", "1", valor, 10), ("1", "2", "1", 20)), PK,
                config=R.ConfigSnapshot(max_omitidas_pct=100.0))
            self.assertEqual(snap.omitidas, 1)
            self.assertEqual(len(snap.filas), 1)

    def test_todas_las_pk_vacias_invalida(self):
        with self.assertRaises(R.SnapshotInvalido) as ctx:
            R.validar_snapshot(filas(("1", "1", None, 10)), PK)
        self.assertIn("ninguna fila valida", str(ctx.exception))

    def test_omitidas_exactamente_5pct_es_valido(self):
        rows = filas(*[("1", str(i), "1", i) for i in range(95)])
        rows += filas(*[("1", str(i), None, i) for i in range(95, 100)])
        snap = R.validar_snapshot(rows, PK)
        self.assertEqual(snap.omitidas, 5)
        self.assertEqual(len(snap.filas), 95)

    def test_omitidas_sobre_5pct_invalida(self):
        rows = filas(*[("1", str(i), "1", i) for i in range(94)])
        rows += filas(*[("1", str(i), None, i) for i in range(94, 100)])
        with self.assertRaises(R.SnapshotInvalido) as ctx:
            R.validar_snapshot(rows, PK)
        self.assertIn("6/100", str(ctx.exception))

    def test_duplicado_identico_se_consolida(self):
        snap = R.validar_snapshot(
            filas(("1", "1", "1", 10), ("1", " 1", "1 ", 10)), PK)
        self.assertEqual(len(snap.filas), 1)

    def test_conflicto_va_a_cuarentena(self):
        snap = R.validar_snapshot(
            filas(("1", "1", "1", 10), ("2", "2", "1", 1),
                  ("2", "2", "1", 99)), PK)
        self.assertEqual(snap.conflictos, 1)
        self.assertEqual(len(snap.filas), 1)
        self.assertIn(("2", "2", "1"), snap.claves_conflicto)
        self.assertNotIn(("2", "2", "1"), snap.claves)

    def test_tercera_fila_igual_no_readmite_el_conflicto(self):
        snap = R.validar_snapshot(
            filas(("2", "2", "1", 1), ("2", "2", "1", 2),
                  ("2", "2", "1", 1), ("1", "1", "1", 10)), PK)
        self.assertEqual(snap.conflictos, 1)
        self.assertNotIn(("2", "2", "1"), snap.claves)

    def test_conflicto_unico_sin_validas_invalida(self):
        with self.assertRaises(R.SnapshotInvalido):
            R.validar_snapshot(filas(("1", "1", "1", 10),
                                     ("1", "1", "1", 99)), PK)

    def test_conflictos_exactamente_25_es_valido(self):
        snap = R.validar_snapshot(con_conflictos(25), PK)
        self.assertEqual(snap.conflictos, 25)

    def test_conflictos_26_invalida(self):
        with self.assertRaises(R.SnapshotInvalido) as ctx:
            R.validar_snapshot(con_conflictos(26), PK)
        self.assertIn("26", str(ctx.exception))

    def test_vacio_invalida(self):
        with self.assertRaises(R.SnapshotInvalido):
            R.validar_snapshot([], PK)


class TestPkActual(unittest.TestCase):

    def test_devuelve_columnas_en_orden_ordinal(self):
        conn = FakeConn(pk_real=[("knumfoli",), ("kdocitem",),
                                 ("docuzofr",)])
        self.assertEqual(R.pk_actual(conn, "vida", "itemdcto"), PK)
        sql = " ".join(conn.sentencias).lower()
        self.assertIn("information_schema", sql)
        self.assertIn("ordinal_position", sql)

    def test_sin_pk_devuelve_none(self):
        self.assertIsNone(R.pk_actual(FakeConn(pk_real=[]), "vida", "x"))


class TestBorrado(unittest.TestCase):

    def test_flag_apagado_no_borra_pero_si_upserta(self):
        conn = FakeConn(candidatos=5)
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(False, 100))
        self.assertEqual(res.estado, "BORRADO_OMITIDO")
        self.assertEqual(res.candidatos, 5)
        self.assertEqual(conn.commits, 1)
        upserts = [v for s, v in conn.valores if "ON CONFLICT" in s]
        self.assertEqual(len(upserts), 1)
        self.assertFalse(any(s.lstrip().startswith("DELETE")
                             for s in conn.sentencias))

    def test_on_conflict_usa_las_tres_columnas(self):
        conn = FakeConn(candidatos=0)
        correr(conn, filas(("1", "1", "1", 10)))
        sql = " ".join(s for s, _ in conn.valores if "ON CONFLICT" in s)
        self.assertIn("ON CONFLICT (knumfoli, kdocitem, docuzofr)", sql)

    def test_dentro_del_limite_borra(self):
        conn = FakeConn(candidatos=3)
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "OK")
        self.assertEqual(res.borrados, 3)
        self.assertTrue(any(s.lstrip().startswith("DELETE")
                            for s in conn.sentencias))

    def test_exactamente_el_limite_borra(self):
        conn = FakeConn(candidatos=100)
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "OK")
        self.assertEqual(res.borrados, 100)

    def test_limite_mas_uno_no_borra(self):
        conn = FakeConn(candidatos=101)
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "BORRADO_OMITIDO")
        self.assertIn("limite", res.motivo)
        self.assertEqual(conn.commits, 1)
        self.assertFalse(any(s.lstrip().startswith("DELETE")
                             for s in conn.sentencias))

    def test_limite_cero_sin_candidatos_ok(self):
        conn = FakeConn(candidatos=0)
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 0))
        self.assertEqual(res.estado, "OK")
        self.assertEqual(res.borrados, 0)

    def test_limite_cero_con_candidatos_omite(self):
        conn = FakeConn(candidatos=1)
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 0))
        self.assertEqual(res.estado, "BORRADO_OMITIDO")

    def test_comparacion_neon_no_recorta(self):
        conn = FakeConn(candidatos=2)
        correr(conn, filas(("1", "1", "1", 10)),
               config=R.ConfigBorrado(True, 100))
        sql = " ".join(conn.sentencias).lower()
        self.assertNotIn("trim(", sql)
        self.assertNotIn("btrim(", sql)
        self.assertIn("::text", sql)

    def test_no_toca_otros_destinos(self):
        conn = FakeConn(candidatos=1)
        correr(conn, filas(("1", "1", "1", 10)),
               config=R.ConfigBorrado(True, 100))
        sql = " ".join(conn.sentencias).lower()
        self.assertNotIn("sanjh", sql)
        self.assertNotIn("movidcto", sql)
        self.assertNotIn("inb", sql)


class TestCuarentena(unittest.TestCase):
    """Riesgo: una clave en conflicto se upsertea o se borra."""

    def test_clave_en_conflicto_no_se_upsertea(self):
        conn = FakeConn(candidatos=0)
        res = correr(conn, filas(("1", "1", "1", 10),
                                 ("2", "2", "1", 1), ("2", "2", "1", 2)))
        upserts = [v for s, v in conn.valores if "ON CONFLICT" in s][0]
        self.assertNotIn(("2", "2", "1", 1), upserts)
        self.assertEqual(res.upsert, 1)
        self.assertEqual(res.conflictos, 1)

    def test_clave_en_conflicto_entra_en_rea_pk(self):
        conn = FakeConn(candidatos=0)
        correr(conn, filas(("1", "1", "1", 10),
                           ("2", "2", "1", 1), ("2", "2", "1", 2)))
        rea = [v for s, v in conn.valores if "rea_pk" in s][0]
        self.assertIn(("2", "2", "1"), rea)
        self.assertIn(("1", "1", "1"), rea)

    def test_omitidas_se_reportan_en_el_resultado(self):
        # Fixture 1/2 omitidas = 50%: se sube la guarda para probar el reporte.
        conn = FakeConn(candidatos=0)
        with patch.dict(os.environ, {"SYNC_MAX_OMITTED_PCT": "100"}):
            res = correr(conn, filas(("1", "1", "1", 10),
                                     ("1", "2", "", 20)))
        self.assertEqual(res.omitidas, 1)
        self.assertEqual(res.upsert, 1)


class TestEsquema(unittest.TestCase):
    """Riesgo: el ON CONFLICT de 3 columnas corre con la PK vieja en Neon."""

    def test_pk_real_distinta_no_lee_ni_escribe(self):
        conn = FakeConn()
        leido = []

        def leer():
            leido.append(1)
            return filas(("1", "1", "1", 10))

        res = correr(conn, [], pk=lambda: ("knumfoli", "kdocitem"))
        self.assertEqual(res.estado, "ESQUEMA_DESACTUALIZADO")
        self.assertIn("PK real", res.motivo)
        self.assertEqual(conn.commits, 0)
        self.assertEqual(conn.rollbacks, 1)
        sql = " ".join(conn.sentencias).lower()
        for escritura in ("insert", "create temp", "delete"):
            self.assertNotIn(escritura, sql)
        self.assertEqual(leido, [])

        res = correr(conn, [], pk=lambda: None)
        self.assertEqual(res.estado, "ESQUEMA_DESACTUALIZADO")


class TestLecturaYFallos(unittest.TestCase):

    def test_lectura_incompleta_no_escribe(self):
        def leer():
            raise RuntimeError("mitad de iteracion")
        conn = FakeConn(candidatos=1)
        with instalar_execute_values(conn):
            res = R.reconciliar_tabla(
                conn, "vida", "itemdcto", COLUMNAS, PK, leer,
                pk_fn=lambda: PK,
                config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "LECTURA_INVALIDA")
        self.assertEqual(conn.valores, [])
        self.assertEqual(conn.rollbacks, 1)
        self.assertEqual(conn.commits, 0)

    def test_snapshot_vacio_no_escribe(self):
        conn = FakeConn(candidatos=1)
        res = correr(conn, [], config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "SNAPSHOT_INVALIDO")
        self.assertEqual(conn.valores, [])
        self.assertEqual(conn.commits, 0)

    def test_omitidas_sobre_umbral_no_escribe(self):
        conn = FakeConn(candidatos=1)
        rows = filas(*[("1", str(i), "1", i) for i in range(94)])
        rows += filas(*[("1", str(i), None, i) for i in range(94, 100)])
        res = correr(conn, rows, config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "SNAPSHOT_INVALIDO")
        self.assertIn("6/100", res.motivo)
        self.assertEqual(conn.valores, [])

    def test_archivo_cambiado_omite(self):
        firmas = iter(["a", "b"])
        conn = FakeConn(candidatos=5)
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 100),
                     firma=lambda: next(firmas))
        self.assertEqual(res.estado, "ARCHIVO_CAMBIO")
        self.assertEqual(conn.valores, [])
        self.assertEqual(conn.commits, 0)

    def test_bloqueo_antes_de_leer(self):
        conn = FakeConn(candidatos=0)
        visto = {}

        def leer():
            visto["bloqueado"] = any(
                "pg_advisory_xact_lock" in s for s in conn.sentencias)
            return filas(("1", "1", "1", 10))

        with instalar_execute_values(conn):
            R.reconciliar_tabla(
                conn, "vida", "itemdcto", COLUMNAS, PK, leer,
                pk_fn=lambda: PK, config=R.ConfigBorrado(False, 100))
        self.assertTrue(visto.get("bloqueado"))

    def test_error_upsert_revierte(self):
        conn = FakeConn(candidatos=1, fail="upsert")
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "ERROR")
        self.assertEqual(conn.rollbacks, 1)
        self.assertEqual(conn.commits, 0)

    def test_error_delete_revierte(self):
        conn = FakeConn(candidatos=1, fail="delete")
        res = correr(conn, filas(("1", "1", "1", 10)),
                     config=R.ConfigBorrado(True, 100))
        self.assertEqual(res.estado, "ERROR")
        self.assertEqual(conn.rollbacks, 1)
        self.assertEqual(conn.commits, 0)

    def test_segunda_corrida_idempotente(self):
        primera = FakeConn(candidatos=2)
        res1 = correr(primera, filas(("1", "1", "1", 10)),
                      config=R.ConfigBorrado(True, 100))
        segunda = FakeConn(candidatos=0)
        res2 = correr(segunda, filas(("1", "1", "1", 10)),
                      config=R.ConfigBorrado(True, 100))
        self.assertEqual(res1.estado, "OK")
        self.assertEqual(res2.estado, "OK")
        self.assertEqual(res2.borrados, 0)


@unittest.skipUnless(os.environ.get("TEST_DATABASE_URL"),
                     "TEST_DATABASE_URL no definida en el entorno")
class TestIntegracion(unittest.TestCase):
    """Opcional: solo si TEST_DATABASE_URL esta exportada. Nunca DATABASE_URL."""

    def test_upsert_y_borrado_en_tabla_temporal(self):
        import psycopg2
        url = os.environ["TEST_DATABASE_URL"]
        self.assertNotEqual(url, os.environ.get("DATABASE_URL"))
        conn = psycopg2.connect(url)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "CREATE TEMP TABLE rea_it (knumfoli text, kdocitem text,"
                    " docuzofr text, totalrea integer,"
                    " PRIMARY KEY (knumfoli, kdocitem, docuzofr))")
                cur.execute("INSERT INTO rea_it VALUES ('1','9','1',90)")
            conn.commit()
            rows = [{"knumfoli": "1", "kdocitem": "1", "docuzofr": "1",
                     "totalrea": 10},
                    {"knumfoli": "1", "kdocitem": "2", "docuzofr": "1",
                     "totalrea": 20}]
            res = R.reconciliar_tabla(
                conn, "pg_temp", "rea_it", COLUMNAS, PK, lambda: rows,
                pk_fn=lambda: PK,
                config=R.ConfigBorrado(True, 100))
            self.assertEqual(res.estado, "OK")
            with conn.cursor() as cur:
                cur.execute("SELECT count(*) FROM rea_it")
                self.assertEqual(cur.fetchone()[0], 2)
            res2 = R.reconciliar_tabla(
                conn, "pg_temp", "rea_it", COLUMNAS, PK, lambda: rows,
                pk_fn=lambda: PK,
                config=R.ConfigBorrado(True, 100))
            self.assertEqual(res2.estado, "OK")
            self.assertEqual(res2.borrados, 0)
        finally:
            try:
                with conn.cursor() as cur:
                    cur.execute("DROP TABLE IF EXISTS rea_it")
                conn.commit()
            finally:
                conn.close()


if __name__ == "__main__":
    unittest.main()
