import time
from flask import Flask, jsonify, render_template

app = Flask(__name__)

DEFAULT_DURATION = 600  # 10 minutes in seconds

timer = {
    "state": "idle",       # "idle", "running", "paused", "finished"
    "remaining": DEFAULT_DURATION,
    "end_time": None,
}


def get_remaining():
    if timer["state"] == "running" and timer["end_time"] is not None:
        left = timer["end_time"] - time.time()
        if left <= 0:
            timer["state"] = "finished"
            timer["remaining"] = 0
            timer["end_time"] = None
            return 0.0
        return left
    return timer["remaining"]


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/state")
def state():
    rem = get_remaining()
    return jsonify({
        "state": timer["state"],
        "remaining": rem,
        "server_time": time.time(),
    })


@app.route("/toggle", methods=["POST"])
def toggle():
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
    timer["state"] = "idle"
    timer["remaining"] = DEFAULT_DURATION
    timer["end_time"] = None
    return state()


if __name__ == "__main__":
    # threaded=True ensures smooth handling when TV + multiple phones poll at once
    app.run(host="0.0.0.0", port=5000, threaded=True)
