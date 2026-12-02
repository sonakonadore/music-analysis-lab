"""Build the relocatable Apple Silicon app using an isolated venv on python-build-standalone."""
import argparse
import os
from pathlib import Path
import plistlib
import re
import shutil
import struct
import subprocess
import sys
import sysconfig
import tempfile
import zlib

import numpy as np

ROOT = Path(__file__).resolve().parent
TITLE = "Music Analysis Lab"
IDENTIFIER = "local.music-analysis-lab.desktop"
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store")
MIME = ["com.microsoft.waveform-audio","public.mp3","org.xiph.flac","public.aiff-audio","public.aifc-audio","org.xiph.ogg-audio"]


def icon_png(size):
    """Draw the lab's five amplitude bars in the Dock icon at each native size."""
    side = size * 2
    yy, xx = np.mgrid[0:side, 0:side].astype(np.float32) / side
    rgba = np.zeros((side, side, 4), dtype=np.uint8)
    def shape(x,y,w,h,r,c):
        dx=np.maximum(np.abs(xx-x)-w/2+r,0)
        dy=np.maximum(np.abs(yy-y)-h/2+r,0)
        rgba[dx*dx+dy*dy <= r*r]=c
    shape(.5,.5,.81,.81,.18,[40,44,37,255])
    for n,h in enumerate([.13,.30,.49,.34,.18]):
        shape(.285+n*.1075,.5,.059,h,.029,[249,159,111,255])
    image=rgba.reshape(size,2,size,2,4).mean(axis=(1,3)).astype(np.uint8)
    def chunk(name, data):
        return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data)&0xffffffff)
    pixels=b"".join(b"\0"+row.tobytes() for row in image)
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",size,size,8,6,0,0,0))+chunk(b"IDAT",zlib.compress(pixels))+chunk(b"IEND",b"")


