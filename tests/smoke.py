"""Exercise the native binary, deterministic image, and BYOK against loopback only."""
import concurrent.futures
import contextlib
import http.client
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
IMAGE = ROOT / 'build/gerecht.mmap'


@contextlib.contextmanager
def server(binary, image=IMAGE, **extra_env):
    env = dict(os.environ)
    env.pop('OPENAI_API_KEY', None)
    proc = subprocess.Popen([str(binary), str(image), '0'], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, env={**env, **extra_env})
    try:
        line = proc.stdout.readline()
        m = re.search(r'127\.0\.0\.1:(\d+)', line)
        assert m, (line, proc.stderr.read() if proc.poll() is not None else 'no address')
        yield int(m[1])
    finally:
        proc.terminate()
        proc.communicate(timeout=5)


def request(port, path, method='GET', headers=None):
    client = http.client.HTTPConnection('127.0.0.1', port, timeout=4)
    try:
        client.request(method, path, headers=headers or {})
        r = client.getresponse()
        body = r.read()
        assert int(r.getheader('Content-Length')) == len(body)
        return r.status, json.loads(body) if 'json' in r.getheader('Content-Type') else body
    finally:
        client.close()


def core(temp):
    binary = ROOT/'build/gerecht'
    with server(binary) as port:
        status, html = request(port, '/')
        assert status == 200 and html == (ROOT/'public/index.html').read_bytes()
        assert request(port, '/missing')[0] == 404
        rows = request(port, '/api/municipalities')[1]
        assert len(rows) == 2110 and len({r[0] for r in rows}) == len(rows)
        url = '/api/state?bfs=2701&age=11&dossier=0'
        status, j = request(port, url)
        assert status == 200 and j['municipality']['name'] == 'Basel' and j['age_status']['age'] == 11
        assert j['dossier']['slug'] == 'pausenplatz' and j['dossier']['court_value'] is None
        with socket.create_connection(('127.0.0.1',port)) as partial:
            partial.sendall(f'GET {url} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n'.encode())
            assert request(port, url)[0] == 200
            partial.sendall(b'\r\n'); partial.shutdown(socket.SHUT_WR)
            assert partial.recv(100).startswith(b'HTTP/1.1 200')
        languages = json.loads((ROOT/'cloud/titles.json').read_text())
        cases = [(lang,a,d) for lang in languages for a in range(4,20) for d in range(24)]
        def check(case):
            lang,age,dossier=case
            status,j=request(port,'/api/state?'+urlencode({'age':age,'bfs':2701,'dossier':dossier,'lang':lang}))
            assert status==200 and j['age_status']['age']==age and j['dossier']['story']
            assert j['dossier']['title'] == languages[lang][dossier]
            assert j['municipality']['muni_yes']==(76.4 if dossier==1 else None)
            assert j['municipality']['ch_yes']==(72.7 if dossier==1 else None)
        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:list(ex.map(check,cases))
        assert request(port,'/api/state?bfs=291&dossier=1')[1]['municipality']['muni_yes'] is None
        assert request(port,'/api/state?bfs=7999')[0]==404
        assert request(port,'/api/state?age=bad')[0]==400
        assert request(port,'/api/state?lang=unknown')[0]==400
        assert request(port,'/api/state?dossier=24')[0]==400
    independent=temp/'repeat.mmap'
    subprocess.run([ROOT/'build/gerecht-compile',independent],cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
    assert independent.read_bytes()==IMAGE.read_bytes()
    damaged=bytearray(independent.read_bytes());damaged[-1]^=1;independent.write_bytes(damaged)
    assert subprocess.run([binary,independent,'0'],capture_output=True,timeout=2).returncode!=0
    print('Passed native UI, Basel API, 1,920 language/age/case combinations, municipality register, concurrent reads and image integrity.')


class Provider(BaseHTTPRequestHandler):
    instructions=""
    entered=threading.Event()
    proceed=threading.Event()
    def log_message(self,*args):pass
    def do_POST(self):
        auth=self.headers.get('Authorization','')
        data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert self.path=='/v1/realtime/client_secrets'
        assert data['session']['type']=='realtime' and data['session']['audio']['output']['voice']=='marin'
        assert data['expires_after']['seconds']==60
        Provider.instructions=data['session']['instructions']
        code=200
        if auth=='Bearer fixture-client-only':
            self.entered.set();assert self.proceed.wait(4)
        elif auth=='Bearer fixture-rejected':code=401
        elif auth!='Bearer fixture-server-only':code=403
        body=json.dumps({'value':'fixture-ephemeral'} if code==200 else {'error':'internal provider detail'}).encode()
        self.send_response(code);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)


def voice(temp):
    service=ThreadingHTTPServer(('127.0.0.1',0),Provider)
    thread=threading.Thread(target=service.serve_forever,daemon=True);thread.start()
    try:
        binary=temp/'gerecht-test'
        subprocess.run(['make','test-server',f'FIXTURE_PORT={service.server_port}',f'TEST_SERVER={binary}'],cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
        base='/api/realtime/session?dossier=2'
        path=base+'&age=16'
        with server(binary,OPENAI_API_KEY='fixture-server-only') as port:
            headers={'Origin':f'http://127.0.0.1:{port}','X-Gerecht-Voice':'1'}
            for suffix in ['', '&age=8', '&age=15']:
                assert request(port,base+suffix,'POST',headers)==(403,{'error':'voice_age'})
            assert request(port,path)[0]==405
            assert request(port,path,'POST',{'X-Gerecht-Voice':'1'})[0]==403
            assert request(port,path,'POST',headers)==(200,{'value':'fixture-ephemeral'})
            titles=json.loads((ROOT/'cloud/titles.json').read_text())
            for lang,name in zip(('de','fr','it','rm','en'),('Schweizer Hochdeutsch','Französisch','Italienisch','Rumantsch Grischun','Englisch')):
                assert request(port,path+'&lang='+lang,'POST',headers)[0]==200
                assert name in Provider.instructions and titles[lang][2] in Provider.instructions
                debate=json.loads((ROOT/'cloud/debate.json').read_text())
                assert Provider.instructions==debate['method']+'\n'+debate['cases'][lang][2]
            with concurrent.futures.ThreadPoolExecutor() as pool:
                waiting=pool.submit(request,port,path,'POST',{**headers,'Authorization':'Bearer fixture-client-only'})
                assert Provider.entered.wait(3)
                try:assert request(port,'/api/state')[0]==200
                finally:Provider.proceed.set()
                assert waiting.result()==(200,{'value':'fixture-ephemeral'})
            status,body=request(port,path,'POST',{**headers,'Authorization':'Bearer fixture-rejected'})
            assert status==401 and body=={'error':'voice_provider_error'}
        with server(binary) as port:
            headers={'Origin':f'http://127.0.0.1:{port}','X-Gerecht-Voice':'1'}
            assert request(port,path,'POST',headers)[0]==503
    finally:
        service.shutdown();service.server_close();thread.join()
    print('Passed local key exchange, user-key precedence, no-key and invalid-key handling, and responsive API during a voice request.')


if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='gerecht-tests-') as tmp:
        core(Path(tmp));voice(Path(tmp))
