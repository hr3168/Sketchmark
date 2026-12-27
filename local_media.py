"""Pick a local source on the host. Only short-lived handles go to the page."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException


def choose_path(kind: str) -> Path | None:
    # A native dialog needs a desktop main thread, not an ASGI worker thread.
    if sys.platform == 'darwin':
        choice = ('choose folder with prompt "选择视频文件夹 / Select video folder"' if kind == 'folder'
                  else 'choose file with prompt "选择视频 / Select video"')
        script = f'''activate
try
    return POSIX path of ({choice})
on error number -128
    return ""
end try'''
        raw = subprocess.check_output(['/usr/bin/osascript', '-e', script], stderr=subprocess.PIPE)
        value = raw.decode('utf-8').removesuffix('\n')
    else:
        raw = subprocess.check_output([sys.executable, str(Path(__file__).resolve()), kind],
                                      stderr=subprocess.PIPE)
        value = json.loads(raw)
    return Path(value) if value else None


def _tk_dialog(kind: str):
    import tkinter as tk
    from tkinter import filedialog
    root = tk.Tk()
    root.withdraw()
    root.attributes('-topmost', True)
    try:
        if kind == 'folder':
            return filedialog.askdirectory(parent=root, title='选择视频文件夹 / Select video folder', mustexist=True)
        return filedialog.askopenfilename(parent=root, title='选择视频 / Select video',
                                          filetypes=[('Video', '*.mp4 *.m4v *.mov *.webm'), ('All', '*')])
    finally:
        root.destroy()


@dataclass(frozen=True)
class Source:
    path: Path
    size: int
    mtime_ns: int

    def available(self):
        try:
            stat = self.path.stat()
            return (stat.st_size == self.size and stat.st_mtime_ns == self.mtime_ns
                    and self.path.is_file() and self.path.resolve(strict=True) == self.path)
        except (OSError, RuntimeError):
            return False


def inspect_video(path: Path) -> Source | None:
    if path.suffix.lower() not in ('.mp4', '.m4v', '.webm', '.mov'):
        return None
    try:
        if not path.is_file() or path.resolve(strict=True) != path:
            return None
        stat = path.stat()
        with path.open('rb') as stream:
            head = stream.read(12)
        if len(head) == 12 and (head[:4] == bytes.fromhex('1a45dfa3')
                                or head[4:8] in (b'ftyp', b'moov', b'wide', b'mdat', b'free')):
            return Source(path, stat.st_size, stat.st_mtime_ns)
    except (OSError, RuntimeError):
        pass
    return None


class Selections:
    def __init__(self):
        self.dialog = threading.Lock()
        self.lock = threading.Lock()
        self.handles = {}

    def scan(self, selection, kind, role):
        root = selection.resolve(strict=True)
        zipped = False
        sources = []
        if kind == 'folder':
            for base, dirs, names in os.walk(root):
                dirs[:] = [d for d in dirs if not d.startswith('.') and d != '__MACOSX'
                           and not (Path(base)/d).is_symlink()]
                for name in names:
                    if name.startswith('.'):
                        continue
                    zipped |= name.lower().endswith('.zip')
                    if source := inspect_video(Path(base)/name):
                        sources.append(source)
                        if len(sources) > 4096:
                            raise HTTPException(400, '请选更小的视频文件夹。 / Select a smaller folder.')
        else:
            source = inspect_video(root)
            if not source:
                raise HTTPException(400, '请选择可读的 MP4、MOV 或 WebM。 / Choose a readable MP4, MOV or WebM.')
            sources.append(source)
        files = []
        with self.lock:
            now = time.monotonic()
            self.handles = {k:v for k,v in self.handles.items() if v[0] > now}
            for source in sources:
                token = uuid4().hex
                self.handles[token] = (now + 3600, role, source)
                files.append(dict(name=source.path.name, token=token, size=source.size))
            while len(self.handles) > 8192:
                del self.handles[next(iter(self.handles))]
        return dict(files=files, zipped=zipped and not files)

    def get(self, token, role=None):
        with self.lock:
            entry = self.handles.get(token)
        if not entry or entry[0] <= time.monotonic() or (role is not None and entry[1] != role):
            raise HTTPException(404, '请重新选择视频。 / Select the video again.')
        if not entry[2].available():
            raise HTTPException(404, '原片已移动或更改，请重新选择。 / Source changed. Select it again.')
        return entry[2]


if __name__ == '__main__':
    print(json.dumps(_tk_dialog(sys.argv[1])))
