# Voz: investigación oficial al 7 diciembre 2026

No se contrataron servicios ni se midieron latencias o calidad de estas alternativas. Todas preservan Sol: ASR entrega texto y TTS recibe únicamente respuesta de Sol. La interrupción necesita VAD, cancelación y limpieza de colas del producto.

| Componente | Coste publicado / medición | Idiomas y transmisión | Licencia y límites |
|---|---|---|---|
| Groq Whisper large-v3-turbo (ASR) | $0,04/h audio = $0,000667/min; mínimo 10 s facturados por petición | Multilingüe; API de archivos; no asumir ASR WebSocket incremental | Servicio sujeto a términos Groq, no descargar su plataforma; fraccionar en turnos cortos aumenta coste efectivo |
| Groq Whisper large-v3 (ASR alternativa) | $0,111/h = $0,00185/min; mismo mínimo | Multilingüe y traducción; API de archivos; VAD externo | Documentación oficial ofrece mayor precisión relativa; no medida en LINGORA |
| Kokoro-82M (TTS local) | Sin tarifa del autor por minuto; CPU/GPU/operación NO MEDIDOS | Generación por segmentos; inglés y español disponibles en proyecto; no asumir audio token a token | Pesos Apache-2.0; revisar dependencias y voz concreta. No afirmar voz equivalente a Sarah o Anam |
| Qwen3-TTS (TTS local alternativa) | Sin tarifa de API impuesta por ejecutar pesos; infraestructura NO MEDIDA | Proyecto declara generación streaming expresiva y soporte multilingüe | Repositorio Apache-2.0; fijar modelo/pesos y verificar licencia concreta. Capacidad/VRAM compartida con FlashHead no probada |

Opción económica a evaluar primero: Turbo + Kokoro; comparar después Turbo + Qwen3-TTS. La segunda puede competir por VRAM y reducir concurrencia facial: no suponer que cabe gratis en la misma 4090. Naturalidad, expresividad y latencia física de ambas permanecen NO VALIDADAS. No se incorpora ningún proveedor a LINGORA en este expediente.

Fuentes primarias consultadas:
- https://console.groq.com/docs/speech-to-text
- https://huggingface.co/hexgrad/Kokoro-82M
- https://github.com/hexgrad/kokoro
- https://github.com/QwenLM/Qwen3-TTS

La guía de precios OpenAI también se consultó, pero la extracción obtenida no confirmó precio numérico de las variantes mini de voz: se omiten cifras en vez de reutilizar precios de memoria.
