"""Key evidence from two versions of the same signal and beat-aligned tonal regions."""

import numpy as np
import librosa
from scipy.ndimage import median_filter

PITCHES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"]
MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
# The same pitch class has a preferred written tonic for each mode.
MAJOR_TONICS = "C Db D Eb E F Gb G Ab A Bb B".split()
MINOR_TONICS = "C C# D Eb E F F# G G# A Bb B".split()
NAMES = [f"{p} major" for p in MAJOR_TONICS] + [f"{p} minor" for p in MINOR_TONICS]
PROFILES = np.array([np.roll(profile, i) for profile in (MAJOR, MINOR) for i in range(12)])
PROFILES -= PROFILES.mean(axis=1, keepdims=True)
PROFILES /= np.linalg.norm(PROFILES, axis=1, keepdims=True)
# Each tracked pulse represents a quarter in simple meter or a dotted quarter in compound meter.
METERS = {"2/4": (2, 2), "3/4": (3, 2), "4/4": (4, 2),
          "6/8": (2, 3), "9/8": (3, 3), "12/8": (4, 3)}
RATE, HOP = 22050, 512
BARS_PER_REGION = 8


def rank_keys(distribution, seconds):
    """Pearson r measures agreement with each of 24 profiles, independently in each view."""
    v = np.asarray(distribution, dtype=float)
    centered = v - v.mean()
    length = np.linalg.norm(centered)
    if seconds < 2 or length < 1e-8:
        return [], None
    scores = PROFILES @ (centered / length)
    order = np.argsort(-scores, kind="stable")
    rows = [{"key": NAMES[i], "r": float(np.clip(scores[i], -1, 1))} for i in order]
    enough = np.count_nonzero(v >= v.max() * .2) >= 3
    accepted = enough and rows[0]["r"] >= .55 and rows[0]["r"] - rows[1]["r"] >= .025
    return rows, rows[0]["key"] if accepted else None


def key_estimate(distribution, seconds):
    ranked, key = rank_keys(distribution, seconds)
    return key, ranked[0]["r"] if ranked else None


def pitch_views(y, sr):
    """Pool channel magnitudes without phase cancellation; analyze bounded, overlapping blocks."""
    count = int(np.ceil(len(y) * RATE / sr)) // HOP + 1
    pooled = np.zeros((2, 12, count), dtype=np.float64)
    if len(y) < 2 * sr or not np.any(y):
        return pooled, np.zeros(count, dtype=bool)
    for channel in y.T:
        x = librosa.resample(channel, orig_sr=sr, target_sr=RATE)
        for first in range(0, count, 1536):
            last = min(count, first + 1536)
            # Keep contextual frames on either side for median filters and long low-note kernels.
            left, right = max(0, first - 64), min(count, last + 64)
            part = x[left * HOP:right * HOP] if right < count else x[left * HOP:]
            d = librosa.stft(part, hop_length=HOP)
            mag = np.abs(d)
            h = median_filter(mag, size=(1, 31)) ** 2
            p = median_filter(mag, size=(31, 1)) ** 2
            harmonic = librosa.istft(d * (h / np.maximum(h + p, 1e-30)), hop_length=HOP, length=len(part))
            for idx, samples in enumerate((part, harmonic)):
                c = np.abs(librosa.cqt(samples, sr=RATE, hop_length=HOP, n_bins=216,
                                       bins_per_octave=36, tuning=0))
                pitch = librosa.feature.chroma_cqt(C=c, sr=RATE, hop_length=HOP, bins_per_octave=36, norm=None)
                pooled[idx, :, first:last] += pitch[:, first-left:last-left]
    raw_energy = pooled[0].sum(axis=0)
    active = raw_energy > .03 * np.quantile(raw_energy, .95)
    pooled /= np.maximum(pooled.sum(axis=1, keepdims=True), 1e-30)
    return pooled, active


def meter_evidence(beats, strength, frame_rate, beat_energy=None):
    """Fold onset accents by bar phase and compare halfway vs third-beat subdivisions."""
    if len(beats) < 9:
        return None, {}
    spacing = np.diff(beats)
    median = np.median(spacing)
    if median <= 0 or np.mean(np.abs(spacing / median - 1) < .18) < .75:
        return None, {}
    def sample(offset, curve=strength):
        centers = np.rint((beats[:-1] + spacing * offset) * frame_rate).astype(int)
        radius = max(1, round(median * frame_rate * .075))
        ix = np.clip(centers[:, None] + np.arange(-radius, radius + 1), 0, len(strength)-1)
        return curve[ix].max(axis=1)
    onset_at_beat = sample(0)
    accent = onset_at_beat if beat_energy is None else sample(0, beat_energy)
    half = float(sample(.5).mean())
    triple = float((sample(1/3).mean() + sample(2/3).mean()) / 2)
    subdivision = None
    if max(half, triple) > .08 * max(onset_at_beat.mean(), 1e-8):
        if triple > 1.4 * half:
            subdivision = 3
        elif half > 1.4 * triple:
            subdivision = 2
    scores, phases = {}, {}
    for length in (2, 3, 4):
        n = len(accent) // length
        if n < 4:
            continue
        bars = accent[:n*length].reshape(n, length)
        shape = (bars / np.maximum(bars.max(axis=1, keepdims=True), 1e-8)).mean(axis=0)
        phase = int(shape.argmax())
        # The strongest phase must also beat the runner-up (reject 2+2 ambiguity).
        scores[length] = float(shape[phase] - np.partition(shape, -2)[-2])
        phases[length] = phase
    phases = {n: phase for n, phase in phases.items() if scores[n] >= .14}
    if not scores or subdivision is None:
        return None, phases
    lens = sorted(scores, key=scores.get, reverse=True)
    best = lens[0]
    # Four beats with a secondary third-beat accent also carry a two-beat pattern.
    if best == 2 and scores.get(4, 0) >= .16:
        best = 4
    elif len(lens) > 1 and scores[best] - scores[lens[1]] < .06:
        return None, phases
    if scores[best] < .14:
        return None, phases
    return next(m for m, parts in METERS.items() if parts == (best, subdivision)), phases