def build(destination, scratch):
    if sys.version_info[:2] != (3,13) or os.uname().machine != "arm64":
        raise SystemExit("Use a Python 3.13 arm64 venv on macOS.")
    base = Path(sys.base_prefix).resolve()
    if not (base/"lib/libpython3.13.dylib").is_file():
        raise SystemExit("A relocatable python-build-standalone 3.13 runtime is required (e.g. uv managed Python).")
    content=destination/"Contents"
    resources=content/"Resources"
    binary=content/"MacOS/MusicAnalysisLab"
    binary.parent.mkdir(parents=True)
    resources.mkdir()
    shutil.copytree(ROOT/"engine",resources/"engine",ignore=IGNORE)
    examples = ROOT / "examples"
    if not examples.is_dir():
        examples = ROOT.parent / "music-analysis-lab/examples"
    if not (examples / "Amber Circuit.wav").is_file():
        raise SystemExit("Generate the demo files in music-analysis-lab with python -m tools.make_examples.")
    shutil.copytree(examples, resources/"examples")
    ui=resources/"interface"; ui.mkdir()
    source=ROOT/"interface"
    for name in ("index.html","style.css"):
        shutil.copy2(source/name,ui/name)
    # A classic local script also works on WebKit versions that isolate file:// modules.
    modules=[]
    for name in ("glossary.js","plots.js","ui.js"):
        script=(source/name).read_text()
        script=re.sub(r'^import\s*\{[^}]*\}\s*from\s*"[^"]+";\s*', '', script, flags=re.M)
        modules.append(re.sub(r'^export ', '', script, flags=re.M))
    (ui/"interface.js").write_text('(()=>{"use strict";\n'+'\n'.join(modules)+'\n})();\n')
    packages=Path(sysconfig.get_paths()["purelib"])
    shutil.copy2(packages/"plotly/package_data/plotly.min.js",ui/"plotly.js")
    license_dir=resources/"Licenses"; license_dir.mkdir()
    for lic in packages.glob("plotly-*.dist-info/**/LICENSE*"):
        if lic.is_file(): shutil.copy2(lic,license_dir/("Plotly-"+lic.name))
    runtime=resources/"runtime"; (runtime/"bin").mkdir(parents=True); (runtime/"lib").mkdir()
    shutil.copy2(base/"bin/python3.13",runtime/"bin/python3.13")
    for lib in (base/"lib").glob("*.dylib"):
        shutil.copy2(lib,runtime/"lib"/lib.name)
    standard=runtime/"lib/python3.13"
    shutil.copytree(base/"lib/python3.13",standard,ignore=shutil.ignore_patterns("site-packages","*.pyc","__pycache__"))
    dest=standard/"site-packages"; dest.mkdir()
    exclude=("pip","flask","werkzeug","plotly","_plotly_utils","narwhals","jinja2","click","blinker","itsdangerous","markupsafe","__pycache__")
    for item in packages.iterdir():
        if any(item.name==name or item.name.startswith(name+"-") for name in exclude): continue
        if item.is_dir(): shutil.copytree(item,dest/item.name,ignore=IGNORE)
        elif item.suffix not in (".pyc",".pth"): shutil.copy2(item,dest/item.name)
    icon=b""
    for size,code in [(16,b"icp4"),(32,b"icp5"),(64,b"icp6"),(128,b"ic07"),(256,b"ic08"),(512,b"ic09"),(1024,b"ic10")]:
        part=icon_png(size); icon+=code+struct.pack(">I",len(part)+8)+part
    (resources/"MusicAnalysisLab.icns").write_bytes(b"icns"+struct.pack(">I",len(icon)+8)+icon)
    info={"CFBundleIdentifier":IDENTIFIER,"CFBundleName":TITLE,"CFBundleDisplayName":TITLE,"CFBundleExecutable":binary.name,
          "CFBundlePackageType":"APPL","CFBundleInfoDictionaryVersion":"6.0","CFBundleShortVersionString":"1.4.0",
          "CFBundleVersion":"11","CFBundleIconFile":"MusicAnalysisLab.icns","LSMinimumSystemVersion":"14.0",
          "CFBundleDevelopmentRegion":"ko","LSApplicationCategoryType":"public.app-category.music","NSHighResolutionCapable":True,
          "CFBundleDocumentTypes":[{"CFBundleTypeName":"Audio","CFBundleTypeRole":"Viewer","LSHandlerRank":"Alternate","LSItemContentTypes":MIME}]}
    (content/"Info.plist").write_bytes(plistlib.dumps(info))
    subprocess.run(["swiftc","-swift-version","5","-O","-target","arm64-apple-macos14.0","-module-cache-path",str(scratch/"modules"),
                    *map(str,sorted((ROOT/"Sources").glob("*.swift"))),"-o",str(binary)],check=True)
    # Newly assembled bundles must not carry Finder display metadata from copied files.
    for attr in ("com.apple.FinderInfo","com.apple.ResourceFork"):
        subprocess.run(["xattr","-dr",attr,str(destination)],check=False,stderr=subprocess.DEVNULL)
    subprocess.run(["codesign","--verbose=4","--force","--sign","-","--timestamp=none",str(destination)],check=True)
    subprocess.run(["codesign","--verify","--deep","--strict",str(destination)],check=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    output=args.output.resolve()
    if output.exists(): parser.error("Choose a new output path.")
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="music-analysis-app-build-") as tmp:
        staging=Path(tmp)/(TITLE+".app")
        build(staging,Path(tmp))
        if output.suffix.lower() == ".zip":
            subprocess.run(["ditto","-c","-k","--keepParent",str(staging),str(output)],check=True)
        else:
            # Copy to a local Applications directory; synced folders may attach FinderInfo.
            shutil.copytree(staging,output,copy_function=shutil.copyfile)
            for path in staging.rglob("*"):
                if path.is_file():
                    (output/path.relative_to(staging)).chmod(path.stat().st_mode & 0o777)
            subprocess.run(["codesign","--verify","--deep","--strict",str(output)],check=True)
    print(output)
