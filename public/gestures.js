// Keep both contacts on the same canvas, even when a finger leaves it.
export function gestures(canvas, drag, pinch, tap, pan) {
  const contacts = new Map();
  let pair,
    frame,
    multiple = false,
    start;
  function readPair() {
    const [a, b] = contacts.values();
    return {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }
  // Apply both pointer updates together so parallel movement doesn't pulse the scale.
  function flush() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!pair || contacts.size !== 2) return;
    const next = readPair();
    const dx = next.x - pair.x,
      dy = next.y - pair.y;
    if (Math.hypot(dx, dy) >= 1.5) {
      pan?.(dx, dy);
      pair.x = next.x;
      pair.y = next.y;
    }
    if (Math.min(pair.distance, next.distance) < 8)
      pair.distance = next.distance;
    else if (Math.abs(next.distance - pair.distance) >= 2) {
      pinch(next.distance / pair.distance);
      pair.distance = next.distance;
    }
  }
  canvas.style.touchAction = "none";
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    if (!contacts.size) {
      multiple = false;
      start = e;
    } else multiple = true;
    if (e.isTrusted) canvas.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId, e);
    pair = contacts.size === 2 ? readPair() : null;
  };
  canvas.onpointermove = (e) => {
    const prev = contacts.get(e.pointerId);
    if (!prev) return;
    contacts.set(e.pointerId, e);
    if (contacts.size === 2) {
      if (!frame) frame = requestAnimationFrame(flush);
    } else if (!multiple) {
      const dx = e.clientX - prev.clientX,
        dy = e.clientY - prev.clientY;
      if (dx || dy) drag(dx, dy, e);
    }
  };
  function release(e) {
    if (!contacts.has(e.pointerId)) return false;
    flush();
    contacts.delete(e.pointerId);
    pair = contacts.size === 2 ? readPair() : null;
    return true;
  }
  canvas.onpointerup = (e) => {
    if (!release(e)) return;
    if (
      !multiple &&
      Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5
    )
      tap?.(e);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = release;
}
