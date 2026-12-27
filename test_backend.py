import csv
import io
import json
import sqlite3
from unittest.mock import patch
from urllib.parse import quote
from concurrent.futures import ThreadPoolExecutor
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from backend import create_app


def client(data, coder):
    app = create_app(data)
    c=TestClient(app, headers={'X-Coder-ID':quote(coder)})
    c.data_dir=data
    return c


@pytest.fixture
def pair(tmp_path):
    return client(tmp_path,'A'),client(tmp_path,'B')


def pick(c, path, kind='file'):
    with patch('backend.choose_path',return_value=path):
        return c.post('/api/pick/'+kind).json()


def select_video(c, name, content):
    path=c.data_dir/name
    if not path.exists() or path.read_bytes()!=content:
        path.write_bytes(content)
    return pick(c,path)['files'][0]['token']


def add_video(a):
    p=dict(title='Test',source='trial',duration=45000,start=1000,end=17000,step=15000,version=1)
    # The server validates the container header. The browser test covers decoding.
    content = bytes.fromhex('000000146674797069736f6d0000020069736f6d') + bytes(128)
    p['token']=select_video(a,'test.mp4',content)
    r=a.post('/api/videos',params=p)
    assert r.status_code==200,r.text
    return '/api/videos/'+r.json()['id']


def empty(**kw):
    return dict(dict(rev=0,state='none',labels=[],note='',findings=[],done=True),**kw)


def readcsv(res,path):
    z=ZipFile(io.BytesIO(res.content))
    return list(csv.DictReader(io.StringIO(z.read(path).decode('utf-8-sig'))))


def send(c, *exports):
    return c.post('/api/import', files=[('packages',('test.zip',r.content,'application/zip')) for r in exports])


def complete(c):
    url=add_video(c)
    finding=dict(at=1200,kind='pattern',link='revision',text='before and after')
    one=empty(labels=['revision'],state='coded',findings=[finding])
    assert c.put(url+'/mark/0',json=one).status_code==200
    assert c.put(url+'/mark/0',json=one).status_code==409
    assert c.get(url+'/export').status_code==400
    assert c.put(url+'/mark/1',json=empty(state='uncertain',note='=UNSURE')).status_code==200
    return url


def test_empty_library_and_upgrade(tmp_path):
    a=client(tmp_path,'A')
    assert a.get('/api/home').json()['videos']==[]
    url=complete(a)
    before=a.get(url).json()
    with sqlite3.connect(tmp_path/'coding.sqlite3') as db:
        db.execute("INSERT INTO videos(id) VALUES('practice')")
    for _ in range(2):
        upgraded=client(tmp_path,'A')
        assert [v['id'] for v in upgraded.get('/api/home').json()['videos']]==[before['id']]
        assert upgraded.get(url).json()==before
        assert upgraded.get('/media/practice').status_code==404
        assert upgraded.get('/api/videos/practice').status_code==404
        assert len(readcsv(upgraded.get('/api/library/export'),'all_windows.csv'))==2


def test_separate_computers(tmp_path):
    a=client(tmp_path/'first','角色甲')
    b=client(tmp_path/'second','UX-2')
    c=client(tmp_path/'review','Reviewer_3')
    first=complete(a)
    second=add_video(b)
    assert first!=second
    for i in (0,1):
        assert b.put(second+'/mark/'+str(i),json=empty()).status_code==200
    a_zip=a.get('/api/library/export')
    b_zip=b.get(second+'/export')
    assert a_zip.status_code==b_zip.status_code==200
    assert len(readcsv(a_zip,'all_windows.csv'))==2
    assert b.get('/api/findings').json()==[]
    assert send(c,a_zip,a_zip).status_code==400
    assert send(c,a_zip,b_zip).status_code==200
    v=c.get('/api/home').json()['reviews'][0]
    assert v['media'] is None and set(v['coders'])=={'角色甲','UX-2'}
    local_video=add_video(c)
    assert c.get('/api/home').json()['reviews'][0]['media']==local_video.split('/')[-1]
    assert send(c,a_zip,b_zip).json()['items'][0]['id']==v['id']
    rid=send(a,b_zip).json()['items'][0]['id']
    assert len(a.get('/api/home').json()['reviews'])==1
    assert a.get("/api/findings?reviews=true").json()[0]["window"]==1
    assert a.get('/api/videos/'+first.split('/')[-1]).json()['marks'].keys()=={'角色甲'}
    assert set(a.get('/api/videos/'+rid).json()['marks'])=={'角色甲','UX-2'}
    assert a.put('/api/videos/'+rid+'/mark/0',json=empty()).status_code==404
    d=dict(rev=0,state='coded',labels=['revision'],outcome='pattern',note='checked')
    assert a.put(first+'/review/0',json=d).status_code==400
    endpoint='/api/videos/'+rid+'/review/0'
    assert a.put(endpoint,json=d).status_code==200
    assert a.put(endpoint,json=d).status_code==409
    assert a.put(endpoint,json=dict(d,rev=1,note='rechecked')).status_code==200
    lib=a.get('/api/library/export?reviews=true')
    r=readcsv(lib,'all_windows.csv')
    assert len(r)==4 and sorted(x['revision'] for x in r)==['','0','0','1']
    assert any(x['note']=="'=UNSURE" and x['end_ms']=='17000' for x in r)
    assert [x['latest'] for x in readcsv(lib,'all_review.csv')]==['0','1']
    assert len(readcsv(lib,'all_findings.csv'))==1
    assert send(c,lib).status_code==400
    assert not (tmp_path/'first'/'access.json').exists()
    solo=send(c,a_zip)
    assert solo.json()['items'][0]['coders']==['角色甲']


