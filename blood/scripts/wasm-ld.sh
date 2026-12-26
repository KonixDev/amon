#!/usr/bin/env bash
# El puente (`amon.web`) se resuelve en el navegador. La opción va acá y no en `package.blood`, porque ahí también
# le llega al enlazador nativo, que no la conoce, y rompe `blood test`.
exec "${AMON_WASM_LD:-wasm-ld}" --allow-undefined "$@"
