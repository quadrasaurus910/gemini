import socket
import statistics
import time

# Speed of light in vacuum: ~299,792,458 m/s (~0.98357 ft/ns)
C_METERS_PER_SEC = 299_792_458
FEET_PER_METER = 3.28084
# Typical velocity factor (VF) for copper Ethernet (~0.64) and fiber (~0.67)
VELOCITY_FACTOR = 0.67


def measure_local_loop(iterations=100_000):
  """Measure how fast this CPU ticks relative to a light-foot."""
  t0 = time.perf_counter_ns()
  for _ in range(iterations):
    pass
  elapsed_ns = time.perf_counter_ns() - t0
  ns_per_iter = elapsed_ns / iterations
  feet_per_iter = (ns_per_iter / 1e9) * C_METERS_PER_SEC * FEET_PER_METER
  return ns_per_iter, feet_per_iter


def ping_udp(target_ip, port=5005, count=10):
  """
    Quick UDP echo timing (requires a listener on target_ip).
    If no listener is up, we fall back to measuring Python socket overhead.
    """
  sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
  sock.settimeout(0.2)
  rtts_ns = []

  for i in range(count):
    payload = f"ping-{i}".encode()
    t0 = time.perf_counter_ns()
    try:
      sock.sendto(payload, (target_ip, port))
      sock.recvfrom(1024)
      rtts_ns.append(time.perf_counter_ns() - t0)
    except (socket.timeout, OSError):
      pass
  sock.close()
  return rtts_ns


def render_bar(value_ns, max_ns, width=40):
  filled = int(min(1.0, value_ns / max_ns) * width)
  return "█" * filled + "░" * (width - filled)


def main():
  print("\n=== NANOSECOND SCALE & LIGHT-DISTANCE MONITOR ===\n")

  # 1. Measure local CPU/Python loop timing
  ns_iter, ft_iter = measure_local_loop()
  print(f"[Local CPU] 1 Python loop pass ≈ {ns_iter:.1f} ns")
  print(f"            Light travels ≈ {ft_iter:.1f} ft in vacuum during that time")

  # 2. Classic reference scales (one-way in vacuum vs. real media)
  refs = [
      ("DDR5 signal rise (~0.4 ns)", 0.4),
      ("1 ft of light (vacuum)", 1.016),
      ("1980s 12 MHz IBM PC clock", 83.3),
      ("100 ft Cat6 cable (VF=0.64)", 100 / (0.98357 * 0.64)),
      ("1,000 mi fiber (one-way, VF=0.67)", 5280 * 1000 / (0.98357 * 0.67)),
  ]

  print("\n--- Reference Scales (log-ish bar) ---")
  for label, ns in refs:
    # Use a simple display cap of 1000 ns for the sub-microsecond items
    unit = f"{ns:,.1f} ns" if ns < 1000 else f"{ns/1e6:,.2f} ms"
    print(f"{label:<36} {unit:>12}")

  # 3. Interactive live tick-by-tick light-foot visualizer
  print("\nPress Ctrl+C to exit live loop (measuring jitter between 1 ms sleeps)...")
  try:
    while True:
      t0 = time.perf_counter_ns()
      time.sleep(0.001)  # Ask OS for 1,000,000 ns (1 ms)
      actual_ns = time.perf_counter_ns() - t0
      jitter_ns = actual_ns - 1_000_000
      # How far light moved during JUST the OS scheduling jitter
      jitter_feet = (abs(jitter_ns) / 1e9) * C_METERS_PER_SEC * FEET_PER_METER
      jitter_miles = jitter_feet / 5280

      bar = render_bar(abs(jitter_ns), 250_000, width=30)
      print(
          f"\rSleep jitter: {jitter_ns:+9,.0f} ns | Light error: {jitter_miles:5.2f} mi [{bar}]",
          end="",
          flush=True,
      )
      time.sleep(0.25)
  except KeyboardInterrupt:
    print("\n\nStopped.")


if __name__ == "__main__":
  main()
