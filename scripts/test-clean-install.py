"""On macOS, exercise the installed binaries without touching a real user library.

Usage: python3 scripts/test-clean-install.py CLEAN.app [PREVIOUS_DEMO.app]
"""
import json
import math
import os
from pathlib import Path
import plistlib
import sqlite3
import struct
import subprocess
import sys
import tempfile
import time
import wave
from contextlib import closing

RELEASE = Path(sys.argv[1]).resolve()
IDENTIFIER = 'studio.local.stackstudio'
TABLES = ('assets', 'assets_fts', 'packs', 'watched_folders', 'stacks',
          'stack_assets', 'studio_batches', 'studio_seed')
QUIT = """ObjC.import('AppKit');
function run(args) {
    var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(args[0]));
    if (app.bundleURL.path.js !== args[1]) throw Error('Unexpected app');
    if (!app.terminate) throw Error('Failed to quit test app');
}"""


def check_package():
    contents = RELEASE / 'Contents'
    info = plistlib.loads((contents / 'Info.plist').read_bytes())
    assert info['CFBundleIdentifier'] == IDENTIFIER
    assert {p.name for p in (contents / 'Resources').iterdir()} == {'Stack.icns', 'LICENSE'}
    assert {p.name for p in (contents / 'MacOS').iterdir()} == {'StackStudio', 'stack-studio-mcp'}
    subprocess.run(['codesign', '--verify', '--deep', '--strict', RELEASE], check=True)
    print('PASS clean signed bundle', info['CFBundleVersion'])


