# ECO-GPU-01 · 7 diciembre 2026

ESTADO: laboratorio preparado parcialmente; prueba GPU BLOQUEADA antes del alquiler. No es una videollamada funcional.

Ejecutado: `python -m unittest discover -s tests -v` (9 PASS), `python src/preflight.py` (salida 78 esperada), `python src/economics.py`.

El adaptador importa directamente el núcleo oficial FlashHead, mantiene contexto por sesión y entrega bloques de fotogramas. No utiliza Gradio como backend. El código CUDA NO ha sido ejecutado ni instalado en RTX4090; WebRTC aún no está implementado. Los MP4 previstos son grabaciones de evidencia por sesión continua, sin pista acústica, nunca respuesta por respuesta ni backend de reproducción. No demuestran lipsync audible.

## Reproducción pendiente

1. Preparar fuera del tiempo facturable el repositorio oficial fijado al commit 95eb6daa3fef29601cd72ac57b5dbc25dbc59f8b, sus pesos y dependencias oficiales. Consultar SETUP.md.
2. Verificar capacidad 4090, financiación autorizada y terminador externo durable. No basta cambiar campos JSON para afirmar garantía. El terminador debe sobrevivir al cierre de Work y del contenedor, tener comprobante de ejecución y plazo absoluto anterior al minuto 60. No está armado.
3. Guardar credencial RunPod solo como secreto de entorno del terminador. No introducirla en Git ni logs. No crear volúmenes persistentes.
4. Ejecutar `python src/benchmark.py --help` para argumentos. Añadir el directorio del modelo oficial a PYTHONPATH; entregar audio auténtico PCM16 mono 16kHz. El retrato auténtico se incluye con su hash, no se generó otra Sarah.
5. Conservar logs crudos, recuperar evidencia antes del límite y verificar DELETE del pod. Stop y salida de proceso no equivalen a terminación.

Los campos de config/preflight.json conservan el bloqueo real. No se incluye una configuración habilitada de ejemplo que pudiera confundirse con autorización de alquiler.
