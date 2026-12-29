"""Transcripción local de un MP3 normalizado por Coco. Sin archivos temporales."""
import io
import json
import math
import re
import sys

from faster_whisper import WhisperModel


def recognize():
    audio = sys.stdin.buffer.read(12 * 1024 * 1024 + 1)
    if not audio or len(audio) > 12 * 1024 * 1024:
        return {"speech": "failed"}
    # El modelo ya está instalado en la Mac y se monta solo para lectura.
    model = WhisperModel("/opt/voz", device="cpu", compute_type="int8",
                         local_files_only=True, cpu_threads=2, num_workers=1)
    segments, info = model.transcribe(
        io.BytesIO(audio), language="es", task="transcribe", beam_size=5,
        initial_prompt="Conversación en español de Argentina. Coco, Club, socios, turnos, pedidos, variedades y REPROCANN.",
        condition_on_previous_text=False, temperature=0.0, vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
    )
    if info.duration_after_vad < 0.25:
        return {"speech": "unclear"}
    words = []
    uncertain = False
    for part in segments:
        text = part.text.strip()
        if not text:
            continue
        words.append(text)
        if (not math.isfinite(part.avg_logprob) or part.avg_logprob < -0.92
                or part.no_speech_prob > 0.62 or part.compression_ratio > 2.4):
            uncertain = True
    text = re.sub(r"\s+", " ", " ".join(words)).strip()
    if not re.search(r"\w", text) or uncertain or len(text) > 8000:
        return {"speech": "unclear"}
    return {"speech": "ready", "transcript": text}


try:
    sys.stdout.write(json.dumps(recognize(), ensure_ascii=False))
except Exception:
    # Nunca registrar texto, datos de entrada ni detalles del decodificador.
    sys.exit(1)
