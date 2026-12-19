const slots = ["m1", "m2", "s1", "s2"];
const cards = Object.fromEntries(
  slots.map((s) => [s, document.querySelector(`[data-slot="${s}"]`)])
);
const toggleBtn = document.getElementById("toggle-btn");
const resetBtn = document.getElementById("reset-btn");
const btnLabel = document.getElementById("btn-label");
const bgmPlayer = document.getElementById("bgm-player");
const timesupPlayer = document.getElementById("timesup-player");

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

// --- Optional Audio ---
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

function playCurrentTrack() {
  if (!playlist.length) return;
  const filename = playlist[trackIndex % playlist.length];
  bgmPlayer.src = `/static/songs/${encodeURIComponent(filename)}`;
  bgmPlayer.play().catch(() => {});
}

bgmPlayer.addEventListener("ended", () => {
  if (appState === "running" && playlist.length) {
    trackIndex = (trackIndex + 1) % playlist.length;
    playCurrentTrack();
  }
});

function triggerTimesUpSound() {
  try {
    timesupPlayer.currentTime = 0;
    timesupPlayer.play().catch(() => {});
  } catch (_) {}
}

function syncAudioWithState(newState) {
  if (newState === "running") {
    if (playlist.length) {
      if (!bgmPlayer.src) {
        playCurrentTrack();
      } else if (bgmPlayer.paused) {
        bgmPlayer.play().catch(() => {});
      }
    }
  } else if (newState === "paused") {
    bgmPlayer.pause();
  } else if (newState === "idle") {
    bgmPlayer.pause();
    bgmPlayer.currentTime = 0;
  } else if (newState === "finished") {
    bgmPlayer.pause();
    bgmPlayer.currentTime = 0;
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

function updateDisplay() {
  let displaySeconds = syncedRemaining;
  if (appState === "running") {
    const elapsed = (performance.now() - lastSyncLocal) / 1000;
    displaySeconds = Math.max(0, syncedRemaining - elapsed);
  }

  const { whole, digits } = formatClockParts(displaySeconds);
  if (whole <= 0 && appState === "running") {
    appState = "finished";
    btnLabel.textContent = "RESET";
    syncAudioWithState("finished");
  }

  const foldMs = getFoldDurationMs(whole);
  const halfSec = foldMs / 2000;

  // Check if we're within half a fold duration before the next second tick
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

    // If a fold was started early and we've crossed into the new second (midpoint), swap text!
    if (st.folding && st.pendingChar !== null && st.char !== targetNow) {
      cards[key].querySelector(".digit-value").textContent = targetNow;
      st.char = targetNow;
      st.pendingChar = null;
    }

    // Start fold half a fold-duration before the upcoming change so midpoint hits on the tick
    if (!st.folding && st.char === targetNow && targetNext !== targetNow && approachingNextTick) {
      startFold(key, targetNext, foldMs);
    } else if (!st.folding && st.char !== targetNow) {
      // Fallback if page just loaded mid-second or jumped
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

// --- Snow Dots + Drawn Snowflakes ---
const canvas = document.getElementById("snow-canvas");
const ctx = canvas.getContext("2d");
let particles = [];

function buildParticles() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  // Scale density nicely for phones, tablets, and large widescreen TVs
  const areaScale = (canvas.width * canvas.height) / (1280 * 720);
  const totalCount = Math.min(260, Math.max(80, Math.round(115 * areaScale)));

  particles = Array.from({ length: totalCount }, (_, i) => {
    const isFlake = i % 4 === 0; // ~25% crisp 6-arm snowflakes, ~75% soft snow dots
    const bigScreenBoost = canvas.width >= 1280 ? 1.35 : 1.0;
    return {
      isFlake,
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: (isFlake ? Math.random() * 5 + 4.5 : Math.random() * 3.2 + 1.4) * bigScreenBoost,
      speed: (Math.random() * 1.3 + 0.45) * (isFlake ? 0.85 : 1.05),
      drift: Math.random() * 0.7 - 0.35,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.02,
      alpha: Math.random() * 0.45 + 0.45,
    };
  });
}

function drawSixArmSnowflake(p) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  ctx.strokeStyle = `rgba(255, 255, 255, ${p.alpha})`;
  ctx.lineWidth = Math.max(1.2, p.r * 0.22);
  ctx.lineCap = "round";

  for (let arm = 0; arm < 6; arm++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -p.r);
    // Small V branches near tip
    const branchY = -p.r * 0.62;
    const branchLen = p.r * 0.32;
    ctx.moveTo(0, branchY);
    ctx.lineTo(-branchLen * 0.7, branchY - branchLen * 0.7);
    ctx.moveTo(0, branchY);
    ctx.lineTo(branchLen * 0.7, branchY - branchLen * 0.7);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSnow() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const p of particles) {
    if (p.isFlake) {
      drawSixArmSnowflake(p);
      p.angle += p.spin;
    } else {
      ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    p.y += p.speed;
    p.x += p.drift + Math.sin(p.angle) * 0.25;

    if (p.y > canvas.height + 16) {
      p.y = -16;
      p.x = Math.random() * canvas.width;
    }
    if (p.x > canvas.width + 16) p.x = -16;
    if (p.x < -16) p.x = canvas.width + 16;
  }

  requestAnimationFrame(drawSnow);
}

window.addEventListener("resize", buildParticles);
buildParticles();
loadPlaylist();
pollServer();
setInterval(pollServer, 500);
updateDisplay();
drawSnow();
