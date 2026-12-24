import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from flask import Flask, jsonify, render_template

app = Flask(__name__)

BASE_DIR = Path(__file__).resolve().parent
SONGS_DIR = BASE_DIR / "static" / "songs"
AUDIO_EXTS = {".mp3", ".ogg", ".wav", ".m4a"}

DEFAULT_DURATION = 600  # 10 minutes

timer = {
    "state": "idle",       # "idle", "running", "paused", "finished"
    "remaining": DEFAULT_DURATION,
    "end_time": None,
}


def keep_display_awake():
    """Best-effort nudge so Ubuntu Desktop + HDMI/DPMS don't blank mid-game."""
    env = os.environ.copy()
    env.setdefault("DISPLAY", ":0")
    try:
        if shutil.which("xset"):
            subprocess.run(
                ["xset", "s", "reset"],
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=1,
            )
    except Exception:
        pass


def get_remaining():
    if timer["state"] == "running" and timer["end_time"] is not None:
        left = timer["end_time"] - time.time()
        if left <= 0:
            timer["state"] = "finished"
            timer["remaining"] = 0.0
            timer["end_time"] = None
            return 0.0
        return left
    return timer["remaining"]


def song_sort_key(path: Path):
    match = re.search(r"LoFiChristmas(\d+)", path.stem, re.IGNORECASE)
    if match:
        return (0, int(match.group(1)), path.name.lower())
    return (1, 0, path.name.lower())


@app.route("/")
@app.route("/rollin-with-my-snomies")
def index():
    keep_display_awake()
    return render_template("index.html")


@app.route("/state")
def state():
    rem = get_remaining()
    if timer["state"] == "running":
        keep_display_awake()
    return jsonify({
        "state": timer["state"],
        "remaining": rem,
        "server_time": time.time(),
    })


@app.route("/songs")
def list_songs():
    if not SONGS_DIR.exists() or not SONGS_DIR.is_dir():
        return jsonify([])
    files = sorted(
        (f for f in SONGS_DIR.iterdir() if f.is_file() and f.suffix.lower() in AUDIO_EXTS),
        key=song_sort_key,
    )
    return jsonify([f.name for f in files])


@app.route("/toggle", methods=["POST"])
def toggle():
    keep_display_awake()
    rem = get_remaining()
    if timer["state"] == "running":
        timer["state"] = "paused"
        timer["remaining"] = rem
        timer["end_time"] = None
    elif timer["state"] in ("idle", "paused"):
        timer["state"] = "running"
        timer["end_time"] = time.time() + rem
    elif timer["state"] == "finished":
        timer["state"] = "idle"
        timer["remaining"] = DEFAULT_DURATION
        timer["end_time"] = None
    return state()


@app.route("/reset", methods=["POST"])
def reset():
    keep_display_awake()
    timer["state"] = "idle"
    timer["remaining"] = DEFAULT_DURATION
    timer["end_time"] = None
    return state()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, threaded=True)
