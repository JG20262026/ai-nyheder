#!/bin/bash
# Dobbeltklik for at starte AI-nyhedsdashboardet. Luk vinduet for at stoppe.
cd "$(dirname "$0")"
PATH="/usr/local/bin:$PATH"; PATH="/opt/homebrew/bin:$PATH"   # Homebrew foran gammel Intel-node
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1   # nvm forrest
if ! command -v node >/dev/null; then echo "Node.js mangler. Installér fra https://nodejs.org (LTS) og prøv igen."; read -r; exit 1; fi
MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$MAJOR" -lt 18 ]; then echo "Node.js $MAJOR er for gammel. Version 18 eller nyere kræves."; read -r; exit 1; fi
( for i in $(seq 1 20); do curl -s -o /dev/null http://localhost:8787/ && { open "http://localhost:8787"; exit; }; sleep 0.5; done ) &
node server.js || { echo; echo "Tryk Enter for at lukke."; read -r; }