def test_mismatch_and_identity(tmp_path):
    a=client(tmp_path/'left','alpha')
    b=client(tmp_path/'right','beta')
    complete(a)
    complete(b)
    export=a.get('/api/library/export')
    assert b.post('/api/import',files={'packages':('bad.zip',b'no')}).status_code==400
    z=ZipFile(io.BytesIO(export.content))
    raw=json.loads(next(z.read(p) for p in z.namelist() if p.endswith('record.json')))
    for change in ('step','book','digest'):
        copy=json.loads(json.dumps(raw))
        if change=='step':
            copy['step']=10000
        elif change=='book':
            copy['book']['codes'][0]['def']='changed'
        else:
            copy['digest']='f'*64
        out=io.BytesIO()
        with ZipFile(out,'w') as w:
            w.writestr('record.json',json.dumps(copy))
        r=b.post('/api/import',files=[('packages',('one.zip',out.getvalue())),('packages',('two.zip',b.get('/api/library/export').content))])
        assert r.status_code==400
    assert b.get('/api/home').json()['reviews']==[]
    assert client(tmp_path/'left','<>').get('/api/home').status_code==400
    assert client(tmp_path/'left','alpha').get('/api/home').json()['videos'][0]['complete']==2
    assert client(tmp_path/'left','other').get('/api/home').json()['videos'][0]['complete']==0


def test_invalid_and_version(pair):
    a,b=pair
    url=add_video(a)
    book=a.get(url).json()['book']
    book['codes'].pop()
    assert a.put('/api/book',json=book).json()['version']==2
    assert a.put('/api/book',json=book).status_code==409
    assert len(b.get(url).json()['book']['codes'])==5
    for item in (empty(state='coded'),empty(labels=['revision']),empty(state='coded',labels=['not_in_book']),
                 empty(state='coded',findings=[dict(at=1300,kind='pattern',link='layout',text='unlinked')]),
                 empty(state='coded',findings=[dict(at=17000,kind='behaviour',link='',text='outside')])):
        assert a.put(url+'/mark/0',json=item).status_code==400
    assert a.put(url+'/mark/2',json=empty()).status_code==400
    assert a.put(url+'/mark/0',json=empty(done=False)).status_code==200
    assert a.get(url+'/export').status_code==400


def test_parallel_and_video(pair):
    a,b=pair
    url=add_video(a)
    with ThreadPoolExecutor(4) as pool:
        responses=list(pool.map(lambda c:c.put(url+'/mark/0',json=empty()).status_code,[a,b,a,b]))
    assert sorted(responses)==[200,200,409,409]
    r=b.get('/media/'+url.split('/')[-1],headers={'Range':'bytes=0-63'})
    assert r.status_code==206 and len(r.content)==64


