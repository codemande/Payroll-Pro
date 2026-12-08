#!/usr/bin/env bash
# One-off cleanup. Run from the repo root:   bash cleanup-unused.sh
# It deletes files that nothing uses (checked: not imported anywhere, and the production
# build output is byte-identical with and without them), then deletes itself.
# Review with `git status` afterwards and commit yourself.
set -e
cd "$(dirname "$0")"

rm -v client/README.md                       # empty file
rm -v client/src/styles/actions.css          # never imported
rm -v client/src/styles/deductions.css       # never imported
rm -v client/src/styles/positions.css        # never imported

# Optional, not deleted by default (no code uses them, but check your Vercel/Render settings first):
#   package.json, package-lock.json, node_modules/   at the repo root (stray installs of react-query, cookie-parser, react-router-dom)
#   client/public/payroll-logo.svg, client/public/payroll-logo-transparent.svg   (unused logo variants)

rm -- "$0"
echo "Done."
