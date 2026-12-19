const cards = {
  m1: document.querySelector('[data-slot="m1"]'),
  m2: document.querySelector('[data-slot="m2"]'),
  s1: document.querySelector('[data-slot="s1"]'),
  s2: document.querySelector('[data-slot="s2"]'),
};
const toggleBtn = document.getElementById("toggle-btn");
const resetBtn = document.getElementById("reset-btn");
const btnLabel = document.getElementById("btn-label");

let appState = "idle";
let syncedRemaining = 600;
let lastSyncLocal = performance.now();
let lastDigits = ["1", "0", "0", "0"];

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
}

async function pollServer() {
  try {
    const res = await fetch("/state", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      applyState(data);
    }
  } catch (err) {
    console.warn("Sync retry...", err);
  }
}

toggleBtn.addEventListener("click", async () => {
  const res = await fetch("/toggle", { method: "POST" });
  if (res.ok) applyState(await res.json());
});

resetBtn.addEventListener("click", async () => {
  const res = await fetch("/reset", { method: "POST" });
  if (res.ok) applyState(await res.json());
});

function setDigit(key, index, value) {
  if (lastDigits[index] === value) return;
  lastDigits[index] = value;

  const card = cards[key];
  card.classList.remove("flipping");
  void card.offsetWidth; // Force reflow so animation restarts cleanly
  card.querySelector("span").textContent = value;
  card.classList.add("flipping");
}

function updateDisplay() {
  let displaySeconds = syncedRemaining;
  if (appState === "running") {
    const elapsed = (performance.now() - lastSyncLocal) / 1000;
    displaySeconds = Math.max(0, syncedRemaining - elapsed);
  }

  const whole = Math.ceil(displaySeconds);
  if (whole <= 0 && appState === "running") {
    appState = "finished";
    btnLabel.textContent = "RESET";
  }

  const mins = String(Math.floor(whole / 60)).padStart(2, "0");
  const secs = String(whole % 60).padStart(2, "0");

  setDigit("m1", 0, mins[0]);
  setDigit("m2", 1, mins[1]);
  setDigit("s1", 2, secs[0]);
  setDigit("s2", 3, secs[1]);

  // Visual escalation classes
  document.body.classList.toggle("state-finished", appState === "finished");
  document.body.classList.toggle("phase-final-minute", appState === "running" && whole <= 60 && whole > 10);
  document.body.classList.toggle("phase-final-ten", appState === "running" && whole <= 10 && whole > 0);

  requestAnimationFrame(updateDisplay);
}

// --- Snow Canvas ---
const canvas = document.getElementById("snow-canvas");
const ctx = canvas.getContext("2d");
let flakes = [];

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

for (let i = 0; i < 85; i++) {
  flakes.push({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: Math.random() * 3.2 + 1.2,
    speed: Math.random() * 1.4 + 0.45,
    drift: Math.random() * 0.6 - 0.3,
  });
}

function drawSnow() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.beginPath();
  for (const f of flakes) {
    ctx.moveTo(f.x, f.y);
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    f.y += f.speed;
    f.x += f.drift;
    if (f.y > canvas.height) {
      f.y = -5;
      f.x = Math.random() * canvas.width;
    }
    if (f.x > canvas.width) f.x = 0;
    if (f.x < 0) f.x = canvas.width;
  }
  ctx.fill();
  requestAnimationFrame(drawSnow);
}

pollServer();
setInterval(pollServer, 500);
updateDisplay();
drawSnow();
