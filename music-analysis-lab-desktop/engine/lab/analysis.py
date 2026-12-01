"""Frame-wise MIR measurements. No UI state, file writes or network access."""

import itertools
from dataclasses import asdict, dataclass
from hashlib import sha256
from io import BytesIO
from math import gcd

import librosa
import numpy as np
import soundfile as sf
from scipy import signal

from .harmony import METERS, PITCHES, analyze_keys, key_estimate, key_grid

MAX_SECONDS = 600


@dataclass(frozen=True)
class Settings:
    sample_rate: int = 48000
    n_fft: int = 2048
    hop_length: int = 512
    normalize: bool = False

    meter: str = "auto"
    pulse_bpm: float | None = None
    downbeat: float | None = None

    def __post_init__(self):
        if self.meter != "auto" and self.meter not in METERS:
            raise ValueError("지원하는 박자표를 선택하세요.")
        if self.pulse_bpm is not None and not 20 <= self.pulse_bpm <= 400:
            raise ValueError("기준 BPM은 20~400 사이여야 합니다.")
        if self.downbeat is not None and not 0 <= self.downbeat < MAX_SECONDS:
            raise ValueError("첫 마디 시작 시간을 확인하세요.")
        if self.sample_rate not in (22050, 44100, 48000) or self.n_fft not in (
            1024,
            2048,
            4096,
        ):
            raise ValueError("지원하는 샘플레이트와 FFT 크기를 선택하세요.")
        if self.hop_length not in (256, 512, 1024) or self.hop_length > self.n_fft:
            raise ValueError("지원하는 Hop length를 선택하세요.")


def decode(data):
    """Check decoded dimensions before allocating. Preserve source metadata."""
    try:
        with sf.SoundFile(BytesIO(data)) as f:
            if not (
                0 < f.frames <= f.samplerate * MAX_SECONDS
                and 1 <= f.channels <= 16
                and f.frames * f.channels <= 60_000_000
            ):
                raise ValueError(
                    "파일당 최대 10분, 16채널, 채널 합계 6천만 샘플까지 지원합니다."
                )
            meta = {
                "source_rate": f.samplerate,
                "channels": f.channels,
                "duration": f.frames / f.samplerate,
                "source_frames": f.frames,
                "format": f.format,
                "subtype": f.subtype,
            }
            samples = f.read(dtype="float32", always_2d=True)
    except (sf.LibsndfileError, RuntimeError) as exc:
        raise ValueError(
            "음원을 해독할 수 없습니다. 정상적인 WAV, FLAC 또는 MP3 파일을 선택하세요."
        ) from exc
    if samples.size == 0 or not np.isfinite(samples).all():
        raise ValueError("유효한 오디오 샘플이 없습니다.")
    if samples.shape[0] != meta["source_frames"]:
        raise ValueError(
            "파일의 실제 길이가 헤더와 다릅니다. 음원을 다시 내보내 주세요."
        )
    return samples, meta


def prepare(samples, source_rate, cfg):
    """Resample the original channels and use one file-wide gain to preserve their balance."""
    y = samples
    if source_rate != cfg.sample_rate:
        divisor = gcd(source_rate, cfg.sample_rate)
        y = signal.resample_poly(
            y, cfg.sample_rate // divisor, source_rate // divisor, axis=0
        )
    peak = float(max(-np.min(y), np.max(y)))
    if not np.isfinite(peak) or peak > 100:
        raise ValueError(
            "분석 범위를 벗어나는 진폭입니다. 유한한 오디오 레벨로 다시 내보내 주세요."
        )
    gain = 10 ** (-1 / 20) / peak if cfg.normalize and peak > 0 else 1.0
    if gain != 1:
        y *= gain
    return y, float(gain)


def db(value):
    """Absolute dB relative to digital amplitude 1. Zero has no finite dB value."""
    return float(20 * np.log10(value)) if value > 0 else None


def values(a, digits=6):
    a = np.asarray(a, dtype="float64")
    return np.round(a, digits).tolist()


