// Converts Resolve's playhead timecode to the absolute frame numbers that
// TimelineItem.GetStart()/GetEnd() use.
function tcToFrame(tc, fps, dropFrame) {
  const m = /^(\d+):(\d+):(\d+)[:;.,](\d+)$/.exec(String(tc).trim());
  if (!m) return null;
  const [h, min, s, f] = m.slice(1).map(Number);
  const nominal = Math.round(fps);
  let frames = ((h * 60 + min) * 60 + s) * nominal + f;
  if (dropFrame) {
    // 29.97 drops 2 frame numbers each minute except every 10th; 59.94 drops 4.
    const drop = Math.round(nominal / 15);
    const minutes = h * 60 + min;
    frames -= drop * (minutes - Math.floor(minutes / 10));
  }
  return frames;
}

// Odwrotność tcToFrame.
function frameToTc(frame, fps, dropFrame) {
  const nominal = Math.round(fps);
  let n = Math.max(0, Math.round(frame));
  if (dropFrame) {
    const drop = Math.round(nominal / 15);
    const perMinute = nominal * 60 - drop;
    const perTen = perMinute * 10 + drop;
    const tens = Math.floor(n / perTen);
    const rest = n % perTen;
    n += drop * (9 * tens + (rest >= nominal * 60 ? Math.floor((rest - drop) / perMinute) : 0));
  }
  const s = Math.floor(n / nominal);
  const two = (v) => String(v).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}${dropFrame ? ';' : ':'}${two(n % nominal)}`;
}

module.exports = { tcToFrame, frameToTc };
