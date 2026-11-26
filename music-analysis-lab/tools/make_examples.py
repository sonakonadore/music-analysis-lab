"""Run from the project root with python -m tools.make_examples."""

from pathlib import Path

import soundfile as sf
from lab.synthesis import demo_mix
from scipy import signal

if __name__ == "__main__":
    dst = Path(__file__).resolve().parents[1] / "examples"
    dst.mkdir(exist_ok=True)
    mix = demo_mix()
    sf.write(dst / "Amber Circuit.wav", mix, 44100, subtype="PCM_16")
    dark = signal.sosfilt(
        signal.butter(4, 1400, fs=44100, output="sos"), mix[: 44100 * 12], axis=0
    )
    sf.write(
        dst / "Amber Circuit - Filtered.flac", dark * 0.65, 44100, subtype="PCM_16"
    )
