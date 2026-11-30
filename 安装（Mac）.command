#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then echo "Need Node.js: https://nodejs.org"; open https://nodejs.org/; exit 1; fi
node install.mjs
