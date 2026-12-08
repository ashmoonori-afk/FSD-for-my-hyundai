#!/bin/sh
# Regenerate the numbers and plot data, then compile paper/paper.tex to paper/legacy-reality-view.pdf.
# Needs Node.js 22+ and tectonic (https://tectonic-typesetting.github.io; brew install tectonic).
set -eu
cd "$(dirname "$0")/.."
node tools/figures.mjs
cd paper
mkdir -p build
tectonic --keep-logs --outdir build paper.tex
mv build/paper.pdf legacy-reality-view.pdf
echo "built paper/legacy-reality-view.pdf"
