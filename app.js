const defaults = {
  parameterMode: "length",
  effectiveLength: 233,
  mountingDistance: 215.197,
  overhang: 17.803,
  useIdealOverhang: true,
  nullA: 66,
  nullB: 120.9,
  grooveRadius: 96,
  showProcess: true
};

const record = {
  outer: 146,
  inner: 56,
  label: 48
};

const els = {
  canvas: document.getElementById("geometryCanvas"),
  parameterModes: Array.from(document.querySelectorAll('input[name="parameterMode"]')),
  effectiveLength: document.getElementById("effectiveLength"),
  mountingDistance: document.getElementById("mountingDistance"),
  overhang: document.getElementById("overhang"),
  useIdealOverhang: document.getElementById("useIdealOverhang"),
  nullA: document.getElementById("nullA"),
  nullB: document.getElementById("nullB"),
  grooveRadius: document.getElementById("grooveRadius"),
  radiusReadout: document.getElementById("radiusReadout"),
  showProcess: document.getElementById("showProcess"),
  resetButton: document.getElementById("resetButton"),
  effectiveLengthMetric: document.getElementById("effectiveLengthMetric"),
  mountDistance: document.getElementById("mountDistance"),
  overhangMetric: document.getElementById("overhangMetric"),
  offsetAngle: document.getElementById("offsetAngle"),
  radiusAngle: document.getElementById("radiusAngle"),
  trackingError: document.getElementById("trackingError"),
  statusLabel: document.getElementById("statusLabel"),
  statusValue: document.getElementById("statusValue"),
  formulaStack: document.getElementById("formulaStack")
};

const ctx = els.canvas.getContext("2d");
let view = null;
let dragging = false;
let mathJaxPending = false;

