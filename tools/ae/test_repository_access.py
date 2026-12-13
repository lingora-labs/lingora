"""Pruebas de integridad binaria y bloqueo de rutas inseguras; sin red."""
import hashlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('access', Path(__file__).with_name('repository-access.py'))
access = importlib.util.module_from_spec(spec)
spec.loader.exec_module(access)

class ArtifactTests(unittest.TestCase):
    def archive(self, name='result.bin'):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w') as z:
            z.writestr(name, bytes(range(256)))
        raw = buf.getvalue()
        return raw, hashlib.sha256(raw).hexdigest()

    def inspect(self, raw, sha):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'a.zip'
            p.write_bytes(raw)
            return access.inspect_zip(p, sha)

    def test_binary_roundtrip(self):
        raw, sha = self.archive()
        result = self.inspect(raw, sha)
        self.assertEqual(result['entries'][0]['sha256'], hashlib.sha256(bytes(range(256))).hexdigest())

    def test_wrong_digest(self):
        raw, _ = self.archive()
        with self.assertRaises(ValueError):
            self.inspect(raw, '0' * 64)

    def test_path_traversal(self):
        for name in ('../outside', '/absolute', 'a\\outside'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.inspect(*self.archive(name))

if __name__ == '__main__':
    unittest.main()
