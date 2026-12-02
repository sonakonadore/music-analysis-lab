"""Accuracy checks using independently specified signals and the upload entry point."""

import json
import unittest
from io import BytesIO

import numpy as np
import soundfile as sf
from app import EXAMPLES, app
from lab.analysis import Settings, analyze, key_estimate
from lab.synthesis import experiment, oscillator, wav_bytes

SR = 48000
F = 64 * SR / 2048  # exactly on an FFT bin, 1500 Hz
T = np.arange((2 * SR // 16) * 16) / SR  # integer count of periods
TONE = 0.5 * np.sin(2 * np.pi * F * T)
SINE = wav_bytes(TONE, SR)


def encode(y, sr, fmt):
    out = BytesIO()
    sf.write(out, y, sr, format=fmt)
    return out.getvalue()


class AnalysisTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tone = analyze(SINE, "bin-tone.wav")

    def test_known_rms_peak_and_frequency(self):
        r = self.tone
        self.assertAlmostEqual(r["summary"]["rms"], 0.5 / np.sqrt(2), places=6)
        self.assertAlmostEqual(r["summary"]["peak_dbfs"], -6.0206, places=3)
        self.assertAlmostEqual(r["summary"]["rms_dbfs"], -9.0309, places=3)
        self.assertAlmostEqual(np.median(r["frames"]["centroid"][3:-3]), F, delta=0.1)
        self.assertAlmostEqual(
            np.median(r["frames"]["rolloff"][3:-3]), F + SR / 2048, delta=0.01
        )
        self.assertAlmostEqual(
            np.median(r["frames"]["bandwidth"][3:-3]), SR / 2048 / np.sqrt(2), delta=1
        )
        self.assertAlmostEqual(
            np.median(r["frames"]["zcr"][3:-3]), 2 * F / SR, delta=0.001
        )
        i = np.argmax(r["spectrum"]["amplitude"])
        self.assertEqual(r["spectrum"]["hz"][i], F)
        self.assertAlmostEqual(r["spectrum"]["amplitude"][i], 0.5, delta=0.015)

    def test_time_change_and_peak_envelope(self):
        y = np.r_[np.zeros(SR), TONE[:SR]]
        y[40] = 0.91
        r = analyze(wav_bytes(y, SR), "transient.wav")
        self.assertAlmostEqual(max(r["wave"]["high"]), 0.91, places=5)
        self.assertEqual(r["frames"]["rms"][20], 0)
        self.assertGreater(r["frames"]["rms"][-10], 0.3)
        self.assertIsNone(r["frames"]["centroid"][20])
        self.assertEqual(len(r["frames"]["t"]), len(r["frames"]["rms"]))

    def test_quiet_and_empty_inputs(self):
        for y in (np.zeros(1), np.zeros(2048), np.zeros(2 * SR)):
            r = analyze(wav_bytes(y, SR), "silence.wav", Settings(normalize=True))
            self.assertIsNone(r["summary"]["bpm"])
            self.assertIsNone(r["summary"]["key"])
            self.assertIsNone(r["summary"]["rms_dbfs"])
            self.assertIsNone(r["summary"]["centroid"])
            self.assertEqual(r["settings"]["applied_gain_db"], 0)
            json.dumps(r, allow_nan=False)

    def test_antiphase_preserves_channel_energy(self):
        r = analyze(wav_bytes(np.column_stack((TONE, -TONE)), SR), "antiphase.wav")
        self.assertEqual(r["source"]["channels"], 2)
        self.assertAlmostEqual(r["summary"]["peak"], 0.5, places=6)
        self.assertAlmostEqual(
            r["summary"]["rms"], self.tone["summary"]["rms"], places=6
        )
        np.testing.assert_allclose(r["heat"]["db"], self.tone["heat"]["db"], atol=0.01)

    def test_left_right_separation_and_linked_normalization(self):
        right = 0.125 * np.sin(2 * np.pi * 15000 * T)
        audio = wav_bytes(np.column_stack((TONE, right)), SR)
        for normalize in (False, True):
            r = analyze(audio, "split.wav", Settings(normalize=normalize))
            self.assertEqual(r["settings"]["sample_rate"], 48000)
            left, right = r["channel_results"]
            self.assertEqual([left["label"], right["label"]], ["L", "R"])
            for combined_key, channel_key in (("db", "heat_db"), ("mel_db", "mel_db")):
                channel_db = np.array([left[channel_key], right[channel_key]])
                expected_db = 10 * np.log10(np.mean(10 ** (channel_db / 10), axis=0))
                # Below -90 dB the display's -120 dB floor affects reconstruction.
                visible = expected_db > -90
                np.testing.assert_allclose(
                    np.array(r["heat"][combined_key])[visible], expected_db[visible], atol=0.015
                )
            for channel, freq in [(left, F), (right, 15000)]:
                self.assertEqual(
                    r["spectrum"]["hz"][np.argmax(channel["amplitude"])], freq
                )
            gain_db = 5.0206 if normalize else 0
            self.assertAlmostEqual(left["peak_dbfs"], -6.0206 + gain_db, places=3)
            self.assertAlmostEqual(right["peak_dbfs"], -18.0618 + gain_db, places=3)
            self.assertAlmostEqual(
                left["rms_dbfs"] - right["rms_dbfs"], 12.0412, places=3
            )
            self.assertAlmostEqual(
                left["frames"]["rms"][10] / right["frames"]["rms"][10], 4, places=4
            )
            self.assertNotIn("bpm", left)
            self.assertNotIn("key", right)

    def test_common_sample_rate_and_normalization(self):
        other = 44100
        t = np.arange(3 * other) / other
        soft = encode(0.1 * np.sin(2 * np.pi * F * t), other, "FLAC")
        raw = analyze(soft, "soft.flac")
        norm = analyze(soft, "soft.flac", Settings(normalize=True))
        self.assertEqual(raw["source"]["source_rate"], 44100)
        self.assertEqual(raw["source"]["duration"], 3)
        self.assertEqual(
            raw["settings"]["sample_rate"], self.tone["settings"]["sample_rate"]
        )
        self.assertEqual(raw["spectrum"]["hz"], self.tone["spectrum"]["hz"])
        self.assertAlmostEqual(norm["summary"]["peak_dbfs"], -1, places=4)
        self.assertAlmostEqual(
            norm["summary"]["rms_dbfs"] - raw["summary"]["rms_dbfs"],
            norm["settings"]["applied_gain_db"],
            places=4,
        )
        self.assertFalse(raw["settings"]["normalize"])
        self.assertTrue(norm["settings"]["normalize"])

    def test_click_track(self):
        y = np.zeros(SR * 12)
        click = np.sin(2 * np.pi * 1200 * np.arange(300) / SR) * np.hanning(600)[300:]
        for i in range(24):
            pos = round((i * 0.5 + 0.1) * SR)
            y[pos : pos + 300] = click
        r = analyze(wav_bytes(y, SR), "120bpm.wav")
        self.assertAlmostEqual(r["summary"]["bpm"], 120, delta=4)
        self.assertGreaterEqual(len(r["onsets"]), 22)
        self.assertGreaterEqual(len(r["beats"]), 18)
        self.assertAlmostEqual(np.median(np.diff(r["onsets"])), 0.5, delta=0.03)
        self.assertAlmostEqual(r["summary"]["onset_density"], len(r["onsets"]) / 12)

    def test_pitch_and_profiles(self):
        r = analyze(wav_bytes(0.5 * np.sin(2 * np.pi * 440 * T), SR), "A.wav")
        self.assertEqual(np.argmax(r["pitch"]), 9)
        self.assertAlmostEqual(sum(r["pitch"]), 1, places=4)
        self.assertIsNone(r["summary"]["key"])
        label, score = key_estimate(
            [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], 8
        )
        self.assertEqual(label, "C major")
        self.assertAlmostEqual(score, 1)

    def test_major_cadence_estimate(self):
        # C–F–G–C repeated twice. Each triad sounds for two seconds.
        q = np.arange(2 * SR) / SR
        audio = []
        for chord in [(60, 64, 67), (65, 69, 72), (67, 71, 74), (60, 64, 67)] * 2:
            notes = [
                0.15 * np.sin(2 * np.pi * 440 * 2 ** ((m - 69) / 12) * q) for m in chord
            ]
            audio.append(sum(notes))
        r = analyze(wav_bytes(np.concatenate(audio), SR), "cadence.wav")
        self.assertEqual(r["summary"]["key"], "C major")
        self.assertEqual(r["local_keys"][0]["start"], 0)
        self.assertEqual(r["local_keys"][-1]["end"], r["source"]["duration"])
        for view in ("raw", "harmonic"):
            self.assertEqual(r["key_evidence"][view][0]["key"], "C major")
            self.assertEqual(len(r["key_evidence"][view]), 12)

    def test_meter_and_tonal_windows(self):
        from lab.harmony import key_grid
        frame_rate, beat = 100, .6
        beats = .2 + np.arange(104) * beat
        duration = beats[-1] + beat
        for meter, count, divisions in [("3/4", 3, 2), ("6/8", 2, 3), ("12/8", 4, 3), ("4/4", 4, 2)]:
            strength = np.zeros(round(duration * frame_rate) + 1)
            for i, start in enumerate(beats):
                for j in range(divisions):
                    frame = round((start + beat * j / divisions) * frame_rate)
                    strength[frame] = .2 if j else (1 if i % count == 0 else .45)
            grid, windows = key_grid(duration, beats, strength, frame_rate, 100, Settings())
            self.assertEqual(grid["estimated_meter"], meter)
            self.assertAlmostEqual(grid["anchor"], .2)
            self.assertEqual(windows[0][2], "intro")
            self.assertAlmostEqual(windows[1][1] - windows[1][0], 8 * count * beat)
            self.assertEqual(windows[-1][1], duration)
        flat = np.zeros(round(duration * frame_rate) + 1)
        grid, windows = key_grid(duration, beats, flat, frame_rate, 100, Settings())
        self.assertIsNone(grid["meter"])
        self.assertEqual(windows, [(0., duration, "whole")])
        grid, windows = key_grid(duration, [], flat, frame_rate, None,
                                 Settings(meter="6/8", pulse_bpm=120, downbeat=0.))
        self.assertEqual(windows[0], (0., 8., "8_bars"))
        self.assertEqual(grid["anchor_source"], "manual")

    def test_distinct_pulse_candidates(self):
        from lab.analysis import pulse_candidates
        fps = 100
        t = np.arange(90 * fps) / fps
        # Two independent periodic components at 85 and 170 repetitions per minute.
        strength = 2 + np.cos(2*np.pi*85*t/60) + .7*np.cos(2*np.pi*170*t/60)
        np.testing.assert_allclose(pulse_candidates(strength, fps), [85, 170], atol=.12)
        self.assertEqual(pulse_candidates(np.zeros_like(t), fps), [])
        self.assertEqual(pulse_candidates(strength[:3*fps], fps), [])

    def test_key_spellings_follow_tonic_and_mode(self):
        from lab.harmony import MAJOR, MINOR, rank_keys
        for profile, mode, tonics in [
            (MAJOR, "major", "C Db D Eb E F Gb G Ab A Bb B"),
            (MINOR, "minor", "C C# D Eb E F F# G G# A Bb B"),
        ]:
            for semitones, tonic in enumerate(tonics.split()):
                with self.subTest(mode=mode, tonic=tonic):
                    rows, winner = rank_keys(np.roll(profile, semitones), 8)
                    self.assertEqual(winner, f"{tonic} {mode}")
                    self.assertEqual(rows[0]["key"], winner)

    def test_key_pair_display_policy(self):
        from lab.harmony import key_pair
        def ranked(first, second):
            return [{"key": "B major", "r": first}, {"key": "G♯ minor", "r": second}]
        pitches = np.ones((2, 12))
        raw = ranked(.71, .60)
        self.assertEqual(key_pair(raw, ranked(.70, .69), pitches),
                         (["B major", "G♯ minor"], "close_scores"))
        self.assertEqual(key_pair(raw, list(reversed(ranked(.67, .69))), pitches),
                         (["B major", "G♯ minor"], "different_winners"))
        self.assertEqual(key_pair(raw, ranked(.48, .47), pitches), ([], None))
        self.assertEqual(key_pair(raw, ranked(.70, .60), pitches), ([], None))
        self.assertEqual(key_pair(raw, ranked(.70, .69), np.eye(2, 12)), ([], None))

    def test_tempo_crosscheck(self):
        from lab.analysis import pulse_candidates, select_tempo
        fps = 100
        t = np.arange(80 * fps) / fps
        envelope = 2 + np.cos(2*np.pi*t*84/60) + .8*np.cos(2*np.pi*t*168/60)
        rates = pulse_candidates(envelope, fps)
        self.assertEqual(select_tempo(112.5, rates, envelope, fps), (None, True))
        bpm, ambiguous = select_tempo(169, rates, envelope, fps)
        self.assertAlmostEqual(bpm, 168, delta=.15)
        self.assertFalse(ambiguous)

    def test_meter_from_accented_wav(self):
        sr, beat = 22050, .6
        t = np.arange(round(.045 * sr)) / sr
        for meter, count, divisions in [("3/4", 3, 2), ("6/8", 2, 3), ("12/8", 4, 3), ("4/4", 4, 2)]:
            with self.subTest(meter=meter):
                y = np.zeros(round((48 * beat + .5) * sr))
                for i in range(48 * divisions):
                    start = round((.1 + i * beat / divisions) * sr)
                    if i % (count * divisions) == 0:
                        hz, amp = 110, .95
                    elif i % divisions == 0:
                        hz, amp = 700, .35
                    else:
                        hz, amp = 3200, .13
                    y[start:start + len(t)] += amp * np.sin(2 * np.pi * hz * t) * np.exp(-95 * t)
                r = analyze(wav_bytes(y, sr), "meter.wav", Settings(sample_rate=sr))
                self.assertEqual(r["key_grid"]["estimated_meter"], meter)
                self.assertAlmostEqual(r["key_grid"]["anchor"], .1, delta=.06)

    def test_upload_with_manual_compound_meter(self):
        response = app.test_client().post("/api/analyze", data={
            "audio": (BytesIO(SINE), "tone.wav"), "meter": "6/8", "pulse_bpm": "120", "downbeat": "0.25"
        })
        self.assertEqual(response.status_code, 200)
        grid = response.json["key_grid"]
        self.assertEqual((grid["meter"], grid["beats_per_bar"], grid["anchor"]), ("6/8", 2, .25))
        self.assertEqual([part["kind"] for part in response.json["local_keys"]], ["intro", "tail"])

    def test_heatmap_and_distribution(self):
        r = self.tone
        for k, y in (
            ("db", r["heat"]["hz"]),
            ("mel_db", r["heat"]["mel_hz"]),
            ("chroma", r["pitch"]),
        ):
            self.assertEqual(np.shape(r["heat"][k]), (len(y), len(r["heat"]["t"])))
        self.assertAlmostEqual(sum(r["bands"]), 100, places=4)
        self.assertGreater(r["bands"][2], 99)
        self.assertLessEqual(max(map(max, r["heat"]["chroma"])), 1)

    def test_oscillators_filter_gain_and_mix(self):
        for shape in ("sine", "square", "triangle", "sawtooth", "noise"):
            y = oscillator(shape, 440, 0.25, 90, 1, SR, 17)
            self.assertEqual(len(y), SR)
            self.assertLessEqual(np.abs(y).max(), 0.25001)
        self.assertAlmostEqual(oscillator("sine", 100, 0.5, 90, 1, SR, 1)[0], 0.5)
        spec = {"shape": "sine", "frequency": 3000, "amplitude": 0.2, "phase": 0}
        p = {
            "a": spec,
            "b": spec,
            "duration": 1,
            "mix": True,
            "filter": "off",
            "cutoff": 350,
            "gain": -6.0206,
        }
        a, b = experiment(p, SR)
        np.testing.assert_allclose(a, b, atol=1e-6)
        p.update(filter="lowpass", mix=False, gain=0)
        a, b = experiment(p, SR)
        self.assertLess(np.std(b[300:]), np.std(a) * 0.002)
        p.update(filter="highpass", cutoff=6000)
        a, b = experiment(p, SR)
        self.assertLess(np.std(b[300:]), np.std(a) * 0.1)

    def test_wav_flac_mp3_upload_and_playback(self):
        client = app.test_client()
        for fmt in ("WAV", "FLAC", "MP3"):
            data = encode(TONE, SR, fmt)
            res = client.post(
                "/api/analyze", data={"audio": (BytesIO(data), "tone." + fmt.lower())}
            )
            self.assertEqual(res.status_code, 200, res.data[:200])
            self.assertAlmostEqual(res.json["source"]["duration"], 2, delta=0.08)
            self.assertAlmostEqual(res.json["summary"]["rms_dbfs"], -9.03, delta=1)
            play = client.post(
                "/api/playback", data={"audio": (BytesIO(data), "tone." + fmt.lower())}
            )
            self.assertEqual(play.data[:4], b"RIFF")

    def test_invalid_upload_and_parameters(self):
        client = app.test_client()
        for payload in (
            {},
            {"audio": (BytesIO(b"wrong"), "wrong.wav")},
            {"audio": (BytesIO(SINE), "ok.wav"), "n_fft": 3},
            {"audio": (BytesIO(wav_bytes([np.nan, 1.0], SR)), "nan.wav")},
        ):
            self.assertEqual(client.post("/api/analyze", data=payload).status_code, 400)
        with self.assertRaises(ValueError):
            oscillator("sine", SR, 0.1, 0, 2, SR, 1)

    def test_bundled_music_uses_same_upload_route(self):
        client = app.test_client()
        for i, name in enumerate(EXAMPLES):
            example = client.get("/example/" + str(i))
            try:
                res = client.post(
                    "/api/analyze", data={"audio": (BytesIO(example.data), name)}
                )
                self.assertEqual(res.status_code, 200)
                self.assertEqual(res.json["source"]["channels"], 2)
                self.assertGreater(res.json["summary"]["onset_density"], 1)
            finally:
                example.close()

    def test_experiment_playback_common_gain(self):
        p = {
            "a": {"shape": "sine", "frequency": 220, "amplitude": 1, "phase": 90},
            "duration": 1,
            "filter": "off",
            "gain": 12,
            "cutoff": 900,
            "mix": False,
        }
        res = app.test_client().post("/api/experiment", json=p)
        self.assertEqual(res.status_code, 200)
        self.assertAlmostEqual(
            res.json["pair"][1]["result"]["summary"]["peak_dbfs"], 12, places=4
        )
        self.assertLess(res.json["audition_gain_db"], -12)
        self.assertEqual(res.json["detail"][0]["x"][0], 1)
