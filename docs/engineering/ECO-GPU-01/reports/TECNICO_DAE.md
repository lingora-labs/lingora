ASUNTO: ECO-GPU-01 · auditoría del núcleo y laboratorio persistente
FECHA: 7 de diciembre de 2026
ESTADO: PARCIAL · sin ejecución neuronal

1. HALLAZGO
El núcleo oficial mantiene latent_motion_frames entre llamadas generate. prepare_params codifica la referencia; se llama una vez por sesión. El adaptador preserva referencia y generador por sesión y comparte pesos con turnos GPU serializados. El aislamiento real de cachés internas VAE/modelo está pendiente de validación, no se garantiza por shallow copy. Tres sesiones lógicas no equivalen automáticamente a tres flujos de 25 FPS.

2. CAUSA RAÍZ DEL RECHAZO ANTERIOR
Según antecedentes aportados por Dirección, V1–V4 usaron la demo Gradio pública por respuesta: 9,56 s de audio, 24,95 s de generación, dos errores en cinco peticiones. Son antecedentes, no mediciones repetidas hoy. No se atribuyen al rendimiento intrínseco del modelo. Este laboratorio importa el núcleo, conserva fotogramas en memoria y excluye esa arquitectura.

3. IMPACTO Y MÉTODO
Configuración oficial: 512x512, 25 FPS objetivo, audio 16 kHz, contexto 8 s, 33 frames de trabajo. Lite deriva 9 frames de contexto y 24 nuevos: bloque de entrada habitual 0,96 s. Deben medirse por separado tiempo de preparación, primera compilación, cómputo caliente, bloque completo→fotogramas, primer sample→fotogramas, transporte y percepción. Una cifra publicada de 96 FPS no prueba latencia integral inferior a 1 s.

El benchmark A mide throughput sin pacing; B planifica tres sesiones simultáneas por turnos y registra retrasos; C mantiene una sesión 180 s alternando voz y silencio. El tiempo de codificación/exportación puede afectar FPS de pared y está incluido, no se disfraza como cómputo del modelo. El archivo de evidencia por sesión es vídeo sin audio: hará falta una captura audiovisual sincronizada adicional para certificar lipsync. Los resultados no existen aún.

4. RECOMENDACIÓN ARQUITECTÓNICA
Conservar GPT-6.1 Sol como única autoridad. ASR separado; texto de Sol hacia TTS incremental; PCM del Tutor bifurcado a animación y reloj acústico común; salida acústica única. Micrófono del alumno solo ASR/VAD, nunca motor facial. Cancelación por epoch con descarte de frames atrasados y contexto visual conservado. La cola acotada está probada en CPU; el transporte, barge-in físico y silencio expresivo no están implementados/observados de extremo a extremo. No hay videollamada entregable.

5. DEPENDENCIAS Y ECONOMÍA
Los escenarios CSV asumen tres sesiones sostenidas ya validadas, lo que NO ocurre todavía. Incluyen una hipótesis de disco $0,007/h y no incluyen voz, Sol, red, impuestos, tiempo ocioso de arranque ni operación. A $0,34/h y ocupación 100%, GPU sola equivale a $0,001889/min audiovisual; a 25%, $0,007556/min. A $0,89/h, incluso 100% da $0,004944/min solo GPU. El objetivo $0,00233/min completo no está demostrado. Las tarifas observadas no son facturas. Ver alternativas de voz.

Puerta de release: no aprobada. Enero de 2027: viabilidad todavía indeterminada, sin datos para compromiso comercial. Código de referencia Apache-2.0; verificar por separado pesos y dependencias antes de uso comercial.

SEMÁFORO: 🟡 laboratorio; pruebas A–F NO VALIDADO; SEEK no certificado.
Firmado: Ingeniería de Soporte — LINGORA
Para revisión de Directora de Arquitectura Externa
