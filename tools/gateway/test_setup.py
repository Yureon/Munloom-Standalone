import tempfile, unittest
from pathlib import Path
from setup import publish

class SetupPublication(unittest.TestCase):
    def test_exclusive_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);stage=root/'stage';stage.mkdir()
            for name in ('.env','rclone.conf','htpasswd'):
                path=stage/name;path.touch(mode=0o600);path.write_text('fixture')
            publish(root,stage)
            self.assertEqual((root/'secrets').stat().st_mode&0o777,0o700)
            self.assertEqual((root/'secrets/htpasswd').stat().st_mode&0o777,0o600)
            self.assertEqual((root/'.env').read_text(),'fixture')
            with self.assertRaises(ValueError):publish(root,stage)
    def test_symlink_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);(root/'.env').symlink_to(root/'missing')
            with self.assertRaises(ValueError):publish(root,root)
    def test_failed_publication_rolls_back(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);stage=root/'stage';stage.mkdir();(stage/'rclone.conf').touch(mode=0o600)
            with self.assertRaises(OSError):publish(root,stage)
            self.assertFalse((root/'secrets').exists());self.assertFalse((root/'.env').exists())
