#!/usr/bin/env bash
# Puts Otto on your desktop in a separate test copy of OpenPets. Your own pets and settings stay untouched.
#   models/robot/try.sh           start
#   models/robot/try.sh rebuild   make the model again first (needs Blender; set BLENDER to its path)
#   models/robot/try.sh stop      close the test copy
set -euo pipefail
cd "$(dirname "$0")/../.."
out="$PWD/local/robot"

if [[ "${1:-}" == stop ]]; then
  exec node scripts/capture.mjs stop
fi

if [[ "${1:-}" == rebuild || ! -f "$out/robot.glb" ]]; then
  mkdir -p "$out"
  (cd models/robot && "${BLENDER:-blender}" -b --python-exit-code 1 -P build.py -- "$out/robot.glb")
  rm -rf "$out/pet"
fi
if [[ ! -f "$out/pet/pet.json" ]]; then
  apps/desktop/node_modules/.bin/electron models/robot/package/main.mjs "$out/robot.glb" "$out/pet"
fi

node scripts/capture.mjs stop >/dev/null 2>&1 || true
node scripts/capture.mjs start --plugins openpets.virtual-pet,openpets.focus-buddy
node scripts/capture.mjs control-center pets
node scripts/capture.mjs pet install "$out/pet"
node scripts/capture.mjs pet watch-cursor on
echo "Otto is on your desktop. Close with: models/robot/try.sh stop"
