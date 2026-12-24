const slots = ["m1", "m2", "s1", "s2"];
const cards = Object.fromEntries(
  slots.map((s) => [s, document.querySelector(`[data-slot="${s}"]`)])
);
const toggleBtn = document.getElementById("toggle-btn");
const resetBtn = document.getElementById("reset-btn");
const btnLabel = document.getElementById("btn-label");
const bgmPlayer = document.getElementById("bgm-player");
const timesupPlayer = document.getElementById("timesup-player");

const BGM_BASE_VOLUME = 0.85;
const FADE_WINDOW_SEC = 2.5;

let appState = "idle";
let prevAppState = "idle";
let syncedRemaining = 600;
let lastSyncLocal = performance.now();

const slotState = {
  m1: { char: "1", folding: false, pendingChar: null },
  m2: { char: "0", folding: false, pendingChar: null },
  s1: { char: "0", folding: false, pendingChar: null },
  s2: { char: "0", folding: false, pendingChar: null },
};

// --- Optional Audio & Volume Taper ---
let playlist = [];
let trackIndex = 0;

async function loadPlaylist() {
  try {
    const res = await fetch("/songs", { cache: "no-store" });
    if (res.ok) {
      playlist = await res.json();
    }
  } catch (_) {
    playlist = [];
  }
}

function playTrackAt(index) {
  if (!playlist.length) return;
  trackIndex = ((index % playlist.length) + playlist.length) % playlist.length;
  const filename = playlist[trackIndex];
  bgmPlayer.src = `/static/songs/${encodeURIComponent(filename)}`;
  bgmPlayer.load();
  bgmPlayer.volume = BGM_BASE_VOLUME;
  bgmPlayer.play().catch(() => {});
}

bgmPlayer.addEventListener("ended", () => {
  if (appState === "running" && playlist.length) {
    playTrackAt(trackIndex + 1);
  }
});

function triggerTimesUpSound() {
  try {
    timesupPlayer.currentTime = 0;
    timesupPlayer.play().catch(() => {});
  } catch (_) {}
}

function updateBgmVolume(displaySeconds) {
  if (!playlist.length || bgmPlayer.paused) return;

  if (appState === "running" && displaySeconds <= FADE_WINDOW_SEC) {
    const ratio = Math.max(0, displaySeconds / FADE_WINDOW_SEC);
    bgmPlayer.volume = BGM_BASE_VOLUME * ratio;
  } else {
    bgmPlayer.volume = BGM_BASE_VOLUME;
  }
}

function syncAudioWithState(newState) {
  if (newState === "running") {
    if (playlist.length) {
      if (!bgmPlayer.getAttribute("src")) {
        playTrackAt(trackIndex);
      } else {
        bgmPlayer.volume = BGM_BASE_VOLUME;
        if (bgmPlayer.paused) {
          bgmPlayer.play().catch(() => {});
        }
      }
    }
  } else if (newState === "paused") {
    bgmPlayer.pause();
  } else if (newState === "idle") {
    bgmPlayer.pause();
    bgmPlayer.removeAttribute("src");
    bgmPlayer.load();
    bgmPlayer.volume = BGM_BASE_VOLUME;
    trackIndex = 0;
  } else if (newState === "finished") {
    bgmPlayer.pause();
    bgmPlayer.removeAttribute("src");
    bgmPlayer.load();
    bgmPlayer.volume = BGM_BASE_VOLUME;
    trackIndex = 0;
    if (prevAppState !== "finished") {
      triggerTimesUpSound();
    }
  }
  prevAppState = newState;
}

// --- Server Sync ---
function applyState(data) {
  appState = data.state;
  syncedRemaining = data.remaining;
  lastSyncLocal = performance.now();

  if (appState === "running") {
    btnLabel.textContent = "PAUSE";
  } else if (appState === "paused") {
    btnLabel.textContent = "RESUME";
  } else if (appState === "finished") {
    btnLabel.textContent = "RESET";
  } else {
    btnLabel.textContent = "START";
  }
  syncAudioWithState(appState);
}

async function pollServer() {
  try {
    const res = await fetch("/state", { cache: "no-store" });
    if (res.ok) {
      applyState(await res.json());
    }
  } catch (_) {}
}

