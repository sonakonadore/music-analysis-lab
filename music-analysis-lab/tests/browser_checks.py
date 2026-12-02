"""Local end-to-end verification of the actual web interface, using a temporary Chrome profile."""

import argparse
import csv
import io
import json
import struct
import subprocess
import tempfile
import wave
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

project = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://127.0.0.1:8765")
parser.add_argument("--wav", type=Path, help="선택 사항. 4초 이상의 실제 음악 WAV")
parser.add_argument("--output", type=Path, help="캡처와 검증 JSON을 보관할 디렉터리")
parser.add_argument(
    "--chrome", default="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
)
args = parser.parse_args()
scratch = tempfile.TemporaryDirectory(prefix="music-analysis-browser-")
tmp = Path(scratch.name)
shots = args.output or (tmp / "screenshots")
shots.mkdir(parents=True, exist_ok=True)
source = args.wav or tmp / "Browser music loop.wav"
if args.wav is None:
    with (
        wave.open(str(project / "examples" / "Amber Circuit.wav"), "rb") as original,
        wave.open(str(source), "wb") as out,
    ):
        out.setparams(original.getparams())
        out.writeframes(original.readframes(8 * original.getframerate()))
mp3file = tmp / "440Hz half scale.mp3"
subprocess.run(
    [
        str(project / ".venv/bin/python"),
        "-c",
        "import sys, numpy as n, soundfile as s; t=n.arange(44100)/22050; s.write(sys.argv[1], .5*n.sin(2*n.pi*440*t), 22050)",
        str(mp3file),
    ],
    check=True,
)
report = {}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=args.chrome, headless=True, args=["--mute-audio"])
    page = browser.new_page(
        viewport={"width": 1440, "height": 980},
        device_scale_factor=1,
        accept_downloads=True,
    )
    page.set_default_timeout(15000)
    errors = []
    requests = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda req: requests.append(req.url))
    page.on(
        "console",
        lambda msg: (
            print("CONSOLE", msg.text[:250], flush=True)
            if msg.type == "error"
            else None
        ),
    )

    def go(key):
        page.locator('[data-page="' + key + '"]').click()

    def idle():
        expect(page.locator("#busy")).to_be_hidden(timeout=120000)

    def shot(name):
        page.mouse.move(1, 1)
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(
            path=shots / (name + ".png"), animations="disabled", full_page=True
        )

    def dl(selector):
        with page.expect_download() as capture:
            page.locator(selector).click()
        result = capture.value
        assert result.failure() is None
        return result.path().read_bytes()

    def trace(id):
        return page.locator("#" + id).evaluate(
            "(el)=>el.data.map(t=>({name:t.name,x:t.x.length,y:t.y.length}))"
        )

    def after_upload(path):
        with page.expect_response(
            lambda res: res.url.endswith("/api/analyze")
        ) as response:
            page.locator("#upload").set_input_files(path)
        assert response.value.ok, response.value.text()[:500]
        idle()
        return response.value.json()

    page.goto(args.url)
    page.locator("#overview-heat .main-svg").first.wait_for(timeout=120000)
    idle()
    shot("01-overview")
    go("audio")
    r = after_upload(source)
    report["real_loop"] = {
        "name": r["name"],
        "sha256": r["sha256"],
        "source": r["source"],
        "summary": r["summary"],
    }
    expect(page.locator(".hero h2")).to_have_text(source.stem)
    page.locator("#play").click()
    expect(page.locator("#time")).to_contain_text("0:01", timeout=5000)
    page.locator("#play").click()
    # Drag across the actual waveform so the selection and transport use the normal UI.
    box = page.locator("#wave .nsewdrag").bounding_box()
    x = box["x"]
    y = box["y"] + box["height"] * 0.5
    page.mouse.move(x + box["width"] * 0.15, y)
    page.mouse.down()
    page.mouse.move(x + box["width"] * 0.40, y, steps=12)
    page.mouse.up()
    expect(page.locator("#segment")).to_be_visible()
    page.locator('[data-action="play-segment"]').click()
    expect(page.locator("#play")).to_have_attribute("aria-label", "일시 정지")
    expect(page.locator("#play")).to_have_attribute("aria-label", "재생", timeout=10000)
    page.locator('[data-action="clear-segment"]').click()
    for tab, id in (
        ("Frequency", "spectrum"),
        ("Rhythm", "events"),
        ("Harmony", "chroma"),
        ("Time", "levels"),
    ):
        page.locator('[data-tab="' + tab + '"]').click()
        assert trace(id)
    shot("02-audio-analysis")
    page.locator('[data-info="centroid"]').first.click()
    expect(page.locator("dialog pre")).to_contain_text("Σ")
    page.locator("#close-dialog").click()
    page.locator('[data-action="export"]').click()
    result = json.loads(dl("#export-0"))
    assert result["results"][0]["sha256"] == r["sha256"]
    rows = list(csv.DictReader(io.StringIO(dl("#export-2").decode("utf-8-sig"))))
    assert len(rows) == len(r["frames"]["t"])
    report["real_loop"]["exported_frames"] = len(rows)
    page.locator("#close-dialog").click()
    png = dl('[data-image="levels"]')
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    report["plot_png_size"] = struct.unpack(">II", png[16:24])
    mp3 = after_upload(mp3file)
    assert mp3["source"]["format"] == "MP3"
    page.locator("#play").click()
    expect(page.locator("#time")).to_contain_text("0:01", timeout=5000)
    page.locator("#play").click()
    report["mp3"] = {
        "duration": mp3["source"]["duration"],
        "rms_dbfs": mp3["summary"]["rms_dbfs"],
    }
    go("compare")
    page.locator('[data-action="reference"]').click()
    idle()
    # Exactly two original demo files in the comparison.
    page.get_by_label(source.name, exact=True).uncheck()
    page.get_by_label("440Hz half scale.mp3", exact=True).uncheck()
    expect(page.locator("#overlay .main-svg").first).to_be_visible()
    assert len(trace("overlay")) == 4
    shot("03-reference-comparison")
    page.locator("#normalize").select_option("normalized")
    idle()
    page.locator("#axis").select_option("percent")
    page.locator("#cmp-metric").select_option("centroid")
    go_cmp = page.locator('[data-action="export-compare"]')
    go_cmp.click()
    normalized = json.loads(dl("#export-0"))
    summary = list(csv.DictReader(io.StringIO(dl("#export-1").decode("utf-8-sig"))))
    assert len(summary) == 2
    assert all(abs(float(x["peak_dbfs"]) + 1) < 0.00001 for x in summary)
    assert all(x["normalized"] == "true" for x in summary)
    assert normalized["time_axis"] == "percent"
    report["normalized_peaks"] = [float(x["peak_dbfs"]) for x in summary]
    page.locator("#close-dialog").click()
    page.locator("#normalize").select_option("raw")
    idle()
    page.locator("#topsettings").click()
    page.locator("#cfg-sr").select_option("44100")
    page.locator("#cfg-hop").select_option("256")
    page.locator('[data-action="apply"]').click()
    idle()
    expect(page.locator("main")).to_contain_text("44100 Hz · FFT 2048 · hop 256")
    go("lab")
    page.locator("#mix").check()
    page.locator("#b-shape").select_option("triangle")
    page.get_by_role("button", name="실험 실행").click()
    idle()
    expect(page.locator("#exp-spectrum .main-svg").first).to_be_visible()
    assert len(trace("exp-spectrum")) == 2
    for audio in page.locator(".audition").all():
        audio.evaluate("(a)=>a.play()")
        page.wait_for_function(
            "()=>Array.from(document.querySelectorAll('.audition')).some(a=>!a.paused && a.currentTime>0)"
        )
        audio.evaluate("(a)=>a.pause()")
    page.locator("#exp-wave").scroll_into_view_if_needed()
    shot("04-experiment-lab")
    page.locator('[data-action="export-exp"]').click()
    experiment = json.loads(dl("#export-0"))
    assert experiment["experiment"]["mix"] is True
    assert experiment["results"][0]["settings"]["sample_rate"] == 44100
    page.locator("#close-dialog").click()
    go("notes")
    page.locator("#file-select").select_option(label="Amber Circuit.wav")
    page.locator("#rate-Brightness").focus()
    page.keyboard.press("ArrowRight")
    page.locator("#memo").fill("테스트 기록 · 4초의 하이햇을 다시 듣기")
    page.locator("#reference-bpm").fill("168")
    page.locator("#reference-unit").select_option("quarter")
    page.locator("#reference-key").select_option("C# minor")
    page.locator('[data-action="save-reference"]').click()
    note = json.loads(dl('[data-action="download-note"]'))
    assert note["ratings"]["Brightness"] == 5 and note["ratings"]["Warmth"] is None
    assert note["memo"].startswith("테스트")
    assert note["reference"] == {"bpm": 168, "beat_unit": "quarter", "key": "C# minor"}
    records = json.loads(dl('[data-action="export-references"]'))["records"]
    assert records[0]["estimates"] == note["estimates"] and records[0]["sha256"] == note["sha256"]
    page.reload()
    idle()
    page.locator("#overview-heat .main-svg").first.wait_for()
    go("notes")
    expect(page.locator("#memo")).to_have_value(note["memo"])
    expect(page.locator("#reference-key")).to_have_value("C# minor")
    expect(page.locator("#reference-bpm")).to_have_value("168")
    go("book")
    page.locator("#term-search").fill("centroid")
    expect(page.locator(".termcard:visible")).to_have_count(1)
    page.locator(".termcard:visible").click()
    expect(page.locator("dialog")).to_contain_text("스펙트럼 중심")
    page.locator("#close-dialog").click()
    go("overview")
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    assert not [
        u
        for u in requests
        if u.startswith("http")
        and urlsplit(u).hostname not in ("localhost", "127.0.0.1")
    ]
    assert not errors, errors
    report.update(browser=browser.version, external_requests=0, page_errors=errors)
    browser.close()
(shots / "browser_results.json").write_text(
    json.dumps(report, ensure_ascii=False, indent=2)
)
print(json.dumps(report, ensure_ascii=False, indent=2))

scratch.cleanup()