def test_install(root, previous=None):
    home = root / 'home'
    home.mkdir(parents=True)
    env = dict(os.environ, HOME=str(home), CFFIXED_USER_HOME=str(home))
    env.pop('STACK_STUDIO_DB', None)
    data = home / 'Library/Application Support' / IDENTIFIER
    database = data / 'stack.db'
    app = root / 'Applications/Stack Studio.app'
    mac = app / 'Contents/MacOS'
    log = root / 'run.log'
    arch = os.environ.get('TEST_ARCH')
    prefix = ['/usr/bin/arch', '-' + arch] if arch else []

    def install(source, number):
        if app.exists():
            app.rename(root / ('replaced-%s.app' % number))
        subprocess.run(['ditto', source, app], check=True)

    def rows(query):
        with closing(sqlite3.connect(database.as_uri() + '?mode=rw', uri=True)) as db:
            return db.execute(query).fetchall()

    def call(tool, **arguments):
        msg = dict(jsonrpc='2.0', id=1, method='tools/call',
                   params=dict(name=tool, arguments=arguments))
        raw = subprocess.check_output(prefix + [mac / 'stack-studio-mcp'], env=env,
                                      input=json.dumps(msg) + '\n', text=True, timeout=15)
        result = json.loads(raw)['result']
        assert not result.get('isError'), result
        return result['structuredContent']

    def launch(expected_count, fresh=False, seen=None):
        with log.open('ab') as out:
            proc = subprocess.Popen(prefix + [mac / 'StackStudio'], env=env,
                                    stdout=out, stderr=out)
        try:
            for _ in range(150):
                assert proc.poll() is None, log.read_text(errors='replace')[-1500:]
                try:
                    if rows("SELECT COUNT(*) FROM assets WHERE index_status='indexed'") == [(expected_count,)]:
                        if seen is None or rows('SELECT min(last_seen_at) FROM assets')[0][0] > seen:
                            break
                except sqlite3.OperationalError:
                    pass
                time.sleep(0.2)
            else:
                raise AssertionError(log.read_text(errors='replace')[-1800:])
            time.sleep(2)
            if fresh and os.environ.get('TEST_CAPTURE'):
                subprocess.run([os.environ['TEST_CAPTURE'], str(proc.pid), os.environ['TEST_PNG']], check=True)
            assert proc.poll() is None
        finally:
            if proc.poll() is None:
                try:
                    subprocess.run(['osascript', '-l', 'JavaScript', '-e', QUIT, str(proc.pid), str(app)],
                                   check=True, timeout=10)
                    assert proc.wait(timeout=10) == 0
                finally:
                    if proc.poll() is None:
                        proc.terminate()
                        proc.wait(timeout=5)
        assert rows('PRAGMA integrity_check') == [('ok',)]
        assert not rows('PRAGMA foreign_key_check')

    def snapshot():
        return {table: rows('SELECT ' + fields + ' FROM ' + table + ' ORDER BY 1,2') for table, fields in {
            'assets': 'id,path,pack_id,created_at,user_tags,is_favorite,index_status,content_hash',
            'watched_folders': '*', 'stacks': '*', 'stack_assets': '*', 'assets_fts': '*',
            'studio_batches': '*', 'studio_meta': '*', 'schema_migrations': '*',
        }.items()}

    install(previous or RELEASE, 0)
    count = len(list((previous / 'Contents/Resources/Demo Library').rglob('*.wav'))) if previous else 2
    if previous:
        launch(count)
        assert call('search_assets', collectionId='demo-film')['total'] == 32
        if count == 96:
            assert rows('SELECT COUNT(DISTINCT pack_id),COUNT(DISTINCT content_hash) FROM assets') == [(12,96)]
            assert rows("SELECT count(*) FROM assets WHERE loop_type='loop'") == [(32,)]
            assert rows("SELECT count(*) FROM assets WHERE loop_type='oneshot'") == [(64,)]
            assert rows("SELECT count(*) FROM assets a JOIN assets_fts f ON a.id=f.id AND a.user_tags=f.user_tags WHERE json_array_length(a.user_tags)=3") == [(96,)]
            assert rows("SELECT count(*) FROM stack_assets") == [(96,)]
            assert rows("SELECT count(*) FROM studio_seed") == [(0,)]
            assert rows("SELECT count(*) FROM studio_meta WHERE key LIKE 'demo-tags:%'") == [(0,)]
        print('PASS demo in a separate home,',count,'samples')
    else:
        launch(0, fresh=True)
        assert all(rows('SELECT COUNT(*) FROM ' + table) == [(0,)] for table in TABLES)
        assert not (data / 'Studio Sounds').exists()
        assert not rows("SELECT * FROM studio_meta WHERE key='demo'")
        assert not call('list_collections')['collections']
        assert not call('list_folders')['folders']
        print('PASS fresh launch, empty index, folders, tags, collections and history')
        folder = home / 'Music/音效_1%'
        child = folder / '场景'
        child.mkdir(parents=True)
        for i in (1, 2):
            with wave.open(str(child / ('Bell%d.wav' % i)), 'wb') as w:
                w.setparams((1, 2, 44100, 0, 'NONE', 'not compressed'))
                w.writeframes(b''.join(struct.pack('<h', int(9000 * math.sin(n * 0.04 * i)))
                                       for n in range(13230)))
        # Only the watch registration is a fixture. The real scanner must index both files.
        with closing(sqlite3.connect(database)) as db:
            db.execute("INSERT INTO watched_folders(id,path,is_active,added_at,kind) VALUES('test',?,1,1,'pack')",
                       (str(folder),))
            db.commit()
        launch(count)
        print('PASS automatic indexing of two user files')
    ids = [r[0] for r in rows("SELECT id FROM assets ORDER BY path LIMIT 2")]
    parent = call('create_collection', name='外景')['id']
    middle = call('create_collection', name='城市', parentId=parent)['id']
    leaf = call('create_collection', name='地铁', parentId=middle)['id']
    call('organize_assets', assetIds=ids, collectionId=leaf, tags=['环境', 'upgradecheck'], preview=False)
    call('organize_assets', assetIds=ids[:1], collectionId=parent, preview=False)
    with closing(sqlite3.connect(database)) as db:
        db.execute("UPDATE assets SET is_favorite=1 WHERE id=?", (ids[0],))
        db.commit()
    baseline = snapshot()
    for number in (1, 2):
        install(RELEASE, number)
        disconnected = not previous and number == 1
        if disconnected:
            offline = folder.with_name('offline')
            folder.rename(offline)
        elif not previous:
            offline.rename(folder)
        seen = rows('SELECT max(last_seen_at) FROM assets')[0][0]
        launch(count, seen=None if disconnected else seen)
        after = snapshot()
        assert baseline == after, [key for key in baseline if baseline[key] != after[key]]
        assert call('search_assets', query='upgradecheck', collectionId=parent)['total'] == 2
        assert call('search_assets', tag='环境', collectionId=leaf)['total'] == 2
        print('PASS replacement', number, 'offline' if disconnected else 'online',
              count, 'IDs, paths, FTS, tags, favorites, nested memberships and history preserved')


check_package()
with tempfile.TemporaryDirectory(prefix='studio-install-') as temp:
    test_install(Path(temp).resolve() / 'clean')
    if len(sys.argv) > 2:
        test_install(Path(temp).resolve() / 'upgrade', Path(sys.argv[2]).resolve())