toggleBtn.addEventListener("click", async () => {
  const res = await fetch("/toggle", { method: "POST" });
  if (res.ok) applyState(await res.json());
});

resetBtn.addEventListener("click", async () => {
  const res = await fetch("/reset", { method: "POST" });
  if (res.ok) applyState(await res.json());
});

// --- Midpoint Flip Logic ---
function formatClockParts(secondsFloat) {
  const whole = Math.max(0, Math.ceil(secondsFloat));
  const mins = String(Math.floor(whole / 60)).padStart(2, "0");
  const secs = String(whole % 60).padStart(2, "0");
  return { whole, digits: [mins[0], mins[1], secs[0], secs[1]] };
}

function getFoldDurationMs(whole) {
  if (appState === "running" && whole <= 10 && whole > 0) return 280;
  if (appState === "running" && whole <= 60 && whole > 10) return 340;
  return 420;
}

function startFold(key, nextChar, durationMs) {
  const st = slotState[key];
  const card = cards[key];
  st.folding = true;
  st.pendingChar = nextChar;
  card.style.setProperty("--flip-duration", `${durationMs}ms`);
  card.classList.remove("folding");
  void card.offsetWidth;
  card.classList.add("folding");

  setTimeout(() => {
    card.classList.remove("folding");
    st.folding = false;
    if (st.pendingChar !== null) {
      card.querySelector(".digit-value").textContent = st.pendingChar;
      st.char = st.pendingChar;
      st.pendingChar = null;
    }
  }, durationMs + 20);
}

function setInstant(key, char) {
  const st = slotState[key];
  const card = cards[key];
  card.classList.remove("folding");
  st.folding = false;
  st.pendingChar = null;
  st.char = char;
  card.querySelector(".digit-value").textContent = char;
}

// --- Progressive Snow Weather Profile ---
function getWeatherProfile(displaySeconds) {
  if (appState !== "running") {
    return { speedMult: 0.8, wind: 0.15, gust: 0.12 };
  }
  if (displaySeconds > 300) {
    // First 5 minutes: gentle snow
    return { speedMult: 0.75, wind: 0.15, gust: 0.12 };
  }
  if (displaySeconds > 240) {
    // 5:00 -> 4:00 left
    return { speedMult: 1.0, wind: 0.45, gust: 0.25 };
  }
  if (displaySeconds > 180) {
    // 4:00 -> 3:00 left
    return { speedMult: 1.3, wind: 0.85, gust: 0.4 };
  }
  if (displaySeconds > 120) {
    // 3:00 -> 2:00 left
    return { speedMult: 1.65, wind: 1.35, gust: 0.55 };
  }
  if (displaySeconds > 60) {
    // 2:00 -> 1:00 left
    return { speedMult: 2.05, wind: 1.9, gust: 0.7 };
  }
  if (displaySeconds > 10) {
    // Final minute: brisk storm
    return { speedMult: 2.55, wind: 2.6, gust: 0.9 };
  }
  // Final 10 seconds: near-blizzard
  return { speedMult: 3.2, wind: 3.5, gust: 1.2 };
}

let currentDisplaySeconds = 600;