function numberFromInput(input) {
  return Number.parseFloat(input.value);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toDeg(rad) {
  return rad * 180 / Math.PI;
}

function fmt(value, digits = 2) {
  if (!Number.isFinite(value)) return "--";
  return value.toFixed(digits);
}

function fmtMm(value, digits = 1) {
  return `${fmt(value, digits)} mm`;
}

function fmtDeg(value, digits = 2) {
  return `${fmt(toDeg(value), digits)} deg`;
}

function fmtLatexDeg(rad, digits = 3) {
  return rad === null ? "\\text{--}" : `${fmt(toDeg(rad), digits)}^\\circ`;
}

function normalizeAngle(angle) {
  let next = angle;
  while (next <= -Math.PI) next += Math.PI * 2;
  while (next > Math.PI) next -= Math.PI * 2;
  return next;
}

function angleDiff(from, to) {
  return normalizeAngle(to - from);
}

function point(x, y) {
  return { x, y };
}

function getValues() {
  const parameterMode = els.parameterModes.find((input) => input.checked)?.value || defaults.parameterMode;
  return {
    parameterMode,
    effectiveLength: numberFromInput(els.effectiveLength),
    mountingDistance: numberFromInput(els.mountingDistance),
    overhang: numberFromInput(els.overhang),
    useIdealOverhang: els.useIdealOverhang.checked,
    nullA: numberFromInput(els.nullA),
    nullB: numberFromInput(els.nullB),
    grooveRadius: numberFromInput(els.grooveRadius),
    showProcess: els.showProcess.checked
  };
}

function gammaAtRadius(radius, mountingDistance, effectiveLength) {
  if (radius <= 0 || effectiveLength <= 0) return null;
  const raw = (radius * radius + effectiveLength * effectiveLength - mountingDistance * mountingDistance) /
    (2 * radius * effectiveLength);
  if (!Number.isFinite(raw) || raw < -1 || raw > 1) return null;
  return Math.asin(clamp(raw, -1, 1));
}

function stylusFromRadius(radius, mountingDistance, effectiveLength) {
  if (mountingDistance <= 0) return null;
  const x = (radius * radius + mountingDistance * mountingDistance - effectiveLength * effectiveLength) /
    (2 * mountingDistance);
  const ySquared = radius * radius - x * x;
  if (ySquared < -0.001) return null;
  return point(x, -Math.sqrt(Math.max(0, ySquared)));
}

function calculate(values) {
  const mode = values.parameterMode;
  const sourceL = values.effectiveLength;
  const sourceD = values.mountingDistance;
  const manualO = values.overhang;
  const A = values.nullA;
  const B = values.nullB;
  const r = values.grooveRadius;
  const sortedA = Math.min(A, B);
  const sortedB = Math.max(A, B);
  const product = A * B;
  const idealDistanceSquared = sourceL * sourceL - product;
  const idealDistanceFromLength = idealDistanceSquared > 0 ? Math.sqrt(idealDistanceSquared) : null;
  const idealLengthSquared = sourceD * sourceD + product;
  const idealLengthFromDistance = idealLengthSquared > 0 ? Math.sqrt(idealLengthSquared) : null;
  const idealL = mode === "distance" ? idealLengthFromDistance : sourceL;
  const idealD = mode === "distance" ? sourceD : idealDistanceFromLength;
  const idealOverhang = Number.isFinite(idealL) && Number.isFinite(idealD) ? idealL - idealD : null;
  const L = mode === "distance"
    ? (values.useIdealOverhang ? idealLengthFromDistance : sourceD + manualO)
    : sourceL;
  const d = mode === "length"
    ? (values.useIdealOverhang ? idealDistanceFromLength : sourceL - manualO)
    : sourceD;
  const O = Number.isFinite(L) && Number.isFinite(d) ? L - d : NaN;
  const alphaRaw = Number.isFinite(L) ? (A + B) / (2 * L) : NaN;
  const alpha = alphaRaw >= -1 && alphaRaw <= 1 ? Math.asin(alphaRaw) : null;
  const gamma = gammaAtRadius(r, d, L);
  const alphaA = gammaAtRadius(A, d, L);
  const alphaB = gammaAtRadius(B, d, L);
  const stylus = stylusFromRadius(r, d, L);
  const valid = [
    L, O, A, B, r, d
  ].every(Number.isFinite) && L > 0 && d > 0 && A > 0 && B > 0 && r > 0 && alpha !== null;

  return {
    mode,
    L,
    O,
    A,
    B,
    sortedA,
    sortedB,
    r,
    d,
    sourceL,
    sourceD,
    manualO,
    alphaRaw,
    alpha,
    idealL,
    idealD,
    idealDistance: idealD,
    idealOverhang,
    useIdealOverhang: values.useIdealOverhang,
    gamma,
    alphaA,
    alphaB,
    stylus,
    trackingError: alpha !== null && gamma !== null ? alpha - gamma : null,
    valid
  };
}

function setMetric(el, value) {
  el.textContent = value;
}

function resizeCanvas() {
  const rect = els.canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(320, Math.round(rect.width));
  const height = Math.max(320, Math.round(rect.height));

  if (els.canvas.width !== Math.round(width * dpr) || els.canvas.height !== Math.round(height * dpr)) {
    els.canvas.width = Math.round(width * dpr);
    els.canvas.height = Math.round(height * dpr);
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width, height };
}

function makeView(calc, size) {
  const pad = 34;
  const L = Number.isFinite(calc.L) ? calc.L : defaults.effectiveLength;
  const d = Number.isFinite(calc.d) ? calc.d : defaults.effectiveLength - defaults.overhang;
  const maxRecord = record.outer + 28;
  const minX = Math.min(-maxRecord, d - L - 28);
  const maxX = Math.max(maxRecord, d + L + 28);
  const minY = Math.min(-maxRecord, -L - 28);
  const maxY = Math.max(maxRecord + 20, L + 34);
  const worldWidth = maxX - minX;
  const worldHeight = maxY - minY;
  const scale = Math.min((size.width - pad * 2) / worldWidth, (size.height - pad * 2) / worldHeight);
  const safeScale = Math.max(0.05, scale);
  return {
    minX,
    maxX,
    minY,
    maxY,
    scale: safeScale,
    left: (size.width - worldWidth * safeScale) / 2 - minX * safeScale,
    top: (size.height - worldHeight * safeScale) / 2 + maxY * safeScale,
    width: size.width,
    height: size.height
  };
}

function worldToScreen(p) {
  return {
    x: view.left + p.x * view.scale,
    y: view.top - p.y * view.scale
  };
}

function screenToWorld(p) {
  return {
    x: (p.x - view.left) / view.scale,
    y: (view.top - p.y) / view.scale
  };
}

function strokeCircle(center, radius, color, width = 1, dash = []) {
  const c = worldToScreen(center);
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.arc(c.x, c.y, radius * view.scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function fillCircle(center, radius, color) {
  const c = worldToScreen(center);
  ctx.save();
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(c.x, c.y, radius * view.scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawLine(a, b, color, width = 1, dash = []) {
  const start = worldToScreen(a);
  const end = worldToScreen(b);
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.restore();
}

function pointOnAngle(center, angle, length) {
  return point(
    center.x + Math.cos(angle) * length,
    center.y + Math.sin(angle) * length
  );
}

function drawAxis(center, angle, halfLength, color, width = 2, dash = []) {
  drawLine(pointOnAngle(center, angle, -halfLength), pointOnAngle(center, angle, halfLength), color, width, dash);
}

function drawPolygon(points, fill, stroke = null, width = 1) {
  const screenPoints = points.map(worldToScreen);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(screenPoints[0].x, screenPoints[0].y);
  for (let i = 1; i < screenPoints.length; i += 1) {
    ctx.lineTo(screenPoints[i].x, screenPoints[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
  ctx.restore();
}

function roundedRectPath(context, left, top, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  if (typeof context.roundRect === "function") {
    context.roundRect(left, top, width, height, r);
    return;
  }
  context.moveTo(left + r, top);
  context.lineTo(left + width - r, top);
  context.quadraticCurveTo(left + width, top, left + width, top + r);
  context.lineTo(left + width, top + height - r);
  context.quadraticCurveTo(left + width, top + height, left + width - r, top + height);
  context.lineTo(left + r, top + height);
  context.quadraticCurveTo(left, top + height, left, top + height - r);
  context.lineTo(left, top + r);
  context.quadraticCurveTo(left, top, left + r, top);
}

function drawOrientedBox(center, angle, length, width, fill, stroke) {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const nx = -uy;
  const ny = ux;
  const halfLength = length / 2;
  const halfWidth = width / 2;
  drawPolygon([
    point(center.x + ux * halfLength + nx * halfWidth, center.y + uy * halfLength + ny * halfWidth),
    point(center.x - ux * halfLength + nx * halfWidth, center.y - uy * halfLength + ny * halfWidth),
    point(center.x - ux * halfLength - nx * halfWidth, center.y - uy * halfLength - ny * halfWidth),
    point(center.x + ux * halfLength - nx * halfWidth, center.y + uy * halfLength - ny * halfWidth)
  ], fill, stroke);
}

function drawLabel(text, at, options = {}) {
  const p = worldToScreen(at);
  const x = p.x + (options.dx || 0);
  const y = p.y + (options.dy || 0);
  ctx.save();
  ctx.font = options.font || "12px Inter, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = options.align || "center";
  const lines = Array.isArray(text) ? text : [text];
  const widths = lines.map((line) => ctx.measureText(line).width);
  const width = Math.max(...widths) + 14;
  const height = lines.length * 16 + 8;
  let left = x - width / 2;
  if (ctx.textAlign === "left") left = x;
  if (ctx.textAlign === "right") left = x - width;
  const top = y - height / 2;
  ctx.fillStyle = options.fill || "rgba(255, 255, 255, 0.88)";
  ctx.strokeStyle = options.stroke || "rgba(154, 146, 134, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  roundedRectPath(ctx, left, top, width, height, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = options.color || "#202020";
  lines.forEach((line, index) => {
    ctx.fillText(line, x, top + 12 + index * 16);
  });
  ctx.restore();
}

function drawScreenLabel(text, x, y, options = {}) {
  ctx.save();
  ctx.font = options.font || "12px Inter, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const lines = Array.isArray(text) ? text : [text];
  const widths = lines.map((line) => ctx.measureText(line).width);
  const width = Math.max(...widths) + 14;
  const height = lines.length * 16 + 8;
  const safeX = clamp(x, width / 2 + 6, view.width - width / 2 - 6);
  const safeY = clamp(y, height / 2 + 6, view.height - height / 2 - 6);
  const left = safeX - width / 2;
  const top = safeY - height / 2;
  ctx.fillStyle = options.fill || "rgba(255, 255, 255, 0.9)";
  ctx.strokeStyle = options.stroke || "rgba(154, 146, 134, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  roundedRectPath(ctx, left, top, width, height, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = options.color || "#202020";
  lines.forEach((line, index) => {
    ctx.fillText(line, safeX, top + 12 + index * 16);
  });
  ctx.restore();
}

function drawScreenLine(a, b, color, width = 1, dash = []) {
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

function drawScreenCircle(center, radius, fill, stroke = null, width = 1) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
  ctx.restore();
}

function drawLeaderLine(start, end, color) {
  const screenStart = worldToScreen(start);
  const screenEnd = worldToScreen(end);
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([3, 4]);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = color;
  ctx.moveTo(screenStart.x, screenStart.y);
  ctx.lineTo(screenEnd.x, screenEnd.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(screenStart.x, screenStart.y, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawArcLabel(center, radius, from, to, color, label, options = {}) {
  const diff = angleDiff(from, to);
  if (!Number.isFinite(diff) || Math.abs(diff) < 0.01) return;
  const steps = Math.max(8, Math.ceil(Math.abs(diff) / 0.05));
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  for (let i = 0; i <= steps; i += 1) {
    const angle = from + diff * (i / steps);
    const screen = worldToScreen(pointOnAngle(center, angle, radius));
    if (i === 0) ctx.moveTo(screen.x, screen.y);
    else ctx.lineTo(screen.x, screen.y);
  }
  ctx.stroke();
  ctx.restore();

  const mid = from + diff / 2;
  const radial = {
    x: Math.cos(mid),
    y: Math.sin(mid)
  };
  const tangent = {
    x: -radial.y,
    y: radial.x
  };
  const labelDistance = options.labelDistance ?? 36;
  const tangentOffset = options.tangentOffset ?? 0;
  const anchor = pointOnAngle(center, mid, radius);
  const labelPoint = point(
    center.x + radial.x * (radius + labelDistance) + tangent.x * tangentOffset,
    center.y + radial.y * (radius + labelDistance) + tangent.y * tangentOffset
  );
  const leaderEnd = point(
    center.x + radial.x * (radius + labelDistance - 10) + tangent.x * tangentOffset * 0.82,
    center.y + radial.y * (radius + labelDistance - 10) + tangent.y * tangentOffset * 0.82
  );

  drawLeaderLine(anchor, leaderEnd, color);
  drawLabel(label, labelPoint, {
    color,
    fill: "rgba(255,255,255,0.92)",
    font: "11px Inter, sans-serif"
  });
}

function drawScreenAngleArc(center, radius, from, to, color, label, options = {}) {
  const diff = angleDiff(from, to);
  if (!Number.isFinite(diff) || Math.abs(diff) < 0.01) return;
  const settings = typeof options === "number" ? { labelOffset: options } : options;
  const steps = Math.max(8, Math.ceil(Math.abs(diff) / 0.08));
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.7;
  for (let i = 0; i <= steps; i += 1) {
    const angle = from + diff * (i / steps);
    const x = center.x + Math.cos(angle) * radius;
    const y = center.y + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  const mid = from + diff / 2;
  const labelOffset = settings.labelOffset ?? 12;
  const tangentOffset = settings.tangentOffset ?? 0;
  const anchor = {
    x: center.x + Math.cos(mid) * radius,
    y: center.y + Math.sin(mid) * radius
  };
  const labelPoint = settings.labelPoint || {
    x: center.x + Math.cos(mid) * (radius + labelOffset) - Math.sin(mid) * tangentOffset,
    y: center.y + Math.sin(mid) * (radius + labelOffset) + Math.cos(mid) * tangentOffset
  };
  if (settings.leader) {
    drawScreenLine(anchor, labelPoint, color, 1.1, [3, 4]);
    drawScreenCircle(anchor, 2.2, color);
  }
  drawScreenLabel(
    label,
    labelPoint.x,
    labelPoint.y,
    {
      color,
      font: "11px Inter, sans-serif",
      fill: "rgba(255,255,255,0.94)"
    }
  );
}

function drawTriangleInset(calc) {
  if (!calc.stylus || calc.gamma === null) return;

  const boxWidth = clamp(view.width * 0.34, 300, 430);
  const boxHeight = clamp(view.height * 0.36, 260, 350);
  const boxX = view.width > 760 ? view.width - boxWidth - 18 : 16;
  const boxY = 18;
  const padX = 36;
  const topReserve = 52;
  const bottomReserve = 86;
  const spindle = point(0, 0);
  const pivot = point(calc.d, 0);
  const stylus = calc.stylus;
  const minX = Math.min(spindle.x, pivot.x, stylus.x);
  const maxX = Math.max(spindle.x, pivot.x, stylus.x);
  const minY = Math.min(spindle.y, pivot.y, stylus.y);
  const maxY = Math.max(spindle.y, pivot.y, stylus.y);
  const availableWidth = boxWidth - padX * 2;
  const availableHeight = boxHeight - topReserve - bottomReserve;
  const localScale = Math.min(
    availableWidth / Math.max(1, maxX - minX),
    availableHeight / Math.max(1, maxY - minY)
  );
  const offsetX = boxX + (boxWidth - (maxX - minX) * localScale) / 2 - minX * localScale;
  const offsetY = boxY + topReserve + (availableHeight + (maxY - minY) * localScale) / 2 + minY * localScale;
  const toInset = (p) => ({
    x: offsetX + p.x * localScale,
    y: offsetY - p.y * localScale
  });
  const S = toInset(spindle);
  const P = toInset(pivot);
  const N = toInset(stylus);

  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
  ctx.strokeStyle = "rgba(154, 146, 134, 0.5)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  roundedRectPath(ctx, boxX, boxY, boxWidth, boxHeight, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#202020";
  ctx.font = "13px Inter, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("放大三角形：中心軸、轉軸、針尖", boxX + 14, boxY + 18);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(S.x, S.y);
  ctx.lineTo(P.x, P.y);
  ctx.lineTo(N.x, N.y);
  ctx.closePath();
  ctx.fillStyle = "rgba(15, 123, 117, 0.08)";
  ctx.fill();
  ctx.restore();

  drawScreenLine(S, P, "#766f65", 2.2);
  drawScreenLine(P, N, "#20242b", 3);
  drawScreenLine(S, N, "#0f7b75", 2.2);

  const radial = {
    x: N.x - S.x,
    y: N.y - S.y
  };
  const radialLength = Math.hypot(radial.x, radial.y) || 1;
  const tangent = {
    x: -radial.y / radialLength,
    y: radial.x / radialLength
  };
  const tangentA = {
    x: N.x - tangent.x * 54,
    y: N.y - tangent.y * 54
  };
  const tangentB = {
    x: N.x + tangent.x * 54,
    y: N.y + tangent.y * 54
  };
  drawScreenLine(tangentA, tangentB, "#1e71b8", 2, [7, 5]);

  drawScreenCircle(S, 4, "#f7f6f1", "#202020", 1.2);
  drawScreenCircle(P, 4.5, "#20242b");
  drawScreenCircle(N, 4.5, "#ffffff", "#20242b", 1.2);

  const angleToS = Math.atan2(S.y - N.y, S.x - N.x);
  const angleToP = Math.atan2(P.y - N.y, P.x - N.x);
  const tangentAngleA = Math.atan2(tangent.y, tangent.x);
  const tangentAngleB = normalizeAngle(tangentAngleA + Math.PI);
  const tangentAngle = Math.abs(angleDiff(angleToP, tangentAngleA)) < Math.abs(angleDiff(angleToP, tangentAngleB))
    ? tangentAngleA
    : tangentAngleB;

  drawScreenAngleArc(N, 24, angleToP, tangentAngle, "#1e71b8", "gamma", {
    labelOffset: 28
  });
  drawScreenAngleArc(N, 42, angleToP, angleToS, "#777168", "90 - gamma", {
    leader: true,
    labelOffset: 68
  });

  drawScreenLabel("中心軸", S.x - 20, S.y + 24, { color: "#444" });
  drawScreenLabel("轉軸", P.x + 12, P.y + 24, { color: "#20242b" });
  drawScreenLabel("針尖", N.x, N.y - 28, { color: "#20242b" });
  drawScreenLabel(`d = ${fmtMm(calc.d, 1)}`, (S.x + P.x) / 2, S.y + 22, { color: "#766f65" });
  drawScreenLabel(`L = ${fmtMm(calc.L, 1)}`, (P.x + N.x) / 2 + 22, (P.y + N.y) / 2 - 8, { color: "#20242b" });
  const rEdge = {
    x: N.x - S.x,
    y: N.y - S.y
  };
  const rEdgeLength = Math.hypot(rEdge.x, rEdge.y) || 1;
  const rMidpoint = {
    x: (S.x + N.x) / 2,
    y: (S.y + N.y) / 2
  };
  const rNormalA = {
    x: -rEdge.y / rEdgeLength,
    y: rEdge.x / rEdgeLength
  };
  const rNormal = rNormalA.x < 0 ? rNormalA : {
    x: -rNormalA.x,
    y: -rNormalA.y
  };
  drawScreenLabel(
    `r = ${fmtMm(calc.r, 1)}`,
    clamp(rMidpoint.x + rNormal.x * 46, boxX + 84, boxX + boxWidth - 84),
    clamp(rMidpoint.y + rNormal.y * 46, boxY + 68, boxY + boxHeight - 48),
    { color: "#0f7b75" }
  );
  drawScreenLabel(
    `sin gamma = (r^2 + L^2 - d^2) / (2rL)`,
    boxX + boxWidth / 2,
    boxY + boxHeight - 28,
    {
      color: "#202020",
      font: "11px Inter, sans-serif",
      fill: "rgba(249,247,242,0.96)"
    }
  );
}

function drawGrid() {
  const step = 25;
  const startX = Math.floor(view.minX / step) * step;
  const endX = Math.ceil(view.maxX / step) * step;
  const startY = Math.floor(view.minY / step) * step;
  const endY = Math.ceil(view.maxY / step) * step;

  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#eee8df";
  for (let x = startX; x <= endX; x += step) {
    drawLine(point(x, view.minY), point(x, view.maxY), x === 0 ? "#d5cec1" : "#eee8df", x === 0 ? 1.4 : 1);
  }
  for (let y = startY; y <= endY; y += step) {
    drawLine(point(view.minX, y), point(view.maxX, y), y === 0 ? "#d5cec1" : "#eee8df", y === 0 ? 1.4 : 1);
  }
  ctx.restore();
}

function drawRecord() {
  const spindle = point(0, 0);
  fillCircle(spindle, record.outer + 6, "#eee7dd");
  fillCircle(spindle, record.outer, "#282724");
  strokeCircle(spindle, record.outer, "#111", 1.2);
  strokeCircle(spindle, record.inner, "#79746b", 1, [5, 6]);
  fillCircle(spindle, record.label, "#efe1c3");
  strokeCircle(spindle, record.label, "#cdbb95", 1);
  fillCircle(spindle, 3.2, "#f7f6f1");
  strokeCircle(spindle, 3.2, "#333", 1);
  drawLabel("中心軸", point(0, -12), { dy: 18, color: "#444" });
}

function drawDimensionLine(a, b, label, color, offset = 0) {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const normal = angle + Math.PI / 2;
  const aa = pointOnAngle(a, normal, offset);
  const bb = pointOnAngle(b, normal, offset);
  drawLine(aa, bb, color, 1.5);
  drawLine(pointOnAngle(aa, angle + Math.PI / 2, -3), pointOnAngle(aa, angle + Math.PI / 2, 3), color, 1);
  drawLine(pointOnAngle(bb, angle + Math.PI / 2, -3), pointOnAngle(bb, angle + Math.PI / 2, 3), color, 1);
  drawLabel(label, point((aa.x + bb.x) / 2, (aa.y + bb.y) / 2), {
    dy: -12,
    color,
    fill: "rgba(255,255,255,0.9)"
  });
}

function drawNullCircle(radius, color, label, calc) {
  strokeCircle(point(0, 0), radius, color, 2, [7, 6]);
  drawLabel(`${label} ${fmtMm(radius, 1)}`, point(radius / Math.SQRT2, radius / Math.SQRT2), {
    color,
    fill: "rgba(255,255,255,0.92)"
  });

  const nullPoint = stylusFromRadius(radius, calc.d, calc.L);
  if (nullPoint) {
    fillCircle(nullPoint, 2.4, color);
  }
}

function drawTonearm(calc) {
  const spindle = point(0, 0);
  const pivot = point(calc.d, 0);
  const stylus = calc.stylus;
  if (!stylus) return;

  const radialAngle = Math.atan2(stylus.y, stylus.x);
  const tangentAngle = radialAngle + Math.PI / 2;
  const armAxisAngle = Math.atan2(pivot.y - stylus.y, pivot.x - stylus.x);
  const cartridgeAngle = calc.alpha === null ? tangentAngle : armAxisAngle - calc.alpha;
  const error = angleDiff(tangentAngle, cartridgeAngle);

  strokeCircle(spindle, calc.r, "rgba(15, 123, 117, 0.34)", 2);
  drawLine(spindle, stylus, "#6b675f", 1.4, [5, 5]);
  drawLine(pivot, stylus, "#20242b", 5);
  drawLine(pivot, stylus, "#ffffff", 1.2);
  drawAxis(stylus, tangentAngle, 52, "#1e71b8", 2.2, [8, 6]);
  drawAxis(stylus, cartridgeAngle, 42, "#d94343", 2.8);
  drawOrientedBox(pointOnAngle(stylus, cartridgeAngle, 12), cartridgeAngle, 34, 12, "rgba(217,67,67,0.18)", "#d94343");

  fillCircle(pivot, 5, "#20242b");
  strokeCircle(pivot, 9, "#20242b", 1.5);
  fillCircle(stylus, 4, "#f9fbff");
  strokeCircle(stylus, 4, "#20242b", 1.2);

  drawLabel("Pivot", pivot, { dy: -22, color: "#20242b" });
  drawLabel([`r = ${fmtMm(calc.r, 1)}`, `epsilon = ${fmt(toDeg(error), 2)} deg`], pointOnAngle(stylus, radialAngle, 23), {
    dy: -12,
    color: Math.abs(toDeg(error)) < 0.2 ? "#16724d" : "#bf3838"
  });

  if (calc.showProcess) {
    drawArcLabel(stylus, 30, armAxisAngle, cartridgeAngle, "#d94343", "alpha", {
      labelDistance: 52,
      tangentOffset: -16
    });
    drawArcLabel(stylus, 45, armAxisAngle, tangentAngle, "#1e71b8", "gamma(r)", {
      labelDistance: 70,
      tangentOffset: 18
    });
    drawArcLabel(stylus, 61, tangentAngle, cartridgeAngle, Math.abs(toDeg(error)) < 0.2 ? "#16724d" : "#bf3838", "epsilon", {
      labelDistance: 84,
      tangentOffset: -8
    });

    const radialInAngle = radialAngle + Math.PI;
    drawArcLabel(stylus, 76, radialInAngle, tangentAngle, "#777168", "90 deg", {
      labelDistance: 96,
      tangentOffset: 22
    });
  }
}

function drawGeometry(calc) {
  const spindle = point(0, 0);
  const pivot = point(calc.d, 0);
  const overhangPoint = point(-calc.O, 0);

  drawRecord();
  strokeCircle(pivot, calc.L, "rgba(32, 36, 43, 0.28)", 1.6, [8, 8]);
  drawLine(spindle, pivot, "#9a9286", 1.4);
  drawDimensionLine(spindle, pivot, `d = ${fmtMm(calc.d, 1)}`, "#766f65", -14);

  if (calc.O > 0) {
    drawLine(spindle, overhangPoint, "#0f7b75", 2, [5, 4]);
    drawDimensionLine(spindle, overhangPoint, `O = ${fmtMm(calc.O, 1)}`, "#0f7b75", 12);
  }

  drawNullCircle(calc.A, "#e5a100", "A", calc);
  drawNullCircle(calc.B, "#6f57c9", "B", calc);

  if (calc.showProcess && calc.idealDistance !== null) {
    const idealPivot = point(calc.idealDistance, 0);
    drawLine(spindle, idealPivot, "rgba(22,114,77,0.45)", 2, [3, 5]);
    fillCircle(idealPivot, 3.4, "#16724d");
    drawLabel(`理想 d0 ${fmtMm(calc.idealDistance, 1)}`, idealPivot, {
      dy: 24,
      color: "#16724d"
    });
  }

  drawTonearm(calc);
  if (calc.showProcess) {
    drawTriangleInset(calc);
  }
}

function setStatus(calc) {
  if (!calc.valid || calc.idealOverhang === null) {
    els.statusLabel.textContent = "幾何狀態";
    els.statusValue.textContent = "輸入不完整";
    return;
  }

  const overhangDelta = calc.O - calc.idealOverhang;
  const aDelta = calc.alphaA !== null && calc.alpha !== null ? toDeg(calc.alphaA - calc.alpha) : null;
  const bDelta = calc.alphaB !== null && calc.alpha !== null ? toDeg(calc.alphaB - calc.alpha) : null;
  const maxAngleDelta = [aDelta, bDelta].filter(Number.isFinite).reduce((max, value) => Math.max(max, Math.abs(value)), 0);

  els.statusLabel.textContent = "A/B 一致性";
  if (Math.abs(overhangDelta) < 0.25 && maxAngleDelta < 0.12) {
    els.statusValue.textContent = "吻合";
  } else {
    els.statusValue.textContent = `超距差 ${fmt(overhangDelta, 2)} mm`;
  }
}

function syncControls(calc) {
  els.effectiveLength.disabled = calc.mode === "distance";
  els.mountingDistance.disabled = calc.mode === "length";
  els.overhang.disabled = calc.useIdealOverhang;

  if (calc.mode === "length" && Number.isFinite(calc.d)) {
    els.mountingDistance.value = fmt(calc.d, 3);
  }
  if (calc.mode === "distance" && Number.isFinite(calc.L)) {
    els.effectiveLength.value = fmt(calc.L, 3);
  }
  if (calc.useIdealOverhang && Number.isFinite(calc.O)) {
    els.overhang.value = fmt(calc.O, 3);
  }
}

function updateMetrics(calc) {
  syncControls(calc);
  setMetric(els.effectiveLengthMetric, fmtMm(calc.L, 2));
  setMetric(els.mountDistance, fmtMm(calc.d, 2));
  setMetric(els.overhangMetric, fmtMm(calc.O, 3));
  setMetric(els.offsetAngle, calc.alpha === null ? "--" : fmtDeg(calc.alpha, 2));
  setMetric(els.radiusAngle, calc.gamma === null ? "--" : fmtDeg(calc.gamma, 2));
  setMetric(els.trackingError, calc.trackingError === null ? "--" : `${fmt(toDeg(calc.trackingError), 2)} deg`);
  els.radiusReadout.textContent = fmtMm(calc.r, 1);
  setStatus(calc);
}

function addFormulaCard(title, formula, note, state = "") {
  const card = document.createElement("article");
  card.className = `formula-card ${state}`.trim();
  const strong = document.createElement("strong");
  strong.textContent = title;
  const formulaEl = document.createElement("div");
  formulaEl.className = "formula-latex";
  formulaEl.textContent = formula;
  const small = document.createElement("small");
  small.textContent = note;
  card.append(strong, formulaEl, small);
  els.formulaStack.appendChild(card);
}

function typesetFormulaStack() {
  if (mathJaxPending) return;
  mathJaxPending = true;
  window.setTimeout(() => {
    mathJaxPending = false;
    if (!window.MathJax) return;
    const runTypeset = () => {
      if (typeof window.MathJax.typesetPromise === "function") {
        window.MathJax.typesetPromise([els.formulaStack]).catch(() => {});
      }
    };
    if (window.MathJax.startup && window.MathJax.startup.promise) {
      window.MathJax.startup.promise.then(runTypeset).catch(() => {});
    } else {
      runTypeset();
    }
  }, 50);
}

function updateFormulaStack(calc) {
  els.formulaStack.replaceChildren();

  if (!calc.valid) {
    addFormulaCard(
      "等待有效輸入",
      "\\(L > 0,\\quad d = L - O > 0,\\quad -1 \\le \\frac{A+B}{2L} \\le 1\\)",
      "請確認有效長、超距與 A/B 點都是合理的正數。",
      "warning"
    );
    typesetFormulaStack();
    return;
  }

  const overhangDelta = calc.idealOverhang === null ? null : calc.O - calc.idealOverhang;
  const usingLengthSource = calc.mode === "length";
  addFormulaCard(
    usingLengthSource ? "1. 由有效長 L 推導理想安裝距離" : "1. 由安裝距離 d 推導理想有效長",
    calc.idealOverhang === null
      ? (usingLengthSource
        ? "\\[d_0 = \\sqrt{L^2 - AB}\\quad \\text{無實數解}\\]"
        : "\\[L_0 = \\sqrt{d^2 + AB}\\quad \\text{無實數解}\\]")
      : (usingLengthSource
        ? `\\[
        \\begin{aligned}
          d_0 &= \\sqrt{L^2 - AB} = ${fmt(calc.idealDistance, 3)}\\,\\mathrm{mm} \\\\
          O_0 &= L - d_0 = ${fmt(calc.idealOverhang, 3)}\\,\\mathrm{mm}
        \\end{aligned}
      \\]`
        : `\\[
        \\begin{aligned}
          L_0 &= \\sqrt{d^2 + AB} = ${fmt(calc.idealL, 3)}\\,\\mathrm{mm} \\\\
          O_0 &= L_0 - d = ${fmt(calc.idealOverhang, 3)}\\,\\mathrm{mm}
        \\end{aligned}
      \\]`),
    calc.idealOverhang === null
      ? "目前基準輸入與 A/B 無法形成同時通過兩零點的理想幾何。"
      : `兩零點條件可整理為 L^2 - d^2 = AB；目前超距相對理想值差 ${fmt(overhangDelta, 3)} mm。`,
    calc.idealOverhang !== null && Math.abs(overhangDelta) < 0.25 ? "ok" : "warning"
  );

  addFormulaCard(
    calc.useIdealOverhang ? "2. 目前採用理想超距" : "2. 目前採用手動超距",
    usingLengthSource
      ? `\\[
        \\begin{aligned}
          O &= ${calc.useIdealOverhang ? "O_0" : "O_{\\mathrm{manual}}"} = ${fmt(calc.O, 3)}\\,\\mathrm{mm} \\\\
          d &= L - O = ${fmt(calc.L, 3)} - ${fmt(calc.O, 3)} = ${fmt(calc.d, 3)}\\,\\mathrm{mm}
        \\end{aligned}
      \\]`
      : `\\[
        \\begin{aligned}
          O &= ${calc.useIdealOverhang ? "O_0" : "O_{\\mathrm{manual}}"} = ${fmt(calc.O, 3)}\\,\\mathrm{mm} \\\\
          L &= d + O = ${fmt(calc.d, 3)} + ${fmt(calc.O, 3)} = ${fmt(calc.L, 3)}\\,\\mathrm{mm}
        \\end{aligned}
      \\]`,
    calc.useIdealOverhang
      ? "勾選理想超距時，實際幾何會直接使用 A/B 與基準輸入推導出的 O0。"
      : "取消勾選時，實際幾何使用手動超距；A/B 可能不再同時是零循跡誤差點。"
  );

  addFormulaCard(
    "3. 兩零點推出補償角",
    `\\[
      \\alpha = \\sin^{-1}\\!\\left(\\frac{A+B}{2L}\\right)
      = \\sin^{-1}\\!\\left(\\frac{${fmt(calc.A + calc.B, 3)}}{${fmt(2 * calc.L, 3)}}\\right)
      = ${fmt(toDeg(calc.alpha), 3)}^\\circ
    \\]`,
    "當 A、B 都是零循跡誤差點時，唱頭軸線在這兩個半徑上都會與音溝切線重合。"
  );

  addFormulaCard(
    "4. 目前半徑的理想切線角",
    calc.gamma === null
      ? "\\[\\gamma(r) = \\sin^{-1}\\!\\left(\\frac{r^2 + L^2 - d^2}{2rL}\\right)\\quad \\text{無實數解}\\]"
      : `\\[
        \\gamma(r) = \\sin^{-1}\\!\\left(\\frac{r^2 + L^2 - d^2}{2rL}\\right)
        = ${fmt(toDeg(calc.gamma), 3)}^\\circ
      \\]`,
    `畫面中的 gamma(r) 是唱臂線到音溝切線的幾何角；r = ${fmtMm(calc.r, 1)}。`
  );

  addFormulaCard(
    "5. 目前循跡誤差",
    calc.trackingError === null
      ? "\\[\\varepsilon = \\alpha - \\gamma(r)\\quad \\text{無法計算}\\]"
      : `\\[
        \\varepsilon = \\alpha - \\gamma(r)
        = ${fmt(toDeg(calc.alpha), 3)}^\\circ - ${fmt(toDeg(calc.gamma), 3)}^\\circ
        = ${fmt(toDeg(calc.trackingError), 3)}^\\circ
      \\]`,
    "epsilon 接近 0 時，紅色唱頭軸線會貼近藍色切線；偏離越大代表循跡誤差越大。",
    calc.trackingError !== null && Math.abs(toDeg(calc.trackingError)) < 0.2 ? "ok" : ""
  );

  addFormulaCard(
    "6. 目前超距對 A/B 的檢查",
    `\\[
      \\alpha_A(d) = ${fmtLatexDeg(calc.alphaA)},\\qquad
      \\alpha_B(d) = ${fmtLatexDeg(calc.alphaB)}
    \\]`,
    "若兩者與第 3 步的 alpha 不一致，表示輸入的超距和 A/B 零點不是同一組幾何解。"
  );

  typesetFormulaStack();
}

function render() {
  const values = getValues();
  const calc = calculate(values);
  const size = resizeCanvas();
  view = makeView(calc, size);
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.fillStyle = "#fcfbf7";
  ctx.fillRect(0, 0, size.width, size.height);

  drawGrid();
  if (calc.valid && calc.stylus) {
    calc.showProcess = values.showProcess;
    drawGeometry(calc);
  } else {
    drawRecord();
    drawLabel("請輸入可形成幾何解的參數", point(0, record.outer + 28), {
      color: "#bf3838",
      fill: "rgba(255,247,244,0.95)"
    });
  }

  updateMetrics(calc);
  updateFormulaStack(calc);
}

function syncRadiusFromPointer(event) {
  if (!view) return;
  const rect = els.canvas.getBoundingClientRect();
  const screen = {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top
  };
  const world = screenToWorld(screen);
  const radius = Math.hypot(world.x, world.y);
  const min = Number.parseFloat(els.grooveRadius.min);
  const max = Number.parseFloat(els.grooveRadius.max);
  els.grooveRadius.value = fmt(clamp(radius, min, max), 1);
  render();
}

function resetDefaults() {
  els.parameterModes.forEach((input) => {
    input.checked = input.value === defaults.parameterMode;
  });
  els.effectiveLength.value = defaults.effectiveLength;
  els.mountingDistance.value = defaults.mountingDistance;
  els.overhang.value = defaults.overhang;
  els.useIdealOverhang.checked = defaults.useIdealOverhang;
  els.nullA.value = defaults.nullA;
  els.nullB.value = defaults.nullB;
  els.grooveRadius.value = defaults.grooveRadius;
  els.showProcess.checked = defaults.showProcess;
  render();
}

[...els.parameterModes, els.effectiveLength, els.mountingDistance, els.overhang, els.useIdealOverhang, els.nullA, els.nullB, els.grooveRadius, els.showProcess].forEach((el) => {
  el.addEventListener("input", render);
  el.addEventListener("change", render);
});

els.resetButton.addEventListener("click", resetDefaults);

els.canvas.addEventListener("pointerdown", (event) => {
  dragging = true;
  els.canvas.setPointerCapture(event.pointerId);
  syncRadiusFromPointer(event);
});

els.canvas.addEventListener("pointermove", (event) => {
  if (dragging) syncRadiusFromPointer(event);
});

els.canvas.addEventListener("pointerup", (event) => {
  dragging = false;
  els.canvas.releasePointerCapture(event.pointerId);
});

els.canvas.addEventListener("pointercancel", () => {
  dragging = false;
});

window.addEventListener("resize", render);
render();
