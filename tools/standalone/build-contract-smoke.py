#!/usr/bin/env python3
"""Exercise the actual builder against isolated copies of required inputs."""
import contextlib
import io
import shutil
import tempfile
from pathlib import Path
import build


def main():
    original_public, original_here = build.PUBLIC, build.HERE
    with tempfile.TemporaryDirectory(prefix='munloom-build-contract-') as tmp:
        root = Path(tmp)
        build.PUBLIC, build.HERE = root/'public', root/'standalone'
        shutil.copytree(original_public, build.PUBLIC)
        shutil.copytree(original_here, build.HERE, ignore=shutil.ignore_patterns('__pycache__'))
        cases = 0
        def reject(path, transform, expected):
            nonlocal cases
            original = path.read_bytes()
            changed = transform(original.decode('utf-8'))
            assert changed != original.decode('utf-8'), path
            path.write_text(changed, encoding='utf-8')
            output = root/f'rejected-{cases}'
            try:
                try:
                    with contextlib.redirect_stdout(io.StringIO()):
                        build.build(output, '/munloom-qa/')
                except ValueError as error:
                    assert expected in str(error), str(error)
                else:
                    raise AssertionError(f'Build unexpectedly accepted {path.name}')
                assert not output.exists(), output
                assert not list(root.glob('.munloom-static-*')), 'staging directory leaked'
                cases += 1
            finally:
                path.write_bytes(original)
        def change_line(text, needle, duplicate=False):
            line, = [line for line in text.splitlines(keepends=True) if needle in line]
            return text.replace(line, line*2 if duplicate else '')
        for name in ('local-library.html', 'local-reader.html'):
            path = build.PUBLIC/name
            reject(path, lambda t:change_line(t, 'src="/service-worker-register.js'), 'source adapter drift')
            reject(path, lambda t:change_line(t, 'src="/service-worker-register.js', True), 'source adapter drift')
            reject(path, lambda t:change_line(t, 'reader-entry-guard.js'), 'source adapter drift')
            reject(path, lambda t:t.replace('<head>', '<head data-fixture>'), 'source adapter drift')
        reject(build.PUBLIC/'scripts/rebuild/features/library-shelf-scroll-view.mjs',
               lambda t:t.replace("box.querySelectorAll?.('.library-shelf-card[data-novel-id]')", "box.querySelectorAll?.('.changed-selector')", 1), 'source adapter drift')
        reject(build.HERE/'worker.js', lambda t:t.replace('__REVISION_JSON__', '"missing"'), 'template adapter drift')
        reject(build.HERE/'oauth-config.mjs', lambda t:t+'\n// __GOOGLE_ID__\n', 'template adapter drift')
        assert build.render_template('__A__ __B__', {'__A__':'__B__', '__B__':'ok'}) == '__B__ ok'
        with contextlib.redirect_stdout(io.StringIO()):
            build.build(root/'clean', '/munloom-qa/')
        assert (root/'clean/standalone-assets.json').is_file()
        print(f'STANDALONE_BUILD_CONTRACT_PASS rejected={cases} cleanBuild=1 templateIsolation=1')
    build.PUBLIC, build.HERE = original_public, original_here


if __name__ == '__main__':
    main()
