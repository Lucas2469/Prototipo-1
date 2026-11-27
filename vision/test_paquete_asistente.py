"""El .zip que se descarga desde la web debe llevar la versión ACTUAL del asistente."""
import tempfile
import unittest
import zipfile
from pathlib import Path

import empaquetar_asistente as pkg


class PackageTests(unittest.TestCase):
    def test_build_contains_installer_and_code(self):
        out = Path(tempfile.mkdtemp()) / "a.zip"
        pkg.build(out, include_video=False)
        with zipfile.ZipFile(out) as zf:
            names = set(zf.namelist())
            for name in pkg.CODE + pkg.EXTRAS:
                self.assertIn(f"asistente-camaras/{name}", names)
            self.assertEqual(zf.read("asistente-camaras/agent.py"), (pkg.HERE / "agent.py").read_bytes())

    def test_published_zip_is_up_to_date(self):
        if not pkg.OUT.exists():
            self.skipTest("todavía no se armó public/descargas/asistente-camaras.zip")
        with zipfile.ZipFile(pkg.OUT) as zf:
            for name, path in pkg.members(include_video=False).items():
                self.assertEqual(
                    zf.read(f"asistente-camaras/{name}"), path.read_bytes(),
                    f"{name} cambió: vuelva a correr  python empaquetar_asistente.py",
                )


if __name__ == "__main__":
    unittest.main()
