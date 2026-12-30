"""download the raw recordings listed in sources.json into audio-src/.

usage: python3 scripts/audio/fetch_sources.py
the files are big (about 600 MB) and gitignored. only the processed loops in
static/sounds/race/ are committed.
"""
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
DEST = os.path.join(ROOT, "audio-src")


def download(url, path):
    """a dropped connection reads like the end of the file, so the size is
    checked before the recording counts as there"""
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
    tmp = path + ".part"
    with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
        size = r.headers.get("Content-Length")
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
        got = f.tell()
    if size is not None and got != int(size):
        os.remove(tmp)
        raise OSError(f"{url} stopped at {got} of {size} bytes, run it again")
    os.replace(tmp, path)


def main():
    meta = json.load(open(os.path.join(HERE, "sources.json")))
    for rel, info in meta["files"].items():
        path = os.path.join(DEST, rel)
        if os.path.exists(path) and os.path.getsize(path) > 0:
            print("have", rel)
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        print("get ", rel, flush=True)
        download(info["url"], path)


if __name__ == "__main__":
    sys.exit(main())
