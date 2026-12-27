#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [ -n "${PYTHON_BIN:-}" ]; then
    py="$PYTHON_BIN"
elif [ -x ".venv/bin/python" ]; then
    py=".venv/bin/python"
elif [ -x /opt/anaconda3/envs/sketch/bin/python ]; then
    py="/opt/anaconda3/envs/sketch/bin/python"
else
    py=python3
fi
if ! "$py" -c 'import sys; assert sys.version_info >= (3,11)' 2>/dev/null; then
    echo "Sketchmark needs Python 3.11 or later. See README.md."
    exit 1
fi
if ! "$py" -c 'import fastapi,uvicorn,python_multipart,pydantic; assert pydantic.VERSION.startswith("2.")' 2>/dev/null; then
    if [ ! -x .venv/bin/python ]; then "$py" -m venv .venv; fi
    py=.venv/bin/python
    "$py" -m pip install -r requirements.txt
fi
exec "$py" backend.py --open
