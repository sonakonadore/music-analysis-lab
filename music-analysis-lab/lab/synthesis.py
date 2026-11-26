"""Offline oscillators, filters and an original, reproducible stereo demonstration."""

from io import BytesIO

import numpy as np
import soundfile as sf
from scipy import signal


def wav_bytes(y, sr, subtype="FLOAT"):
    out = BytesIO()
    sf.write(out, y, sr, format="WAV", subtype=subtype)
    return out.getvalue()


def oscillator(shape, frequency, amplitude, phase, duration, sr, seed):
    """Phase in degrees. Noise uses a fixed seed and bounded uniform samples."""
    params = [frequency, amplitude, phase, duration]
    if not np.isfinite(params).all() or not (
        10 <= frequency < sr / 2
        and 0 <= amplitude <= 1
        and -360 <= phase <= 360
        and 0.1 <= duration <= 10
    ):
        raise ValueError("신호 파라미터가 허용 범위를 벗어났습니다.")
    angle = 2 * np.pi * frequency * np.arange(round(sr * duration)) / sr + np.deg2rad(
        phase
    )
    if shape == "sine":
        y = np.sin(angle)
    elif shape == "square":
        y = signal.square(angle)
    elif shape in ("sawtooth", "triangle"):
        y = signal.sawtooth(angle, width=0.5 if shape == "triangle" else 1)
    elif shape == "noise":
        y = np.random.default_rng(seed).uniform(-1, 1, len(angle))
    else:
        raise ValueError("알 수 없는 파형입니다.")
    return (amplitude * y).astype("float32")


def experiment(p, sr):
    """Compare oscillator A with optional A+B → Butterworth SOS → linear gain."""

    def make(spec, seed):
        return oscillator(
            spec["shape"],
            float(spec["frequency"]),
            float(spec["amplitude"]),
            float(spec["phase"]),
            float(p["duration"]),
            sr,
            seed,
        )

    a = make(p["a"], 17)
    y = a + make(p["b"], 23) if p.get("mix") else a.copy()
    mode, cutoff, gain = p["filter"], float(p["cutoff"]), float(p["gain"])
    if mode not in ("off", "lowpass", "highpass") or not (
        0 < cutoff < sr / 2 and -48 <= gain <= 24
    ):
        raise ValueError("필터 또는 게인 설정을 확인하세요.")
    if mode != "off":
        sos = signal.butter(4, cutoff, fs=sr, btype=mode, output="sos")
        y = signal.sosfilt(sos, y)
    return a, (y * 10 ** (gain / 20)).astype("float32")


def demo_mix(sr=44100):
    """Eight bars of original synth, bass, hats and kick, composed at 120 BPM."""
    seconds = 16
    out = np.zeros((sr * seconds, 2))
    rng = np.random.default_rng(57)

    def voice(start, y, pan=0.5):
        pos = int(start * sr)
        y = y[: len(out) - pos]
        out[pos : pos + len(y)] += y[:, None] * np.sqrt([1 - pan, pan])

    for beat in range(32):
        t = np.arange(round(0.34 * sr)) / sr
        voice(
            beat * 0.5,
            0.63
            * np.exp(-15 * t)
            * np.sin(2 * np.pi * (47 * t + 2.1 * (1 - np.exp(-36 * t)))),
        )
        if beat % 2:
            sn = rng.normal(0, 1, len(t))
            voice(
                beat * 0.5,
                0.20 * np.exp(-23 * t) * signal.lfilter([1, -0.8], [1], sn),
                0.53,
            )
        for off in (0, 0.25):
            h = np.arange(int(0.095 * sr)) / sr
            voice(
                beat * 0.5 + off,
                (0.11 if off else 0.06) * rng.normal(size=len(h)) * np.exp(-48 * h),
                0.65,
            )
        chord = [
            (48, 52, 55, 59),
            (45, 48, 52, 55),
            (53, 57, 60, 64),
            (43, 47, 50, 55),
        ][beat // 8]
        bass = 440 * 2 ** ((chord[0] - 12 - 69) / 12)
        voice(beat * 0.5, 0.33 * np.sin(2 * np.pi * bass * t) * np.exp(-8 * t))
        for j, offset in enumerate((0.0, 0.375)):
            note = chord[(beat + j) % 4] + 12
            f = 440 * 2 ** ((note - 69) / 12)
            q = np.arange(round(0.48 * sr)) / sr
            env = (1 - np.exp(-140 * q)) * np.exp(-8 * q)
            osc = sum(np.sin(2 * np.pi * f * k * q) / (k**1.3) for k in range(1, 8))
            voice(beat * 0.5 + offset, 0.15 * osc * env, [0.25, 0.75][j])
    out[-(sr // 8) :] *= np.linspace(1, 0, sr // 8)[:, None]
    return out * (0.88 / np.max(np.abs(out)))