def pulse_candidates(strength, frame_rate):
    """Find distinct recurring rates in the whole-track onset envelope, independent of the beat tracker."""
    if len(strength) < 8 * frame_rate or not np.any(strength):
        return []
    n_fft = 1 << int(np.ceil(np.log2(max(len(strength) * 4, 65536))))
    hz, power = signal.periodogram(strength, fs=frame_rate, window="hann", nfft=n_fft)
    bpm = hz * 60
    band = (bpm >= 45) & (bpm <= 240)
    # Ignore broad, weak peaks and multiple bins describing the same rhythm.
    floor = max(1e-20, 10 * np.median(power[band]), .16 * np.max(power[band]))
    peaks = signal.find_peaks(power, height=floor)[0]
    peaks = peaks[band[peaks]]
    result = []
    for index in peaks[np.argsort(-power[peaks])]:
        rate = float(bpm[index])
        if all(abs(rate - other) > max(2., .035 * other) for other in result):
            result.append(rate)
        if len(result) == 2:
            break
    return result


def select_tempo(tracked, rates, strength, frame_rate):
    """Refine a matching beat period; require recurring octave evidence before withholding a conflicting pulse."""
    if not rates:
        return tracked, False
    nearest = min(rates, key=lambda rate: abs(rate - tracked))
    if abs(nearest / tracked - 1) <= .025:
        return nearest, False
    if len(rates) == 2 and abs(max(rates) / min(rates) - 2) < .05:
        windows = np.array_split(strength, 3)
        votes = sum(any(abs(local / target - 1) < .025
                        for local in pulse_candidates(window, frame_rate) for target in rates)
                    for window in windows)
        if votes >= 2:
            return None, True
    return tracked, False


def waveform(y, sr):
    """Min/max envelope keeps isolated peaks even when the overview is reduced."""
    step = max(1, int(np.ceil(len(y) / 1800)))
    starts = np.arange(0, len(y), step)
    return {
        "t": values(starts / sr),
        "low": values(np.minimum.reduceat(y, starts)),
        "high": values(np.maximum.reduceat(y, starts)),
        "samples_per_bin": step,
    }


