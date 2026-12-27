"""Sketchmark — local video coding and offline review."""
from __future__ import annotations

import argparse
import csv
import io
import json
import os
import hashlib
import re
import unicodedata
from urllib.parse import unquote
import sqlite3
import subprocess
import threading
import webbrowser
import zipfile
import zlib
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

from local_media import Selections, Source, choose_path
from plan import PLAN, TOLERANCE, STEP, cuts, verify_link

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.concurrency import run_in_threadpool

ROOT = Path(__file__).resolve().parent
MAX_PACKAGE = 64 * 1024**2


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))


def check(ok, message, status=400):
    if not ok:
        raise HTTPException(status, message)


class Model(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Code(Model):
    id: str = Field(pattern=r'^[a-z][a-z_0-9]{0,39}$')
    name: str = Field(min_length=1, max_length=100)
    zh: str = Field(max_length=100)
    cn: str = Field(max_length=1500)
    description: str = Field(alias='def', max_length=1500)
    patterns: str = Field(max_length=5000)
    source: str = Field(max_length=1000)


class Book(Model):
    version: int
    codes: list[Code] = Field(min_length=1, max_length=30)


class Finding(Model):
    kind: Literal['pattern', 'behaviour', 'example']
    link: str = Field(max_length=40)
    at: int = Field(ge=0)
    text: str = Field(default='', max_length=2000)


class Selection(Model):
    rev: int = Field(ge=0)
    labels: list[str] = Field(max_length=30)
    state: Literal['coded', 'none', 'target', 'gap', 'uncertain']
    note: str = Field(max_length=5000)


class Annotation(Selection):
    findings: list[Finding] = Field(max_length=100)
    done: bool


class Decision(Selection):
    outcome: Literal['keep', 'pattern', 'behaviour', 'refine', 'exclude', 'pending']


def validate(item, v, codes, idx):
    valid = {c['id'] for c in codes}
    selected = set(item.labels)
    check(len(item.labels) == len(selected) and selected <= valid, 'Unknown or duplicate behaviour')
    check(0 <= idx < v['n'], 'Invalid window')
    if isinstance(item, Annotation):
        for f in item.findings:
            check(f.kind == 'example' or f.text, 'Describe the new pattern or behaviour')
            check(v['start'] + idx*v['step'] <= f.at <= min(v['end'], v['start']+(idx+1)*v['step']),
                  'Time outside the selected window')
            if f.kind in ('pattern', 'example'):
                check(f.link in selected, 'Select the associated behaviour')
            else:
                check(not f.link, 'New behaviours have no parent code')
        check(item.state not in ('none', 'gap', 'target') or not item.findings, 'Conflicting observations')
        if item.done and item.state == 'coded':
            check(item.labels or item.findings, 'Select a behaviour or a window status')
    else:
        check(item.note, 'Document the joint decision')
        check(item.state != 'coded' or selected or item.outcome in ('behaviour', 'pending'), 'Missing selection')
    check(item.state not in ('gap', 'none', 'target') or not selected, 'Conflicting selections')


def create_app(data: Path):
    data.mkdir(parents=True, exist_ok=True, mode=0o700)
    (data/'media').mkdir(exist_ok=True)
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    selections = Selections()
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=['127.0.0.1', 'localhost', 'testserver'])

    @contextmanager
    def db(write=False):
        conn = sqlite3.connect(data/'coding.sqlite3', timeout=8)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                conn.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
                yield conn
        finally:
            conn.close()

    with db(True) as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS books(version INTEGER PRIMARY KEY, codes TEXT, created TEXT);
        CREATE TABLE IF NOT EXISTS videos(id TEXT PRIMARY KEY, title TEXT, source TEXT, file TEXT,
            duration INT, start INT, end INT, step INT, n INT, version INT, created TEXT, owner TEXT);
        CREATE TABLE IF NOT EXISTS marks(video TEXT, role TEXT, idx INT, body TEXT, done INT, rev INT,
            updated TEXT, PRIMARY KEY(video,role,idx));
        CREATE TABLE IF NOT EXISTS local_media(file TEXT PRIMARY KEY, path TEXT NOT NULL,
            size INTEGER NOT NULL, mtime_ns INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS media_hashes(video TEXT PRIMARY KEY, digest TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS plan_links(video TEXT PRIMARY KEY, code TEXT, part INT, metadata TEXT,
            UNIQUE(code,part));
        CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, owner TEXT, created TEXT, snapshot TEXT);
        CREATE TABLE IF NOT EXISTS decisions(video TEXT, idx INT, rev INT, body TEXT, role TEXT,
            updated TEXT, PRIMARY KEY(video,idx,rev));
        """)
        con.execute('INSERT OR IGNORE INTO books VALUES(1,?,?)', ((ROOT/'codebook.json').read_text(encoding='utf-8'), now()))
        # Earlier releases seeded a reserved ID. User videos always use UUIDs.
        con.execute("DELETE FROM videos WHERE id='practice'")

        # Older local libraries have random video IDs but no fingerprints.
        for row in con.execute("SELECT id,file FROM videos WHERE id NOT IN (SELECT video FROM media_hashes)"):
            media = data/'media'/row['file']
            if media.is_file():
                with media.open('rb') as fp:
                    digest = hashlib.file_digest(fp, 'sha256').hexdigest()
                con.execute('INSERT INTO media_hashes VALUES(?,?)', (row['id'], digest))

    def coder(x_coder_id: Annotated[str, Header()] = ''):
        return coder_id(unquote(x_coder_id))

    def video(con, vid):
        row = con.execute('SELECT * FROM videos WHERE id=?', (vid,)).fetchone()
        check(row, 'Unknown video', 404)
        return dict(row)

    def book(con, version=None):
        row = con.execute('SELECT * FROM books WHERE version=?', (version,)).fetchone() if version else \
            con.execute('SELECT * FROM books ORDER BY version DESC LIMIT 1').fetchone()
        check(row, 'Unknown codebook', 404)
        return dict(version=row['version'], codes=json.loads(row['codes']))

    def media_path(con, key):
        row = con.execute('SELECT path,size,mtime_ns FROM local_media WHERE file=?', (key,)).fetchone()
        if row:
            source = Source(Path(row['path']), row['size'], row['mtime_ns'])
            return source.path if source.available() else None
        # Retain compatibility with media saved by older releases.
        original = data/'media'/key
        return original if original.is_file() else None

    def details(con, vid, role, history=False):
        if vid.startswith('r_'):
            row = con.execute('SELECT snapshot FROM reviews WHERE id=? AND owner=?', (vid, role)).fetchone()
            check(row, 'Unknown review', 404)
            v = json.loads(row[0])
            matches = con.execute('SELECT id,file FROM videos JOIN media_hashes ON id=video WHERE digest=?',
                                  (v['digest'],))
            match = next((r['id'] for r in matches if media_path(con, r['file'])), None)
            v.update(id=vid, review=True, media=match, decisions={})
            log = []
            for row in con.execute('SELECT * FROM decisions WHERE video=? ORDER BY idx,rev', (vid,)):
                entry = dict(json.loads(row['body']), rev=row['rev'], by=row['role'], updated=row['updated'])
                v['decisions'][row['idx']] = entry
                if history:
                    log.append(dict(entry, idx=row['idx']))
            if history:
                v['history'] = log
            return v
        v = video(con, vid)
        link = con.execute('SELECT metadata FROM plan_links WHERE video=?',(vid,)).fetchone()
        if link:
            v['plan'] = json.loads(link[0])
        v['book'] = book(con, v['version'])
        fingerprint = con.execute('SELECT digest FROM media_hashes WHERE video=?', (vid,)).fetchone()
        v.update(review=False, decisions={}, marks={role:{}}, digest=fingerprint[0] if fingerprint else '')
        for row in con.execute('SELECT * FROM marks WHERE video=? AND role=? ORDER BY idx', (vid,role)):
            v['marks'][role][row['idx']] = dict(json.loads(row['body']),rev=row['rev'],updated=row['updated'])
        return v

    @app.middleware('http')
    async def headers(request, call_next):
        if request.headers.get('sec-fetch-site') == 'cross-site' and request.url.path.startswith(('/api/','/media/')):
            return Response(status_code=403)
        response = await call_next(request)
        response.headers.update({
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Cross-Origin-Resource-Policy': 'same-origin',
            'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
        })
        return response

    @app.get('/api/home')
    def home(role=Depends(coder)):
        with db() as con:
            videos = []
            links = {r['video']:json.loads(r['metadata']) for r in con.execute('SELECT * FROM plan_links')}
            for row in con.execute("SELECT * FROM videos ORDER BY rowid DESC"):
                v = dict(row)
                v['missing'] = media_path(con, v['file']) is None
                if v['id'] in links:
                    v['plan'] = links[v['id']]
                v['complete'] = con.execute('SELECT count(*) FROM marks WHERE video=? AND role=? AND done=1',
                                            (v['id'],role)).fetchone()[0]
                videos.append(v)
            reviews = []
            for r in con.execute('SELECT id FROM reviews WHERE owner=? ORDER BY rowid DESC', (role,)):
                item = details(con,r['id'],role)
                reviews.append({k:item[k] for k in ('id','title','source','start','end','step','n','version','media')} |
                               dict(coders=list(item['marks']),review=True,plan=item.get('plan'),
                                    complete=sum(d['outcome']!='pending' for d in item['decisions'].values())))
            return dict(role=role, videos=videos, reviews=reviews, book=book(con), plan=PLAN, tolerance=TOLERANCE)

    @app.put('/api/book')
    def save_book(item: Book, role=Depends(coder)):
        codes = item.model_dump(by_alias=True)['codes']
        check(len({c['id'] for c in codes}) == len(codes) == len({c['name'].casefold() for c in codes}),
              'Duplicate code or name')
        protected = {'video_id','title','book_version','window','start_ms','end_ms','coder','done',
                     'submitted_utc','state','labels','note','updated_utc'}
        check(not protected.intersection(c['id'] for c in codes), 'Reserved code ID')
        check(all(c['def'] or c['cn'] for c in codes), 'Each behaviour needs a definition')
        with db(True) as con:
            check(book(con)['version'] == item.version, 'Codebook changed. Reload.', 409)
            con.execute('INSERT INTO books VALUES(?,?,?)', (item.version+1, dump(codes), now()))
            # Round B and Remain can be imported before the codebook is revised.
            con.execute("""UPDATE videos SET version=? WHERE id IN (SELECT video FROM plan_links)
                           AND NOT EXISTS(SELECT 1 FROM marks WHERE video=videos.id)""",(item.version+1,))
            return book(con)

    @app.post('/api/pick/{kind}')
    def pick(kind: Literal['file','folder'], request: Request, role=Depends(coder)):
        origin = request.headers.get('origin')
        check(not origin or origin == f"{request.url.scheme}://{request.headers['host']}", 'Invalid origin', 403)
        check(selections.dialog.acquire(blocking=False), '请先关闭选择窗口。 / Close the open picker first.', 423)
        try:
            try:
                path = choose_path(kind)
            except (OSError, subprocess.SubprocessError, ValueError) as exc:
                raise HTTPException(503, '无法打开本机选择框，请检查桌面环境。 / Cannot open local picker. See README.') from exc
            if path is None:
                return None
            try:
                return selections.scan(path, kind, role)
            except (OSError, RuntimeError) as exc:
                raise HTTPException(400, '无法读取，请检查文件权限。 / Check file permissions.') from exc
        finally:
            selections.dialog.release()

    def playback(file):
        check(file, 'Missing media file', 404)
        return FileResponse(file, media_type='video/webm' if file.suffix.lower() == '.webm' else 'video/mp4')

    @app.get('/media/preview/{token}')
    def preview(token: str):
        return playback(selections.get(token).path)

    @app.get('/media/{vid}')
    def stream(vid: str):
        with db() as con:
            return playback(media_path(con, video(con, vid)['file']))

    def identify(token, role):
        source = selections.get(token, role)
        try:
            with source.path.open('rb') as fp:
                digest = hashlib.file_digest(fp, 'sha256').hexdigest()
        except OSError as exc:
            raise HTTPException(400, '无法读取原片。 / Cannot read source.') from exc
        check(source.available(), '原片已更改，请重新选择。 / Source changed. Select it again.')
        return source, digest

    def save_location(con, key, source):
        con.execute('INSERT OR REPLACE INTO local_media VALUES(?,?,?,?)',
                    (key,str(source.path),source.size,source.mtime_ns))

    @app.post('/api/relink/{vid}')
    def relink(vid: str, token: str, role=Depends(coder)):
        original, digest = identify(token, role)
        with db(True) as con:
            v = video(con, vid)
            match = con.execute('SELECT digest FROM media_hashes WHERE video=?', (vid,)).fetchone()
            check(match and match[0] == digest, '与原片不一致，请选择同一文件。 / Select the same original video.')
            save_location(con, v['file'], original)
        return dict(id=vid)

    @app.post('/api/videos')
    def add_video(token: str, title: str, source: str, duration: int, start: int, end: int,
                  step: int, version: int, role=Depends(coder)):
        check(0 < len(title.strip()) <= 140 and len(source) <= 500, 'Invalid video title or source')
        check(0 <= start < end <= duration <= 86400000 and step in (5000, 10000, 15000, 20000, 30000, 60000),
              'Invalid time range')
        return link_video(token, title, duration, version, role, [(start,end,step,source,None)])

    @app.post('/api/plan/{code}')
    def import_plan(code: str, token: str, duration: int, title: str, role=Depends(coder)):
        check(code in PLAN and 0 < len(title.strip()) <= 112,'Invalid plan or title')
        try:
            segments = [(c['start'],c['end'],STEP,code,c) for c in cuts(code,duration)]
        except ValueError as exc:
            raise HTTPException(400,str(exc)) from exc
        return link_video(token, title, duration, None, role, segments)

    def link_video(token, title, duration, version, role, segments):
        original, digest = identify(token, role)
        file_key = uuid4().hex
        ids = []
        with db(True) as con:
            version = book(con,version)['version']
            if segments[0][-1]:
                code = segments[0][-1]['code']
                check(not con.execute('SELECT 1 FROM plan_links WHERE code=?',(code,)).fetchone(),
                      '该编号已添加。 / Already imported.',409)
                check(not con.execute("""SELECT 1 FROM plan_links p JOIN media_hashes m ON m.video=p.video
                                          WHERE m.digest=?""",(digest,)).fetchone(),
                      '同一文件已对应另一编号。 / This file is already assigned to a different ID.')
            save_location(con, file_key, original)
            for start,end,step,source,link in segments:
                key = uuid4().hex
                name = title.strip()
                if link:
                    part = f" {link['part']}/2" if link['part'] else ''
                    name = f"{link['subset']}{part} · {link['code']}  {name}"
                    con.execute('INSERT INTO plan_links VALUES(?,?,?,?)',
                                (key,link['code'],link['part'],dump(link)))
                n = (end-start+step-1)//step
                con.execute('INSERT INTO media_hashes VALUES(?,?)', (key,digest))
                con.execute('INSERT INTO videos VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                            (key,name,source.strip(),file_key,duration,start,end,step,n,version,now(),role))
                ids.append(key)
        return dict(id=ids[0],ids=ids)

    @app.get('/api/videos/{vid}')
    def get(vid: str, role=Depends(coder)):
        with db() as con:
            return details(con, vid, role)

    @app.put('/api/videos/{vid}/mark/{idx}')
    def mark(vid: str, idx: int, item: Annotation, role=Depends(coder)):
        with db(True) as con:
            v = video(con, vid)
            validate(item, v, book(con, v['version'])['codes'], idx)
            row = con.execute('SELECT rev FROM marks WHERE video=? AND role=? AND idx=?',
                              (vid, role, idx)).fetchone()
            check(item.rev == (row[0] if row else 0), 'This window changed in another tab. Reload.', 409)
            con.execute('INSERT OR REPLACE INTO marks VALUES(?,?,?,?,?,?,?)',
                        (vid, role, idx, dump(item.model_dump(exclude={'rev'})), item.done, item.rev+1, now()))
            return dict(rev=item.rev+1)

    @app.put('/api/videos/{vid}/review/{idx}')
    def review(vid: str, idx: int, item: Decision, role=Depends(coder)):
        with db(True) as con:
            check(vid.startswith('r_'), 'Open an imported review first')
            v = details(con,vid,role)
            validate(item, v, v['book']['codes'], idx)
            rev = con.execute('SELECT coalesce(max(rev),0) FROM decisions WHERE video=? AND idx=?',
                              (vid, idx)).fetchone()[0]
            check(rev == item.rev, 'Another decision was saved. Reload before editing.', 409)
            entry = item.model_dump(exclude={'rev'})
            stamp = now()
            con.execute('INSERT INTO decisions VALUES(?,?,?,?,?,?)', (vid, idx, rev+1, dump(entry), role, stamp))
            return dict(entry, rev=rev+1, by=role, updated=stamp)

    @app.get('/api/videos/{vid}/export')
    def export(vid: str, role=Depends(coder)):
        with db() as con:
            v = details(con, vid, role, True)
        check(v['review'] or complete(v,role), 'Finish all windows first')
        return Response(bundle(v), media_type='application/zip')

    def corpus(role, reviews=False, ids=None):
        with db() as con:
            rows = con.execute('SELECT id FROM reviews WHERE owner=? ORDER BY rowid', (role,)) if reviews else con.execute(
                "SELECT id FROM videos ORDER BY rowid")
            selected = set(ids.split(',')) if ids is not None else None
            return [details(con, row[0], role, True) for row in rows if selected is None or row[0] in selected]

    @app.get('/api/findings')
    def findings(reviews: bool=False, ids: str|None=None, role=Depends(coder)):
        result = []
        for v in corpus(role,reviews,ids):
            names = {c['id']: c['name'] for c in v['book']['codes']}
            for r, rows in v['marks'].items():
                for i, m in rows.items():
                    for f in m['findings']:
                        decision = v['decisions'].get(i, {})
                        result.append(dict(**f, video=v['id'], title=v['title'], version=v['version'],
                                           window=int(i)+1, role=r, label=names.get(f['link'], ''),
                                           outcome=decision.get('outcome'), reason=decision.get('note')))
        return result

    @app.get('/api/library/export')
    def export_library(reviews: bool=False, ids: str|None=None, role=Depends(coder)):
        records = [v for v in corpus(role,reviews,ids) if reviews or complete(v,role)]
        check(records, 'No completed videos to export')
        return Response(combine(records), media_type='application/zip')

    @app.post('/api/import')
    async def import_files(request: Request, role=Depends(coder)):
        check(0 < int(request.headers.get('content-length',0)) <= 2*MAX_PACKAGE+4096, 'ZIP too large',413)
        async with request.form(max_files=2, max_fields=0) as form:
            files = form.getlist('packages')
            check(1 <= len(files) <= 2, 'Select one or two Sketchmark ZIPs')
            packages = [await run_in_threadpool(read_package, file.file) for file in files]
        return await run_in_threadpool(import_reviews,packages,role)

    def import_reviews(packages, role):
        # One ZIP compares with the reviewer's completed local annotations when available.
        # Two ZIPs compare their original snapshots. Never put peer rows in the local marks table.
        first = packages[0]
        if len(packages)==2:
            second = packages[1]
            # Only independently assigned Remain segments may be present on one side alone.
            extra = [p[k] for p,q in ((first,second),(second,first)) for k in p.keys()-q.keys()]
            check(all(r.get('plan',{}).get('subset')=='Remain' for r in extra)
                  and len({(r['plan']['code'],r['plan']['part']) for r in extra})==len(extra),
                  '两份文件的视频或时间窗口不一致。 / Video or window mismatch.')
            check(first_coder(first)!=first_coder(packages[1]), '两份文件的 Coder ID 相同。 / Duplicate Coder ID.')
        created = []
        with db(True) as con:
            for key, record in (first if len(packages)==1 else second | first).items():
                digest,start,end,step = key
                peer = next(iter(record['marks']))
                other = None
                if len(packages)==2:
                    other = second.get(key) if key in first else None
                elif peer!=role:
                    rows = con.execute("""
                        SELECT v.id FROM videos v JOIN media_hashes m ON v.id=m.video
                        WHERE m.digest=? AND v.start=? AND v.end=? AND v.step=? ORDER BY v.rowid DESC
                    """, (digest,start,end,step))
                    matches = [details(con,row['id'],role) for row in rows]
                    done = [v for v in matches if complete(v,role) and v['book']['codes']==record['book']['codes']]
                    check(len(done)<=1, '有多份本机记录可匹配，请直接选择两份 ZIP。 / Select two ZIPs to disambiguate.')
                    if done:
                        other = done[0]
                    else:
                        if 'plan' in record:
                            started = con.execute("""SELECT 1 FROM marks a JOIN plan_links p ON a.video=p.video
                                WHERE p.code=? AND p.part=? AND a.role=? LIMIT 1""",
                                (record['plan']['code'],record['plan']['part'],role)).fetchone()
                        else:
                            started = con.execute("""SELECT 1 FROM marks a JOIN media_hashes m ON a.video=m.video
                                WHERE m.digest=? AND a.role=? LIMIT 1""", (digest,role)).fetchone()
                        check(not started, '本机标注未完成或窗口、手册不匹配，请核对后再导入。 / Incomplete or incompatible local coding.')
                if other:
                    if record.get('plan') and other.get('plan'):
                        check(record['plan']==other['plan'], '任务编号或片段不一致。 / Plan mismatch.')
                    elif other.get('plan'):
                        record['plan'] = other['plan']
                    check(record['book']['codes']==other['book']['codes'], '两份编码手册不一致。 / Different codebooks.')
                    check(next(iter(other['marks']))!=peer, 'Duplicate Coder ID')
                    record['marks'].update(other['marks'])
                canonical = json.dumps(record,sort_keys=True,ensure_ascii=False,default=str)
                rid = 'r_'+hashlib.sha256((role+'|'+canonical).encode()).hexdigest()[:32]
                con.execute('INSERT OR IGNORE INTO reviews VALUES(?,?,?,?)', (rid,role,now(),dump(record)))
                created.append(dict(id=rid, coders=list(record['marks'])))
        return dict(items=created)

    app.mount('/', StaticFiles(directory=ROOT/'site', html=True), name='site')
    return app


def coder_id(value):
    value = unicodedata.normalize('NFC',value.strip())
    check(re.fullmatch(r'[\w][\w.-]{0,39}', value) and value not in ('constructor','__proto__','prototype'),
          'Coder ID 请用 1–40 位文字、数字、点、短横线或下划线。 / Invalid Coder ID.')
    return value


def complete(v,role):
    rows = v['marks'][role]
    return len(rows)==v['n'] and all(row['done'] for row in rows.values())


class SourceMark(Annotation):
    updated: str = Field(max_length=64)


class Clip(Model):
    title: str = Field(min_length=1,max_length=140)
    source: str = Field(max_length=500)
    digest: str = Field(pattern='^[a-f0-9]{64}$')
    duration: int = Field(gt=0,le=86400000)
    start: int = Field(ge=0)
    end: int
    step: int
    n: int
    book: Book


def first_coder(package):
    first_clip = next(iter(package.values()))
    return next(iter(first_clip['marks']))


def read_package(file):
    """Read only JSON entries in memory. Reject bad batches before any DB writes."""
    results = {}
    try:
        with zipfile.ZipFile(file) as archive:
            entries = [f for f in archive.infolist() if f.filename=='record.json' or
                       re.fullmatch('[0-9a-f]{32}/record.json', f.filename)]
            check(0<len(entries)<=500 and sum(f.file_size for f in entries)<=MAX_PACKAGE,
                  '请选标注 ZIP，最多 500 段、64 MB。 / Select a coding ZIP.')
            for entry in entries:
                raw = json.loads(archive.read(entry))
                check(raw['format']=='sketchmark-2' and not raw.get('review'), '请选择原始标注导出。 / Use a coding export.')
                clip = Clip.model_validate({k:raw[k] for k in Clip.model_fields})
                v = clip.model_dump(by_alias=True)
                check(clip.start<clip.end<=clip.duration and clip.step in (5000,10000,15000,20000,30000,60000)
                      and clip.n==(clip.end-clip.start+clip.step-1)//clip.step, 'Invalid segment')
                if raw.get('plan') is not None:
                    v['plan'] = verify_link(v,raw['plan'])
                codes = v['book']['codes']
                check(len({c['id'] for c in codes})==len(codes), 'Duplicate labels')
                check(len(raw['marks'])==1,'Expected one coder')
                role, rows = next(iter(raw['marks'].items()))
                check(coder_id(role)==role and (not results or first_coder(results)==role),'Inconsistent Coder ID')
                check(len(rows)==clip.n,'Incomplete video')
                v.update(version=clip.book.version,marks={role:{}})
                for i in range(clip.n):
                    m = SourceMark.model_validate(rows[str(i)])
                    check(m.done,'Incomplete window')
                    validate(m,v,codes,i)
                    v['marks'][role][str(i)] = m.model_dump()
                key = (clip.digest,clip.start,clip.end,clip.step)
                check(key not in results,'同一视频和时间范围重复，请使用单视频导出。 / Duplicate clip.')
                results[key] = v
    except (zipfile.BadZipFile,ValidationError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,
            IndexError,RecursionError,OverflowError,EOFError,zlib.error) as exc:
        raise HTTPException(400,'无法读取，请使用新版 Sketchmark 标注 ZIP。 / Invalid coding ZIP.') from exc
    return results


def bundle(v):
    """Full matrix including unfinished windows. Blank fields mean unobserved, not absence."""
    out = io.BytesIO()
    v = dict(v, format='sketchmark-2')
    for field in ('file','owner','media'):
        v.pop(field,None)
    ids = [c['id'] for c in v['book']['codes']]
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        def table(filename, header, rows):
            stream = io.StringIO(newline='')
            writer = csv.writer(stream)
            writer.writerow(header)
            for row in rows:
                writer.writerow(["'"+val if isinstance(val, str) and val.lstrip().startswith(('=', '+', '-', '@'))
                                 else val for val in row])
            archive.writestr(filename, stream.getvalue().encode('utf-8-sig'))

        def base(i):
            start = v['start'] + i*v['step']
            return [v['id'], v['title'], v['version'], i+1, start, min(start+v['step'], v['end'])]

        def flags(row, valid):
            return [int(x in row['labels']) if valid else '' for x in ids]

        common = ['video_id', 'title', 'book_version', 'window', 'start_ms', 'end_ms']
        marks, finds = [], []
        for role, rows in v['marks'].items():
            for i in range(v['n']):
                m = rows.get(i, rows.get(str(i), {}))
                valid = m.get('done') and m['state'] in ('coded', 'none')
                marks.append(base(i)+[role, int(m.get('done', False)),
                                      m.get('state', ''), *flags(m, valid), '|'.join(m.get('labels', [])),
                                      m.get('note', ''), m.get('updated', '')])
                for f in m.get('findings', []):
                    finds.append(base(i)+[role, int(m['done']), f['at'], f['kind'], f['link'], f['text']])
        table('windows.csv', common+['coder','done','state',*ids,'labels','note','updated_utc'], marks)
        table('findings.csv', common+['coder','done','at_ms','type','behaviour','evidence'], finds)
        table('codebook.csv', ['id','name','zh','def','cn','patterns','source'],
              [[c[k] for k in ('id','name','zh','def','cn','patterns','source')] for c in v['book']['codes']])
        if 'history' in v:
            table('review.csv', common+['rev','latest','by','outcome','state','labels','reason','updated_utc'],
                  [base(d['idx'])+[d['rev'],int(v['decisions'][d['idx']]['rev']==d['rev']), d['by'],
                   d['outcome'],d['state'],'|'.join(d['labels']),d['note'],d['updated']] for d in v['history']])
        archive.writestr('record.json', json.dumps(v, ensure_ascii=False, indent=2))
    return out.getvalue()


def combine(videos):
    """Preserve per-video snapshots and merge CSV columns by code id across versions."""
    output = io.BytesIO()
    tables = {}
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as out:
        for v in videos:
            with zipfile.ZipFile(io.BytesIO(bundle(v))) as part:
                for file in part.namelist():
                    raw = part.read(file)
                    out.writestr(v['id']+'/'+file, raw)
                    if not file.endswith('.csv') or file == 'codebook.csv':
                        continue
                    reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig'), newline=''))
                    fields, rows = tables.setdefault(file, ([], []))
                    fields.extend(k for k in reader.fieldnames if k not in fields)
                    rows.extend(reader)
        for file, (fields, rows) in tables.items():
            stream = io.StringIO(newline='')
            writer = csv.DictWriter(stream, fieldnames=fields)
            writer.writeheader()
            writer.writerows(rows)
            out.writestr('all_'+file, stream.getvalue().encode('utf-8-sig'))
    return output.getvalue()


def launch():
    import uvicorn
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8772)
    parser.add_argument('--open', action='store_true')
    parser.add_argument('--data', type=Path, default=ROOT/'Data')
    args = parser.parse_args()
    os.umask(0o077)
    app = create_app(args.data)
    local = f'http://127.0.0.1:{args.port}'
    print(f'Sketchmark    {local}    •    Ctrl+C to stop', flush=True)
    config = uvicorn.Config(app, host='127.0.0.1', port=args.port, access_log=False)
    sock = config.bind_socket()
    if args.open:
        threading.Timer(1, lambda: webbrowser.open(local+'/')).start()
    try:
        uvicorn.Server(config).run(sockets=[sock])
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    launch()
