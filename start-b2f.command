#!/bin/zsh
# Double-click in Finder to (re)start the B2F site: it stops any copy already running, then starts a fresh one.
# Keep the window it opens; closing it stops the site.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
[ -f ~/.zprofile ] && source ~/.zprofile 2>/dev/null
[ -f ~/.nvm/nvm.sh ] && source ~/.nvm/nvm.sh 2>/dev/null
if ! command -v node >/dev/null; then echo "Node isn't found. Start the site from Terminal with: node server.mjs"; read -k1; exit 1; fi
old=$(lsof -ti :8787)
if [ -n "$old" ]; then echo "Stopping the server that was running…"; kill -9 $old 2>/dev/null; sleep 1; fi
echo "Starting the B2F site on http://localhost:8787 …"
node server.mjs
