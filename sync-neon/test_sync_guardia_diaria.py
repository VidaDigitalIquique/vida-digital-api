"""
Tests de la guardia diaria de sync_winfac_neon (rel-sync1).
Ejecutar: python -m unittest discover -s sync-neon -p "test_*.py" -v

No tocan DATABASE_URL ni ningun DBF real: solo prueban la lectura/escritura
del archivo de ultima ejecucion en un directorio temporal.
"""
import os
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

# dbfread no esta instalado en el entorno de pruebas: se mockea antes del import.
sys.modules.setdefault("dbfread", MagicMock())

sys.path.insert(0, os.path.dirname(__file__))

# Import aislado: no configura el logger raiz, no crea logs/, no lee .env.
with patch("logging.basicConfig"), \
        patch("dotenv.load_dotenv"), \
        patch("logging.FileHandler"), patch("logging.StreamHandler"), \
        patch.object(os, "makedirs"), patch.object(os, "remove"), \
        patch.object(shutil, "copy"):
    import sync_winfac_neon as sync  # noqa: E402


class TestGuardiaDiaria(unittest.TestCase):

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="guardia-")
        self.ruta = os.path.join(self.tmp, "ultima_ejecucion.txt")
        self.ahora = datetime(2026, 12, 24, 23, 0, 0)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def escribir_marca(self, cuando):
        with open(self.ruta, "w", encoding="utf-8") as f:
            f.write(cuando.isoformat(timespec="seconds"))

    def test_sin_archivo_no_omite(self):
        omitir, horas = sync.debe_omitir_ejecucion(
            forzar=False, ruta=self.ruta, ahora=self.ahora)
        self.assertFalse(omitir)
        self.assertIsNone(horas)

    def test_corrio_hace_5_horas_omite(self):
        self.escribir_marca(self.ahora - timedelta(hours=5))
        omitir, horas = sync.debe_omitir_ejecucion(
            forzar=False, ruta=self.ruta, ahora=self.ahora)
        self.assertTrue(omitir)
        self.assertAlmostEqual(horas, 5.0, places=1)

    def test_corrio_hace_20_horas_no_omite(self):
        self.escribir_marca(self.ahora - timedelta(hours=20))
        omitir, _ = sync.debe_omitir_ejecucion(
            forzar=False, ruta=self.ruta, ahora=self.ahora)
        self.assertFalse(omitir)

    def test_forzar_ignora_la_marca(self):
        self.escribir_marca(self.ahora - timedelta(hours=1))
        omitir, _ = sync.debe_omitir_ejecucion(
            forzar=True, ruta=self.ruta, ahora=self.ahora)
        self.assertFalse(omitir)

    def test_archivo_corrupto_no_bloquea(self):
        with open(self.ruta, "w", encoding="utf-8") as f:
            f.write("esto no es una fecha")
        omitir, _ = sync.debe_omitir_ejecucion(
            forzar=False, ruta=self.ruta, ahora=self.ahora)
        self.assertFalse(omitir)

    def test_marcar_y_leer_ida_y_vuelta(self):
        sync._marcar_ejecucion(ruta=self.ruta, ahora=self.ahora)
        self.assertTrue(os.path.exists(self.ruta))
        omitir, horas = sync.debe_omitir_ejecucion(
            forzar=False, ruta=self.ruta, ahora=self.ahora + timedelta(hours=1))
        self.assertTrue(omitir)
        self.assertAlmostEqual(horas, 1.0, places=1)


if __name__ == "__main__":
    unittest.main()
