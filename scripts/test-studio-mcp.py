"""Exercise the bundled MCP executable using a temporary copy of the seeded database."""
import base64, io, json, os, sqlite3, subprocess, sys, tempfile, wave
from pathlib import Path

binary = Path(sys.argv[1]).resolve()
source = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else Path.home() / 'Library/Application Support/studio.local.stackstudio/stack.db'
assert source.is_file()
counter = 0
def rpc(method, **params):
    global counter
    counter += 1
    obj = dict(jsonrpc='2.0', id=counter, method=method, params=params)
    proc.stdin.write(json.dumps(obj)+'\n')
    proc.stdin.flush()
    reply = json.loads(proc.stdout.readline())
    assert reply['id'] == counter and 'error' not in reply, reply
    return reply['result']
def call(tool, **arguments):
    reply = rpc('tools/call',name=tool,arguments=arguments)
    assert not reply.get('isError'), reply
    return reply.get('structuredContent',reply['content'])
def start(*args):
    global proc
    proc = subprocess.Popen([str(binary),*args],env={**os.environ,'STACK_STUDIO_DB':str(db)},stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    version = '2025-11-25'
    assert rpc('initialize',protocolVersion=version,capabilities={},clientInfo={'name':'studio-test','version':'1'})['protocolVersion'] == version
    proc.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    return {tool['name'] for tool in rpc('tools/list')['tools']}
def stop():
    proc.stdin.close()
    assert proc.wait(timeout=10) == 0
with tempfile.TemporaryDirectory() as tmp:
    db = Path(tmp)/'test.db'
    with sqlite3.connect(source.as_uri()+'?mode=ro',uri=True) as src, sqlite3.connect(db) as dest:
        src.backup(dest)
    names = start()
    assert len(names)==7 and 'get_audio_preview' not in names
    root = next(f for f in call('list_folders')['folders'] if f['name']=='Studio Sounds')
    children = call('list_folders',path=root['path'])['folders']
    assert root['count']==96 and len(children)==12, (root, children)
    assert call('search_assets',folder=root['path'],directOnly=True)['total']==0
    assert call('search_assets',folder=children[0]['path'])['total']==8
    subdirs = call('list_folders',path=children[0]['path'])['folders']
    assert call('search_assets',folder=subdirs[0]['path'],directOnly=True)['total']==8
    assert call('search_assets',collectionId='demo-film')['total']==32
    assert call('search_assets',collectionId='demo-film',directOnly=True)['total']==0
    assert call('search_assets',collectionId='demo-film',query='Air')['total']>=1
    print('PASS initialization, scope, directory traversal, nested search')
    parent = call('create_collection',name='QA')['id']
    middle = call('create_collection',name='现场',parentId=parent)['id']
    leaf = call('create_collection',name='地铁',parentId=middle)['id']
    assert call('create_collection',name='地铁',parentId=middle)['id']==leaf
    ids=[a['id'] for a in call('search_assets',folder=children[0]['path'],limit=2)['assets']]
    assert len(ids)==2
    def meta(): return call('get_asset_metadata',assetId=ids[0])
    before=meta()
    args=dict(assetIds=ids,collectionId=leaf,tags=['金属摩擦','testlabel'])
    assert call('organize_assets',**args,preview=True)['changed']==2 and meta()==before
    batch=call('organize_assets',**args,preview=False)
    assert batch['changed']==2 and batch['batchId']
    assert call('organize_assets',**args,preview=False)['changed']==0
    assert call('search_assets',tag='金属摩擦')['total']==2
    assert call('search_assets',query='testlabel',collectionId=parent)['total']==2
    other=call('organize_assets',assetIds=ids[:1],collectionId=parent,tags=['保留'],preview=False)
    assert call('search_assets',collectionId=parent)['total']==2
    assert call('search_assets',collectionId=parent,directOnly=True)['total']==1
    assert next(c for c in call('list_collections')['collections'] if c['id']==parent)['count']==2
    print('PASS three levels, preview rollback, idempotency, exact and full text tag search, multi-membership, distinct counts')
    assert rpc('tools/call',name='organize_assets',arguments=dict(assetIds=[ids[0],'invalid'],tags=['discard'],preview=False))['isError']
    assert 'discard' not in meta()['tags']
    call('undo_batch',batchId=batch['batchId'])
    assert call('search_assets',query='testlabel')['total']==0 and '保留' in meta()['tags']
    call('undo_batch',batchId=other['batchId'])
    assert meta()==before
    print('PASS partial failure rollback, selective undo, original tags and memberships intact')
    stop()
    assert 'get_audio_preview' in start('--allow-audio')
    clip = call('get_audio_preview',assetId=ids[0])[0]
    assert clip['type']=='audio' and clip['mimeType']=='audio/wav'
    with wave.open(io.BytesIO(base64.b64decode(clip['data']))) as wav:
        assert 0 < wav.getnframes() <= 3*wav.getframerate() and wav.getnchannels()==1
    print('PASS optional WAV preview and metadata-only default')
    stop()
