#!/bin/bash
cd "$(dirname "$0")"
PORT=8765
echo "Serving Epson T3 Horizontal Paint Lab at http://127.0.0.1:$PORT"
(sleep 1 && open "http://127.0.0.1:$PORT/") &
python3 -m http.server "$PORT" --bind 127.0.0.1
