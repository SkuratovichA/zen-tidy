#!/bin/sh
# Packs extension/ together with zen-tidy.uc.js into dist/zen-tidy.xpi.
set -eu
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist/xpi
cp extension/* zen-tidy.uc.js dist/xpi/
(cd dist/xpi && zip -q -X -r ../zen-tidy.xpi .)
rm -rf dist/xpi
echo "dist/zen-tidy.xpi"