function updateDisplay() {
  let displaySeconds = syncedRemaining;
  if (appState === "running") {
    const elapsed = (performance.now() - lastSyncLocal) / 1000;
    displaySeconds = Math.max(0, syncedRemaining - elapsed);
  }
  currentDisplaySeconds = displaySeconds;
  updateBgmVolume(displaySeconds);

  const { whole, digits } = formatClockParts(displaySeconds);
  if (whole <= 0 && appState === "running") {
    appState = "finished";
    btnLabel.textContent = "RESET";
    syncAudioWithState("finished");
  }

  const foldMs = getFoldDurationMs(whole);
  const halfSec = foldMs / 2000;

  const nextWhole = Math.max(0, whole - 1);
  const approachingNextTick =
    appState === "running" &&
    whole > 0 &&
    displaySeconds - nextWhole <= halfSec;

  const { digits: upcomingDigits } = formatClockParts(nextWhole);

  slots.forEach((key, idx) => {
    const st = slotState[key];
    const targetNow = digits[idx];
    const targetNext = upcomingDigits[idx];

    if (appState !== "running") {
      if (st.char !== targetNow) setInstant(key, targetNow);
      return;
    }

    if (st.folding && st.pendingChar !== null && st.char !== targetNow) {
      cards[key].querySelector(".digit-value").textContent = targetNow;
      st.char = targetNow;
      st.pendingChar = null;
    }

    if (!st.folding && st.char === targetNow && targetNext !== targetNow && approachingNextTick) {
      startFold(key, targetNext, foldMs);
    } else if (!st.folding && st.char !== targetNow) {
      setInstant(key, targetNow);
    }
  });

  document.body.classList.toggle("state-finished", appState === "finished");
  document.body.classList.toggle(
    "phase-final-minute",
    appState === "running" && whole <= 60 && whole > 10
  );
  document.body.classList.toggle(
    "phase-final-ten",
    appState === "running" && whole <= 10 && whole > 0
  );

  requestAnimationFrame(updateDisplay);
}

// --- Pre-Rendered Snowflake Sprite + Snow Dots ---
const canvas = document.getElementById("snow-canvas");
const ctx = canvas.getContext("2d");
const flakeSprite = document.createElement("canvas");
flakeSprite.width = 32;
flakeSprite.height = 32;
let particles = [];

function buildFlakeSprite() {
  const fctx = flakeSprite.getContext("2d");
  fctx.clearRect(0, 0, 32, 32);
  fctx.save();
  fctx.translate(16, 16);
  fctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  fctx.lineWidth = 2;
  fctx.lineCap = "round";

  for (let arm = 0; arm < 6; arm++) {
    fctx.rotate(Math.PI / 3);
    fctx.beginPath();
    fctx.moveTo(0, 0);
    fctx.lineTo(0, -13);
    fctx.moveTo(0, -8);
    fctx.lineTo(-4, -11.5);
    fctx.moveTo(0, -8);
    fctx.lineTo(4, -11.5);
    fctx.stroke();
  }
  fctx.restore();
}

function buildParticles() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const totalCount = canvas.width >= 1280 ? 90 : 65;
  const bigScreenBoost = canvas.width >= 1280 ? 1.25 : 1.0;

  particles = Array.from({ length: totalCount }, (_, i) => {
    const isFlake = i % 4 === 0;
    return {
      isFlake,
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      size: (isFlake ? Math.random() * 10 + 12 : Math.random() * 5 + 3) * bigScreenBoost,
      baseSpeed: (Math.random() * 1.1 + 0.45) * (isFlake ? 0.85 : 1.05),
      drift: Math.random() * 0.5 - 0.25,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.015,
      phase: Math.random() * Math.PI * 2,
      alpha: Math.random() * 0.4 + 0.45,
    };
  });
}

function drawSnow(nowMs) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const weather = getWeatherProfile(currentDisplaySeconds);
  const gustWave = Math.sin(nowMs * 0.0012) * weather.gust;

  for (const p of particles) {
    ctx.globalAlpha = p.alpha;
    if (p.isFlake) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.drawImage(flakeSprite, -p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
      p.angle += p.spin * weather.speedMult;
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const sway = Math.sin(nowMs * 0.002 + p.phase) * (0.25 + weather.gust * 0.35);
    p.y += p.baseSpeed * weather.speedMult;
    p.x += p.drift + weather.wind + gustWave + sway;

    if (p.y > canvas.height + 28) {
      p.y = -28;
      p.x = Math.random() * (canvas.width + 180) - 90;
    }
    if (p.x > canvas.width + 32) {
      p.x = -32;
    } else if (p.x < -32) {
      p.x = canvas.width + 32;
    }
  }

  ctx.globalAlpha = 1;
  requestAnimationFrame(drawSnow);
}

window.addEventListener("resize", buildParticles);
buildFlakeSprite();
buildParticles();

(async function init() {
  await loadPlaylist();
  await pollServer();
  setInterval(pollServer, 1000);
})();
updateDisplay();
requestAnimationFrame(drawSnow);
