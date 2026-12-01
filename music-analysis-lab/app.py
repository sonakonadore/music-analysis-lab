"""Loopback-only application. Uploaded recordings exist only during their requests."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.environ.setdefault("NUMBA_CACHE_DIR", str(ROOT / ".cache" / "numba"))
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("VECLIB_MAXIMUM_THREADS", "1")

import argparse
import base64

import numpy as np
import plotly
from flask import Flask, jsonify, render_template, request, send_file
from lab.analysis import Settings, analyze, db, decode
from lab.synthesis import experiment, wav_bytes

app = Flask(__name__)
app.config.update(
    MAX_CONTENT_LENGTH=128 * 1024 * 1024,
    TRUSTED_HOSTS=["127.0.0.1", "localhost", "[::1]"],
)
app.json.sort_keys = False
EXAMPLES = ["Amber Circuit.wav", "Amber Circuit - Filtered.flac"]


@app.after_request
def local_headers(response):
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self' 'unsafe-eval'; "
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; "
        "connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'"
    )
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/plotly.js")
def plotly_js():
    return send_file(
        Path(plotly.__file__).parent / "package_data" / "plotly.min.js", max_age=86400
    )


@app.get("/example/<int:index>")
def example(index):
    if index >= len(EXAMPLES):
        return jsonify(error="예제 파일을 찾을 수 없습니다."), 404
    return send_file(ROOT / "examples" / EXAMPLES[index])


def settings(form):
    return Settings(
        int(form.get("sample_rate", Settings.sample_rate)),
        int(form.get("n_fft", 2048)),
        int(form.get("hop_length", 512)),
        form.get("normalize") in ("true", True),
        str(form.get("meter", "auto")),
        float(form["pulse_bpm"]) if form.get("pulse_bpm") not in (None, "") else None,
        float(form["downbeat"]) if form.get("downbeat") not in (None, "") else None,
    )


@app.post("/api/analyze")
def analyze_upload():
    upload = request.files.get("audio")
    if not upload:
        raise ValueError("분석할 파일을 선택하세요.")
    return jsonify(
        analyze(upload.read(), Path(upload.filename).name, settings(request.form))
    )


@app.post("/api/playback")
def playback_wav():
    from io import BytesIO

    samples, meta = decode(request.files["audio"].read())
    return send_file(
        BytesIO(wav_bytes(samples, meta["source_rate"], "PCM_16")), mimetype="audio/wav"
    )


@app.post("/api/experiment")
def run_experiment():
    p = request.get_json()
    cfg = settings(p)
    a, b = experiment(p, cfg.sample_rate)
    # Common audition gain preserves the A/B level difference and prevents PCM clipping.
    scale = min(
        1.0, 0.99 / max(1e-12, float(np.max(np.abs(a))), float(np.max(np.abs(b))))
    )
    pair = []
    for name, y in (("A · Original", a), ("B · Processed", b)):
        raw = wav_bytes(y, cfg.sample_rate)
        result = analyze(raw, name, cfg)
        listen = wav_bytes(y * scale, cfg.sample_rate, "PCM_16")
        pair.append({"result": result, "audio": base64.b64encode(listen).decode()})
    # Export a short sample-accurate view alongside the file-length min/max envelopes.
    n = round(0.025 * cfg.sample_rate)
    detail = [
        {"t": (np.arange(n) * 1000 / cfg.sample_rate).tolist(), "x": y[:n].tolist()}
        for y in (a, b)
    ]
    return jsonify(pair=pair, detail=detail, audition_gain_db=db(scale), parameters=p)


@app.errorhandler(ValueError)
@app.errorhandler(KeyError)
@app.errorhandler(TypeError)
def invalid(exc):
    return jsonify(error=str(exc)), 400


@app.errorhandler(413)
def too_large(exc):
    return jsonify(error="파일 요청은 128 MiB까지 지원합니다."), 413


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    app.run(
        host="127.0.0.1", port=parser.parse_args().port, debug=False, threaded=False
    )
