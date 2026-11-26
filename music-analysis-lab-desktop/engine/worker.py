"""Private line-oriented pipe between the macOS process and the MIR engine."""
import base64
import json
from pathlib import Path
import sys

# Isolated Python (-I) excludes the entry script's directory from sys.path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from lab.analysis import Settings, analyze, db, decode
from lab.synthesis import experiment, wav_bytes


def execute(request):
    cfg = Settings(**request.get("settings", {}))
    action = request["action"]
    if action == "analyze":
        source = Path(request["path"])
        if source.stat().st_size > 128 * 1024**2:
            raise ValueError("음원 파일은 128 MiB까지 지원합니다.")
        return analyze(source.read_bytes(), request["name"], cfg)
    if action == "pcm":
        samples, meta = decode(Path(request["path"]).read_bytes())
        Path(request["destination"]).write_bytes(wav_bytes(samples, meta["source_rate"], "PCM_16"))
        return True
    if action != "experiment":
        raise ValueError("지원하지 않는 작업입니다.")
    params = request["parameters"]
    a, b = experiment(params, cfg.sample_rate)
    scale = min(1.0, .99 / max(1e-12, np.max(np.abs(a)), np.max(np.abs(b))))
    pair, detail = [], []
    for name, y in (("A · Original", a), ("B · Processed", b)):
        result = analyze(wav_bytes(y, cfg.sample_rate), name, cfg)
        audio = wav_bytes(y * scale, cfg.sample_rate, "PCM_16")
        pair.append({"result": result, "audio": base64.b64encode(audio).decode("ascii")})
        segment = y[:round(.025 * cfg.sample_rate)]
        detail.append({"t": (np.arange(len(segment)) * 1000 / cfg.sample_rate).tolist(), "x": segment.tolist()})
    return {"pair": pair, "detail": detail, "audition_gain_db": db(scale),
            "parameters": {**params, **request.get("settings", {})}}


if __name__ == "__main__":
    for line in sys.stdin.buffer:
        try:
            payload = {"result": execute(json.loads(line))}
        except Exception as exc:
            payload = {"error": str(exc)}
        print(json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")), flush=True)
