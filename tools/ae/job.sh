#!/usr/bin/env bash
# AE: comprobación de acceso solicitada por DAE; sin proveedores, GPU ni secretos.
set -euo pipefail
printf 'AE_REPOSITORY_CHECK_BEGIN 2026-12-13\n'
printf 'COMMIT '; git rev-parse HEAD
python3 tools/ae/repository-access.py check
printf 'AE_REPOSITORY_CHECK_PASS\n'