def test_representative_tag_and_legacy_target(pair):
    a,b=pair
    url=add_video(a)
    example=dict(at=1215,kind='example',link='revision')
    examples=[example,dict(example,link='layout')]
    item=empty(state='coded',labels=['revision','layout'],findings=examples)
    for kind in ('pattern','behaviour'):
        bad=dict(example,kind=kind,link='revision' if kind=='pattern' else '')
        assert a.put(url+'/mark/0',json=dict(item,findings=[bad])).status_code==400
    assert a.put(url+'/mark/0',json=item).status_code==200
    assert a.put(url+'/mark/1',json=empty(state='target')).status_code==200
    assert b.get('/api/findings').json()==[]
    findings=readcsv(a.get(url+'/export'),'findings.csv')
    assert [(f['type'],f['behaviour'],f['at_ms'],f['evidence']) for f in findings]==[
        ('example','revision','1215',''),('example','layout','1215','')]
    windows=readcsv(a.get(url+'/export'),'windows.csv')
    assert windows[0]['layout']==windows[0]['revision']=='1'
    assert windows[1]['state']=='target' and windows[1]['revision']==''


def test_none_and_uncertain_exports(pair):
    a,_=pair
    url=add_video(a)
    row=empty(state='uncertain',labels=['layout'],findings=[dict(at=16200,kind='example',link='layout')])
    assert a.put(url+'/mark/0',json=empty()).status_code==200
    assert a.put(url+'/mark/1',json=row).status_code==200
    result=a.get('/api/library/export')
    no,maybe=readcsv(result,'all_windows.csv')
    assert (no['state'],no['layout'],no['revision'])==('none','0','0')
    assert (maybe['state'],maybe['labels'],maybe['layout'],maybe['revision'])==('uncertain','layout','','')
    rid=send(a,result).json()['items'][0]['id']
    original=a.get('/api/videos/'+rid).json()['marks']['A']['1']
    assert original['state']=='uncertain' and original['labels']==['layout']
    assert original['findings'][0]['kind']=='example'


def add_planned(c,code,delta=0,tag=b'local'):
    from plan import PLAN
    params=dict(title='Test source',duration=PLAN[code]['duration']+delta)
    params['token']=select_video(c,code+'.mp4',b'0000ftyp'+code.encode()+tag+bytes(64))
    return c.post('/api/plan/'+code,params=params)


def test_full_cut_list_and_rounds(tmp_path):
    from plan import PLAN
    c=client(tmp_path,'Coder01')
    assert add_planned(c,'07',-5000).status_code==400
    for key in PLAN:
        assert add_planned(c,key,475).status_code==200
    assert add_planned(c,'07').status_code==409
    videos=c.get('/api/home').json()['videos']
    assert len(videos)==36 and not any((tmp_path/'media').iterdir())
    for key in PLAN:
        before,centre,after=sorted([v for v in videos if v['plan']['code']==key],key=lambda v:v['start'])
        assert before['start']==0 and before['end']==centre['start']
        assert centre['end']==after['start'] and after['end']==PLAN[key]['duration']+475
        assert after['plan']['coder']==before['plan']['coder']==PLAN[key]['coder']
        assert centre['plan']['coder']==''
        assert before['file']==centre['file']==after['file']
    for subset in ('Subset A','Subset B'):
        clips=[v for v in videos if v['plan']['subset']==subset]
        assert len(clips)==6 and sum(v['n'] for v in clips)==560
    for who in ('Coder01','Coder02'):
        assert len([v for v in videos if v['plan']['coder']==who])==12
    clip=next(v for v in videos if v['plan']['subset']=='Subset A' and v['plan']['code']=='14')
    assert clip['start']==480000 and clip['end']==1080000
    assert c.put('/api/videos/'+clip['id']+'/mark/0',json=empty(done=False)).status_code==200
    book=c.get('/api/home').json()['book']
    book['codes'].pop()
    assert c.put('/api/book',json=book).status_code==200
    for v in c.get('/api/home').json()['videos']:
        assert v['version']==(1 if v['id']==clip['id'] else 2)


def test_set_review(tmp_path):
    a=client(tmp_path/'a','Coder01')
    b=client(tmp_path/'b','Coder02')
    c=client(tmp_path/'review','R')
    def submit(user,code,part):
        result=add_planned(user,code)
        assert result.status_code==200
        vid=result.json()['ids'][part]
        url='/api/videos/'+vid
        for idx in range(user.get(url).json()['n']):
            assert user.put(url+'/mark/'+str(idx),json=empty()).status_code==200
        return vid
    shared=submit(a,'B01',0)
    submit(b,'B01',0)
    solo_a=submit(a,'14',1)
    solo_b=submit(b,'21',1)
    one=a.get('/api/library/export?ids='+shared)
    assert len(readcsv(one,'all_windows.csv'))==16
    both=a.get('/api/library/export')
    assert len(readcsv(both,'all_windows.csv'))==48
    other=b.get('/api/library/export')
    assert send(c,one,b.get('/api/library/export?ids='+solo_b)).status_code==400
    assert send(c,both,other).status_code==200
    rows=c.get('/api/home').json()['reviews']
    assert len(rows)==3
    for row in rows:
        assert len(row['coders'])==(1 if row['plan']['subset']=='Remain' else 2)
    # Coding a shared section must not prevent importing a colleague's separate part.
    before_id=next(v['id'] for v in b.get('/api/home').json()['videos'] if v['plan']['code']=='B01' and v['plan']['part']==1)
    for i in range(4):
        assert b.put(f'/api/videos/{before_id}/mark/{i}',json=empty()).status_code==200
    assert send(a,b.get('/api/library/export?ids='+before_id)).status_code==200


