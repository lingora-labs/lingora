# Preparación, todavía no validada en GPU

Fuente oficial: https://github.com/Soul-AILab/SoulX-FlashHead
Commit: 95eb6daa3fef29601cd72ac57b5dbc25dbc59f8b

La guía oficial requiere Python 3.10, PyTorch 2.7.1 / torchvision 0.22.1 con CUDA 12.8, requirements.txt, FlashAttention 2.8.0.post2 y sus pesos Lite/Wav2Vec. El template visible RunPod utiliza Torch 2.8: no asumir compatibilidad sin reconstruir y verificar dependencias. Preparar una imagen con antelación; no consumir el alquiler descargando a ciegas. No se ha publicado ni probado una imagen Docker en esta ejecución.

Los fragmentos en vendor-reference son referencia de auditoría, no un paquete ejecutable completo. Descargar el repositorio fijado y los pesos desde los enlaces de su README. Fijar también revisiones y hashes de pesos antes de certificar reproducibilidad total; esa descarga permanece pendiente.

Requisitos adicionales del laboratorio: ffmpeg y NumPy. No necesita Gradio. Verificar licencias de pesos, Wav2Vec y componentes además del Apache-2.0 del código FlashHead. No se certifica licencia comercial integral.

src/reaper.py es un cliente de terminación preparado y probado con API falsa en unit tests. No es un servicio externo desplegado. No garantiza por sí solo el límite de facturación. Incluso un reaper externo requiere verificar disponibilidad y reserva para latencia de borrado; no alquilar hasta demostrar el corte.
