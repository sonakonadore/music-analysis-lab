"""Test the macOS controller and release resources inside an isolated test app."""
import argparse
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser()
p.add_argument("archive",type=Path)
p.add_argument("output",type=Path)
p.add_argument("wave",type=Path)
p.add_argument("mp3",type=Path)
p.add_argument("--output-startup", action="store_true", help="Check actual playback startup and a stalled output without requiring working audio hardware.")
p.add_argument("--stereo", action="store_true", help="Verify channel views and exports using a generated split-tone WAV.")
p.add_argument("--transport", action="store_true", help="Verify natural playback, pause/resume and selected-range playback on a silent WAV.")
args=p.parse_args()
with tempfile.TemporaryDirectory(prefix="music-analysis-desktop-qa-") as tmp:
    root=Path(tmp)
    subprocess.run(["ditto","-x","-k",str(args.archive.resolve()),str(root)],check=True)
    bundle=root/"Music Analysis Lab.app"
    # Validate the shipped release before substituting the test-only executable.
    subprocess.run(["codesign","--verify","--deep","--strict",str(bundle)],check=True)
    plist=bundle/"Contents/Info.plist"
    info=plistlib.loads(plist.read_bytes());info["CFBundleIdentifier"]="local.music-analysis-lab.verification"
    plist.write_bytes(plistlib.dumps(info))
    binary=bundle/"Contents/MacOS/MusicAnalysisLab"
    subprocess.run(["swiftc","-swift-version","5","-O","-target","arm64-apple-macos14.0",
                    "-module-cache-path",str(root/"modules"),str(ROOT/"Sources/Engine.swift"),
                    str(ROOT/"Sources/Desktop.swift"),str(ROOT/"tests/main.swift"),"-o",str(binary)],check=True)
    subprocess.run(["codesign","--force","--sign","-",str(bundle)],check=True)
    wave_file = args.wave.resolve()
    if args.transport:
        import wave
        wave_file = root/"Transport validation.wav"
        with wave.open(str(wave_file), "wb") as audio:
            audio.setparams((2, 3, 48000, 0, "NONE", "not compressed"))
            audio.writeframes(bytes(48000*2*3*20))
    elif args.stereo:
        import math
        import struct
        import wave
        wave_file = root/"Stereo validation.wav"
        with wave.open(str(wave_file), "wb") as test_wave:
            test_wave.setparams((2, 2, 48000, 0, "NONE", "not compressed"))
            test_wave.writeframes(b"".join(struct.pack("<hh", round(16384*math.sin(2*math.pi*1500*i/48000)),
                            round(4096*math.sin(2*math.pi*15000*i/48000))) for i in range(96000)))
    subprocess.run([str(binary),str(args.output.resolve()),str(wave_file),str(args.mp3.resolve())],check=True,timeout=240,env={**os.environ, "MAL_CHECK_TRANSPORT": "1" if args.transport else "0", "MAL_CHECK_STEREO": "1" if args.stereo else "0", "MAL_CHECK_OUTPUT": "1" if args.output_startup else "0"})