def key_grid(duration, beat_times, strength, frame_rate, bpm, cfg, beat_energy=None):
    """Use tracked pulses for tempo changes; a supplied BPM or downbeat anchors a regular grid."""
    beats = np.asarray(beat_times, dtype=float)
    observed = len(beats) > 0
    pulse = cfg.pulse_bpm or bpm
    if cfg.pulse_bpm:
        origin = cfg.downbeat if cfg.downbeat is not None else (beats[0] if observed else 0.)
        beats = np.arange(origin, duration, 60 / pulse)
    guess, phases = meter_evidence(beats, strength, frame_rate, beat_energy)
    meter = guess if cfg.meter == "auto" else cfg.meter
    meta = {"bars_per_region": BARS_PER_REGION, "estimated_meter": guess, "meter": meter, "pulse_bpm": pulse,
            "meter_source": "auto" if cfg.meter == "auto" else "manual",
            "tempo_source": "manual" if cfg.pulse_bpm else "estimated",
            "anchor": None, "anchor_source": None, "beats_per_bar": None}
    def whole():
        return meta, [(0., duration, "whole")]
    if not meter or not pulse:
        return whole()
    length = METERS[meter][0]
    meta["beats_per_bar"] = length
    if cfg.downbeat is not None:
        if cfg.downbeat >= duration:
            raise ValueError("첫 마디 시작은 음원 길이보다 짧아야 합니다.")
        anchor = cfg.downbeat
        if cfg.pulse_bpm or not len(beats):
            beats = np.arange(anchor, duration, 60 / pulse)
        else:
            nearest = int(np.argmin(np.abs(beats - anchor)))
            beats = beats[nearest:] + (anchor - beats[nearest])
        source = "manual"
    elif len(beats):
        phase = phases.get(length, 0)
        anchor = float(beats[phase])
        source = "estimated" if length in phases else ("first_beat" if observed else "file_start")
        # Beat tracking can trim the opening click. Extend back one bar only if the
        # projected downbeat lies before the first tracked pulse and has onset evidence.
        if length in phases and observed and not cfg.pulse_bpm and len(beats) >= 2:
            step = float(np.median(np.diff(beats[:min(16, len(beats))])))
            missing = length - phase
            earlier = float(beats[0] - missing * step)
            radius = max(1, round(.10 * step * frame_rate))
            center = round(earlier * frame_rate)
            if 0 <= center < len(strength):
                lo, hi = max(0, center - radius), min(len(strength), center + radius + 1)
                peak = lo + int(np.argmax(strength[lo:hi]))
                if strength[peak] > max(1e-8, np.quantile(strength, .90) * .4):
                    anchor = peak / frame_rate
                    prefix = np.linspace(anchor, beats[0], missing, endpoint=False)
                    beats = np.concatenate((prefix, beats))
                    phase = 0
        beats = beats[phase:]
    else:
        return whole()
    meta.update(anchor=float(anchor), anchor_source=source)
    bounds = [float(t) for t in beats[::BARS_PER_REGION * length] if t < duration]
    segments = [(0., anchor, "intro")] if anchor > 1e-6 else []
    for i, start in enumerate(bounds):
        end = bounds[i+1] if i+1 < len(bounds) else duration
        segments.append((start, end, f"{BARS_PER_REGION}_bars" if i+1 < len(bounds) else "tail"))
    return meta, segments


def key_pair(raw, harmonic, distributions):
    """Separate disagreement between views from a near tie within one view."""
    if not raw or not harmonic or any(np.count_nonzero(v >= v.max() * .2) < 3 for v in distributions):
        return [], None
    if min(raw[0]["r"], harmonic[0]["r"]) < .55:
        return [], None
    if raw[0]["key"] != harmonic[0]["key"]:
        return [raw[0]["key"], harmonic[0]["key"]], "different_winners"
    for rows in (harmonic, raw):
        if rows[1]["r"] >= .55 and rows[0]["r"] - rows[1]["r"] < .025:
            return [rows[0]["key"], rows[1]["key"]], "close_scores"
    return [], None


def analyze_keys(y, sr, duration, segments):
    """Accept one key only when both independent, sufficiently separated profile winners agree."""
    views, active = pitch_views(y, sr)
    times = np.arange(len(active)) * HOP / RATE
    def evaluate(start, end):
        keep = active & (times >= start) & (times < end)
        distributions = views[:, :, keep].mean(axis=2) if keep.any() else np.zeros((2, 12))
        raw, a = rank_keys(distributions[0], end - start)
        harmonic, b = rank_keys(distributions[1], end - start)
        key = a if a and a == b else None
        pair, reason = key_pair(raw, harmonic, distributions) if key is None else ([], None)
        return {"key": key, "candidates": pair, "candidate_reason": reason, "profile_r": min(raw[0]["r"], harmonic[0]["r"]) if key else None,
                "raw": raw[:12], "harmonic": harmonic[:12]}
    global_result = evaluate(0, duration)
    local = []
    for start, end, kind in segments:
        result = global_result if start == 0 and end == duration else evaluate(start, end)
        local.append({"start": start, "end": end, "kind": kind, **result})
    global_result["key_names"] = NAMES
    return global_result, local
