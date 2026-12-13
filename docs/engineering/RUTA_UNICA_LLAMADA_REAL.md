# RUTA ÚNICA — Llamada real Sarah (DAE, actualizada 13 dic 2026 14:05)

Copia en el repositorio de la referencia única (el original está en el Proyecto: `claude/RUTA_UNICA_LLAMADA_REAL_2026_12_13`). AE la lee aquí.

## BASE INNEGOCIABLE (CEO)
Superar a Praktika con una ecuación financiera viable y sostenible de práctica "ilimitada" para negocio. Toda decisión se mide en dos ejes: experiencia ≥ Praktika (latencia, cara viva HD, pronunciación, Willy intacto) y coste por minuto compatible con ilimitado. DAE decide; al CEO solo se le pide autorización de gasto.

## Puertas
- Latencia P50 ≤3 s / P95 ≤5 s desde fin real de voz. 8 s = techo de colgados.
- Economía ≤ $0,02/min (supuesto: ≈$20/mes, ≈1.000 min/mes). Hoy ≈ $0,11/min estimado.
- Cara: movimiento ≥95 % de fotogramas, 512 px fijo.
- Pronunciación: sin falsas confirmaciones; acústica en cada intento.

## Reparto
DAE: `app/**` y `gpu/**` (código de la llamada). AE: `tests/**`, `tools/**`, flujos de prueba. Un paso está HECHO solo con run en verde.

## Estado
| Id | Paso | Dueño | Estado |
|---|---|---|---|
| R1 | Persistencia módulo | DAE | HECHO 1961a4c |
| R2 | Persistencia conectada | DAE | HECHO bca4ae5 |
| R3 | Reloj Willy 8 s + escenarios | DAE+AE | HECHO f1319a9 / e311f92 |
| R4 | Llamada simulada 8 turnos | AE | HECHO 99ff5f6 (+ arnés DAE) |
| R5 | Chromium real | AE | HECHO 48f1ee9 · hallazgo abierto: un parón de 435 ms |
| R6 | Tiempos de Sol | AE | HECHO c6eac01 |
| R7 | Economía estimada | AE | HECHO 9e90f8b |
| R8 | Batería en vivo ×3 | AE/DAE | HECHO 49095715421 |
| R9a / R11a | Escucha viva GPU · 512 fijo (código) | DAE | HECHO c4bf2dd |
| R12 | Cara IMTalker en CPU | AE | GENERADO run 49106207908 (20 s en 21 min 25 s) · calidad visual pendiente de DAE |
| L2-1 | Sin espera fija de 350 ms | DAE | HECHO 397bd50 · en vivo: fin→Willy 1.134→744 ms, fin→audio 2.401→2.146 ms |
| L2-2 | Cierre de turno ≈0,7 s sin cortar pausas | DAE | PENDIENTE (requiere T2) |
| R10 | Acústica por intento | DAE | PENDIENTE |
| T1 | Latencia oficial P50/P95 en cada batería | AE | PENDIENTE |
| T2 | Escenario pausa_media_frase (0,7 s) | AE | PENDIENTE |
| T3 | Desglose de los 5.057 tokens de Willy y recortes sin perder inteligencia | AE | PENDIENTE |
| B1/E1 | Prototipo B (voz directa de Willy) + coste real | DAE | DESPUÉS (gasto autorizado <$1) |
| GPU | Sesión ≤90 min: cara real, latencia completa | CEO (una línea) | AL FINAL |

Eliminados: L1 (despacho directo por port), L3 (imposible con herramienta síncrona), búsqueda de otras caras (LAM: pesos CC BY-NC).
