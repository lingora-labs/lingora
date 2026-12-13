# AE: acceso operativo a GitHub

Fecha de comprobación: 2026-12-13. Alcance: ramas `ae/7-7-sarah-p-gate-offline` y `ae/7-7-sol-6-1-evaluation-gemini-native-lab`.

## Solución utilizada

El DNS directo del ejecutor Work falla. Git HTTPS funciona heredando el proxy autorizado que suministra el entorno. No se cambian DNS, certificados, restricciones de red ni ajustes globales de Git. El script normaliza únicamente mayúsculas/minúsculas de variables de proxy ya existentes; nunca las imprime.

Lectura/clonación e instalación se hacen en el terminal; escritura autenticada mediante el conector GitHub existente. No se exportan tokens al shell, no se crean PAT ni se amplían permisos. El repositorio aparece público en la API; no se cambió su visibilidad. La clonación pública no demuestra autenticación de escritura. Esta última se verifica creando un commit por el conector y leyéndolo después desde Git.

## Operación exacta en próximas sesiones

1. Recuperar este archivo y `tools/ae/repository-access.py` mediante `github.fetch_file` usando una rama autorizada. Guardar el script localmente como `repository-access.py`.
2. Ejecutar `python3 repository-access.py check`. Un DNS directo fallido no es fallo integral si `https_git` es true.
3. Clonar: `python3 repository-access.py clone --branch ae/7-7-sarah-p-gate-offline --destination lingora-ae`. Para Gemini cambiar solo el valor de `--branch` por la otra rama autorizada.
4. En el clon ejecutar `npm install --ignore-scripts --no-audit --no-fund --package-lock=false`.
5. Ejecutar `python3 -m unittest discover -s tools/ae -p 'test_*.py' -v`, `node tests/sarah-p-gate-offline.test.mjs` y `node tests/eco-cache.test.mjs`. Son pruebas offline, no certificación de producto.
6. Para un cambio de texto, usar `github.fetch_file` y su SHA antes de `github.update_file`; para un fichero nuevo usar `github.create_file`. Indicar siempre la rama autorizada; nunca omitir `branch` ni escribir en main. Para varios ficheros usar create_tree + create_commit + update_ref con expected_sha y force=false. Volver a leer HEAD antes de publicar para no sobrescribir cambios concurrentes.
7. `git fetch origin` recupera el commit publicado por el conector. No usar `git push` sin credenciales válidas: esta solución no instala autenticación CLI de escritura.
8. Publicar un cambio real en `tools/ae/` de la rama offline dispara el workflow `AE repository access probe`. Para repetir solo la prueba usar un identificador nuevo en `tools/ae/access-probe.txt`. No disparar workflows GPU, proveedores ni live. No trasladar el workflow a main.
9. Localizar el run con `github.fetch_commit_workflow_runs`, `event=push`, SHA del commit; consultar jobs/logs y `github.fetch_workflow_run_artifacts`.
10. Descargar con `github.download_workflow_artifact`. Su URL firmada es temporal: pasarla internamente al descargador sin publicarla ni guardarla en Git. Verificar el SHA-256 ofrecido por GitHub con `python3 repository-access.py artifact /tmp/ae-access.zip --sha256 DIGEST`. Procesar ZIP/binarios en el ejecutor.

El artefacto también contiene `lingora.bundle`: tras validar el ZIP puede extraerse únicamente ese fichero y ejecutar `git clone /tmp/lingora.bundle lingora-ae`. Permite disponer del historial y archivos sin conexión GitHub directa, pero NO instala dependencias ni otorga acceso de escritura. Es un respaldo de transporte, no una reparación del DNS.

## Límites y persistencia

Los scripts y estas instrucciones persisten en Git, no las credenciales, los node_modules ni el sistema de red de una sesión. La solución funcionó en Work con su proxy existente y conector autorizado. En AE debe ejecutarse el mismo check: si su entorno no proporciona transporte HTTPS permitido, no queda reparado por este trabajo. En ese caso AE puede usar el conector para archivos/commits/Actions y descargar el bundle, pero las pruebas locales y npm requieren conectividad o dependencias preparadas. No inventar proxies, desactivar TLS, copiar tokens de Work o afirmar equivalencia entre entornos.

Se usa únicamente ubuntu-latest estándar y artefactos pequeños con retención de un día. No GPU, modelos, nuevos servicios de pago ni cambios de plan. El repositorio fue observado público; los runners estándar públicos no consumen minutos facturables. Si la visibilidad cambia, comprobar cuota antes de nuevas ejecuciones.
