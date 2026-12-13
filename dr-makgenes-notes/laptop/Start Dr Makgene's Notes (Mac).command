#!/bin/bash
# Dr Makgene's Notes: serves the app on this Mac at http://localhost:4173
cd "$(dirname "$0")/app" || exit 1
URL="http://localhost:4173/"
if curl -s -o /dev/null "$URL"; then
  echo "Already running."; open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL"; exit 0
fi
if ! command -v python3 >/dev/null; then
  echo "This Mac needs python3 (it offers to install it the first time you run python3 in Terminal)."; read -r; exit 1
fi
(sleep 1; open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL") &
echo "Dr Makgene's Notes is running at $URL. Keep this window open while you consult."
python3 -m http.server 4173 --bind 127.0.0.1