def analyze(data, name, cfg=Settings()):
    samples, meta = decode(data)
    y, gain = prepare(samples, meta["source_rate"], cfg)
    del samples
    sr, n, hop = cfg.sample_rate, cfg.n_fft, cfg.hop_length
    duration = meta["duration"]
    # Center each FFT on t*hop, zero-pad edges. Process blocks to bound FFT memory.
    count = len(y) // hop + 1
    freq = np.fft.rfftfreq(n, 1 / sr)
    window = signal.windows.hann(n, sym=False)
    fft_scale = np.full(len(freq), 2.0 / window.sum(), dtype="float32")
    fft_scale[[0, -1]] /= 2
    mel_bank = librosa.filters.mel(sr=sr, n_fft=n, n_mels=64)
    chroma_bank = librosa.filters.chroma(sr=sr, n_fft=n, tuning=0)
    cols = {
        k: np.zeros(count)
        for k in ("rms", "peak", "zcr", "centroid", "bandwidth", "rolloff")
    }
    mel = np.zeros((64, count), dtype="float32")
    chroma = np.zeros((12, count), dtype="float32")
    channel_count = y.shape[1]
    labels = (
        ["Mono"]
        if channel_count == 1
        else ["L", "R"]
        if channel_count == 2
        else [f"Ch {i + 1}" for i in range(channel_count)]
    )
    # Reduce each channel independently. Only a block of FFT frames is held at once.
    stride = max(1, int(np.ceil(count / 360)))
    edges = np.unique(np.r_[0, 1, np.geomspace(2, len(freq), 152).round().astype(int)])
    row_counts = np.diff(edges)
    starts = np.arange(0, count, stride)
    divisor = np.minimum(stride, count - starts)
    t = np.arange(count) * hop / sr
    band_edges = [0, 60, 250, 2000, 6000, sr / 2 + 1]
    heat = np.zeros((len(row_counts), len(starts)))
    spectrum_sum = np.zeros(len(freq))
    energy_bands = np.zeros(len(band_edges) - 1)
    channels = []
    total_ms = 0.0
    peak = 0.0
    # The common descriptors use RMS magnitude across channels. Phase differences
    # do not erase energy from the shared chroma or onset envelope.
    sum_freq_power = np.zeros((len(freq), min(count, 256)), dtype="float32")
    per_channel = [
        {
            "rms": np.zeros(count),
            "peak": np.zeros(count),
            "amp": np.zeros(len(freq)),
            "heat": np.zeros_like(heat),
            "mel": np.zeros((64, len(starts))),
            "power": np.zeros(len(freq)),
        }
        for _ in labels
    ]
    for start in range(0, count, 256):
        end = min(count, start + 256)
        ix = slice(start, end)
        bins = np.arange(start, end) // stride
        shared = sum_freq_power[:, : end - start]
        shared.fill(0)
        # Pad only this block, including its overlap with adjacent frames.
        left = start * hop - n // 2
        right = (end - 1) * hop + n // 2
        block = np.pad(
            y[max(0, left) : min(len(y), right)],
            ((max(0, -left), max(0, right - len(y))), (0, 0)),
        )
        for index, entry in enumerate(per_channel):
            part = np.lib.stride_tricks.sliding_window_view(block[:, index], n)[::hop]
            rms_block = np.sqrt(np.mean(np.square(part, dtype="float64"), axis=1))
            peak_block = np.max(np.abs(part), axis=1)
            entry["rms"][ix], entry["peak"][ix] = rms_block, peak_block
            cols["rms"][ix] += rms_block**2 / channel_count
            cols["peak"][ix] = np.maximum(cols["peak"][ix], peak_block)
            cols["zcr"][ix] += (
                np.mean(np.signbit(part[:, 1:]) != np.signbit(part[:, :-1]), axis=1)
                / channel_count
            )
            mag = np.abs(np.fft.rfft(part * window, axis=1)).T.astype("float32")
            shared += mag**2 / channel_count
            amp = mag * fft_scale[:, None]
            power = amp**2
            entry["amp"] += amp.sum(axis=1, dtype="float64")
            entry["power"] += power.sum(axis=1, dtype="float64")
            rows = np.add.reduceat(power, edges[:-1], axis=0) / row_counts[:, None]
            np.add.at(entry["heat"].T, bins, rows.T)
            channel_mel = mel_bank @ power
            np.add.at(entry["mel"].T, bins, channel_mel.T)
            mel[:, ix] += channel_mel / channel_count
        chroma[:, ix] = chroma_bank @ (shared * fft_scale[:, None] ** 2)
        mag = np.sqrt(shared)
        weights = mag / np.maximum(mag.sum(axis=0), 1e-30)
        centroid = freq @ weights
        cols["centroid"][ix] = centroid
        cols["bandwidth"][ix] = np.sqrt(
            np.sum(weights * (freq[:, None] - centroid) ** 2, axis=0)
        )
        cols["rolloff"][ix] = freq[
            np.argmax(np.cumsum(weights, axis=0) >= 0.85, axis=0)
        ]
    cols["rms"] = np.sqrt(cols["rms"])
    for index, (label, entry) in enumerate(zip(labels, per_channel)):
        signal_channel = y[:, index]
        mean_square = float(
            np.einsum("i,i->", signal_channel, signal_channel, dtype=np.float64)
            / len(y)
        )
        channel_peak = float(max(-signal_channel.min(), signal_channel.max()))
        amplitude = entry["amp"] / count
        power_bands = np.array(
            [
                entry["power"][(freq >= lo) & (freq < hi)].sum()
                for lo, hi in itertools.pairwise(band_edges)
            ]
        )
        heat += entry["heat"] / channel_count
        spectrum_sum += amplitude / channel_count
        energy_bands += power_bands
        total_ms += mean_square / channel_count
        peak = max(peak, channel_peak)
        channels.append(
            {
                "label": label,
                "rms_dbfs": db(np.sqrt(mean_square)),
                "peak_dbfs": db(channel_peak),
                "frames": {
                    "rms": values(entry["rms"], 12),
                    "peak": values(entry["peak"], 12),
                },
                "amplitude": values(amplitude, 10),
                "wave": waveform(signal_channel, sr),
                "bands": values(100 * power_bands / max(1e-30, power_bands.sum())),
                "heat_db": values(
                    10 * np.log10(np.maximum(entry["heat"] / divisor, 1e-12)), 2
                ),
                "mel_db": values(
                    10 * np.log10(np.maximum(entry["mel"] / divisor, 1e-12)), 2
                ),
            }
        )
    heat /= divisor
    chroma_sum = chroma.sum(axis=1, dtype="float64")
    pitch = chroma_sum / max(1e-30, chroma_sum.sum())
    # Log-mel spectral flux, peak picking and dynamic-programming beat tracking.
    mel_db = 10 * np.log10(np.maximum(mel, 1e-12))
    strength = librosa.onset.onset_strength(
        S=mel_db, sr=sr, hop_length=hop, center=False
    )
    onsets = librosa.onset.onset_detect(onset_envelope=strength, sr=sr, hop_length=hop)
    rates = pulse_candidates(strength, sr / hop) if len(onsets) >= 3 else []
    ambiguous = False
    bpm, beats = None, np.array([], dtype=int)
    if len(onsets) >= 3 and duration >= 2 and np.max(strength) > 1e-4:
        tempo, tracked = librosa.beat.beat_track(
            onset_envelope=strength, sr=sr, hop_length=hop
        )
        if len(tracked) >= 3:
            original = float(np.asarray(tempo).item())
            bpm, ambiguous = select_tempo(original, rates, strength, sr / hop)
            if bpm == original:
                beats = tracked
            elif bpm is not None:
                _, beats = librosa.beat.beat_track(onset_envelope=strength, sr=sr, hop_length=hop, bpm=bpm)
                if len(beats) < 3:
                    bpm, beats = original, tracked
    if cfg.downbeat is not None and cfg.downbeat >= duration:
        raise ValueError("첫 마디 시작은 음원 길이보다 짧아야 합니다.")
    grid, segments = key_grid(duration, t[beats], strength, sr / hop, bpm, cfg, cols["rms"])
    tonal, local_keys = analyze_keys(y, sr, duration, segments)
    active = cols["rms"] > 1e-8

    def mean_active(k):
        return float(np.mean(cols[k][active])) if active.any() else None

    rms = float(np.sqrt(total_ms))
    reduced_mel = np.add.reduceat(mel, starts, axis=1) / divisor
    reduced_chroma = np.add.reduceat(chroma, starts, axis=1) / divisor
    reduced_chroma /= np.maximum(reduced_chroma.max(axis=0), 1e-30)
    # Silence has no spectral center or bandwidth. JSON null creates a gap in Plotly.
    frame_data = {
        k: values(v, 12 if k in ("rms", "peak") else 6) for k, v in cols.items()
    }
    for k in ("centroid", "bandwidth", "rolloff"):
        for i in np.flatnonzero(~active):
            frame_data[k][i] = None
    # The overview envelope spans the extrema of all recorded channels.
    wave = {
        **channels[0]["wave"],
        "low": np.min([c["wave"]["low"] for c in channels], axis=0).tolist(),
        "high": np.max([c["wave"]["high"] for c in channels], axis=0).tolist(),
    }
    return {
        "schema": 3,
        "name": name,
        "sha256": sha256(data).hexdigest(),
        "source": meta,
        "settings": {
            **asdict(cfg),
            "window": "periodic Hann",
            "center": True,
            "padding": "zero",
            "channel_mode": "preserve source channels",
            "rhythm_input": "mean channel power",
            "key_input": "raw and harmonic channel CQT magnitudes, 22050 Hz, hop 512, A4=440 Hz",
            "roll_percent": 0.85,
            "mel_bands": 64,
            "normalization_target_dbfs": -1 if cfg.normalize else None,
            "applied_gain_db": db(gain),
        },
        "summary": {
            "rms": rms,
            "rms_dbfs": db(rms),
            "peak": peak,
            "peak_dbfs": db(peak),
            "bpm": bpm,
            "key": tonal["key"],
            "key_profile_r": tonal["profile_r"],
            "centroid": mean_active("centroid"),
            "bandwidth": mean_active("bandwidth"),
            "rolloff": mean_active("rolloff"),
            "zcr": float(np.mean(cols["zcr"])),
            "onset_density": len(onsets) / duration,
        },
        "wave": wave,
        "channel_results": channels,
        "frames": {"t": values(t), **frame_data, "onset_strength": values(strength)},
        "spectrum": {"hz": values(freq), "amplitude": values(spectrum_sum, 10)},
        "bands": values(100 * energy_bands / max(1e-30, energy_bands.sum())),
        "pitch": values(pitch),
        "onsets": values(t[onsets]),
        "beats": values(t[beats]),
        "pulse_candidates_bpm": rates,
        "tempo_ambiguous": ambiguous,
        "key_evidence": tonal,
        "key_grid": grid,
        "local_keys": local_keys,
        "heat": {
            "t": values((starts + (divisor - 1) / 2) * hop / sr),
            "time_bin_frames": stride,
            "hz": values((freq[edges[:-1]] + freq[edges[1:] - 1]) / 2),
            "db": values(10 * np.log10(np.maximum(heat, 1e-12)), 2),
            "mel_hz": values(librosa.mel_frequencies(n_mels=66, fmax=sr / 2)[1:-1]),
            "mel_db": values(10 * np.log10(np.maximum(reduced_mel, 1e-12)), 2),
            "chroma": values(reduced_chroma, 4),
        },
    }