def test_selection_is_local_and_scoped(tmp_path):
    a=client(tmp_path/'db','A')
    folder=tmp_path/'sources'
    inner=folder/'子目录'
    inner.mkdir(parents=True)
    content=b'0000ftyp'+bytes(96)
    source=inner/'07 example.MP4'
    source.write_bytes(content)
    outside=tmp_path/'outside.mp4'
    outside.write_bytes(content)
    (folder/'alias.mp4').symlink_to(outside)
    (folder/'secret.txt').write_bytes(content)
    (folder/'bad.mp4').write_bytes(bytes(100))
    (folder/'__MACOSX').mkdir()
    (folder/'__MACOSX'/'test.mp4').write_bytes(content)
    assert pick(a,None,'folder') is None
    with patch('backend.choose_path') as dialog:
        assert a.post('/api/pick/file',headers={'Origin':'https://example.org'}).status_code==403
        dialog.assert_not_called()
    result=pick(a,folder,'folder')
    assert str(tmp_path) not in json.dumps(result)
    assert [f['name'] for f in result['files']]==[source.name]
    token=result['files'][0]['token']
    assert a.get('/media/preview/'+token,headers={'Range':'bytes=0-7'}).content==content[:8]
    assert a.get('/media/preview/not-a-token').status_code==404
    params=dict(duration=1000,title='test',source='',version=1,start=0,end=1000,step=15000)
    assert a.post('/api/videos',params=dict(params,token=str(source))).status_code==404
    assert a.post('/api/videos',params=dict(params,token=token),headers={'X-Coder-ID':'B'}).status_code==404
    source.write_bytes(content+b'changed')
    assert a.post('/api/videos',params=dict(params,token=token)).status_code==404
    assert not any((a.data_dir/'media').iterdir())


def test_relink_after_restart_preserves_annotations(tmp_path):
    a=client(tmp_path,'A')
    url=complete(a)
    media='/media/'+url.split('/')[-1]
    snapshot=a.get(url).json()
    original=tmp_path/'test.mp4'
    renewed=client(tmp_path,'A')
    assert renewed.get(media).content==original.read_bytes()
    assert str(tmp_path) not in renewed.get('/api/home').text
    with ZipFile(io.BytesIO(renewed.get(url+'/export').content)) as archive:
        for entry in archive.namelist():
            assert str(tmp_path).encode() not in archive.read(entry)
    moved=original.rename(tmp_path/'new.mp4')
    original.write_bytes(moved.read_bytes()+b'other')
    assert renewed.get(media).status_code==404
    assert renewed.get('/api/home').json()['videos'][0]['missing']
    endpoint=media.replace('/media/','/api/relink/')
    def relink(path):
        return renewed.post(endpoint,params={'token':pick(renewed,path)['files'][0]['token']})
    assert relink(original).status_code==400
    assert renewed.get(media).status_code==404
    assert relink(moved).status_code==200
    assert renewed.get(media).content==moved.read_bytes()
    assert renewed.get(url).json()==snapshot
    assert not renewed.get('/api/home').json()['videos'][0]['missing']
    assert not any((tmp_path/'media').iterdir())


def test_legacy_media_still_plays(tmp_path):
    a=client(tmp_path,'A')
    url=complete(a)
    v=a.get(url).json()
    old=(tmp_path/'test.mp4').rename(tmp_path/'media'/v['file'])
    with sqlite3.connect(tmp_path/'coding.sqlite3') as con:
        con.execute('DROP TABLE local_media')
    renewed=client(tmp_path,'A')
    assert renewed.get('/media/'+v['id']).content==old.read_bytes()
    assert renewed.get(url).json()==v
