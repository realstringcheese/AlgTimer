// === cubes.js — 3D Canvas Speedcube Engine, Virtual Cube & Smart Cube ===
const $ = (id) => document.getElementById(id);
const STORAGE_VC_SOLVES_KEY = "algtimer_vc_solves_v1";
const STORAGE_GAN_MAC_PREFIX = "algtimer_gan_mac_";

let ctx = null;
let vcSolves = [];

// === 54-STICKER CUBE STATE ENGINE ===
const FACES = ["U", "R", "F", "D", "L", "B"];
const OFF = { U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 };
const STICKER_HEX = {
  U: "#facc15", R: "#ef4444", F: "#22c55e",
  D: "#f8fafc", L: "#f97316", B: "#3b82f6",
};

function solvedCube() { return FACES.flatMap((f) => Array(9).fill(f)); }
function rotCW(c, f) {
  const o = OFF[f], s = c.slice(o, o + 9);
  const cw = [s[6], s[3], s[0], s[7], s[4], s[1], s[8], s[5], s[2]];
  for (let i = 0; i < 9; i++) c[o + i] = cw[i];
}
function cyc4(c, a, b, d, e) {
  for (let i = 0; i < 3; i++) { const t = c[e[i]]; c[e[i]] = c[d[i]]; c[d[i]] = c[b[i]]; c[b[i]] = c[a[i]]; c[a[i]] = t; }
}
function moveCW(c, m) {
  const O = OFF;
  if (m === "U") { rotCW(c, "U"); cyc4(c, [O.F, O.F+1, O.F+2], [O.L, O.L+1, O.L+2], [O.B, O.B+1, O.B+2], [O.R, O.R+1, O.R+2]); }
  else if (m === "D") { rotCW(c, "D"); cyc4(c, [O.F+6, O.F+7, O.F+8], [O.R+6, O.R+7, O.R+8], [O.B+6, O.B+7, O.B+8], [O.L+6, O.L+7, O.L+8]); }
  else if (m === "R") { rotCW(c, "R"); cyc4(c, [O.F+2, O.F+5, O.F+8], [O.U+2, O.U+5, O.U+8], [O.B+6, O.B+3, O.B], [O.D+2, O.D+5, O.D+8]); }
  else if (m === "L") { rotCW(c, "L"); cyc4(c, [O.U, O.U+3, O.U+6], [O.F, O.F+3, O.F+6], [O.D, O.D+3, O.D+6], [O.B+8, O.B+5, O.B+2]); }
  else if (m === "F") { rotCW(c, "F"); cyc4(c, [O.U+6, O.U+7, O.U+8], [O.R, O.R+3, O.R+6], [O.D+2, O.D+1, O.D], [O.L+8, O.L+5, O.L+2]); }
  else if (m === "B") { rotCW(c, "B"); cyc4(c, [O.U+2, O.U+1, O.U], [O.L, O.L+3, O.L+6], [O.D+6, O.D+7, O.D+8], [O.R+8, O.R+5, O.R+2]); }
  else if (m === "M") { cyc4(c, [O.U+1, O.U+4, O.U+7], [O.F+1, O.F+4, O.F+7], [O.D+1, O.D+4, O.D+7], [O.B+7, O.B+4, O.B+1]); }
  else if (m === "E") { cyc4(c, [O.F+3, O.F+4, O.F+5], [O.R+3, O.R+4, O.R+5], [O.B+3, O.B+4, O.B+5], [O.L+3, O.L+4, O.L+5]); }
  else if (m === "S") { cyc4(c, [O.U+3, O.U+4, O.U+5], [O.R+1, O.R+4, O.R+7], [O.D+5, O.D+4, O.D+3], [O.L+7, O.L+4, O.L+1]); }
}
function applyToken(c, tok) {
  if (!tok || typeof tok !== "string") return;
  let base = tok[0], mod = tok.slice(1);
  if (mod.startsWith("w")) { base = base.toLowerCase(); mod = mod.slice(1); }
  const turns = mod.includes("2") ? 2 : mod.includes("'") ? 3 : 1;
  const wide = { r: ["R", "M", 3], l: ["L", "M", 1], u: ["U", "E", 3], d: ["D", "E", 1], f: ["F", "S", 1], b: ["B", "S", 3] };
  const rots = { x: [["R", 1], ["M", 3], ["L", 3]], y: [["U", 1], ["E", 3], ["D", 3]], z: [["F", 1], ["S", 1], ["B", 3]] };
  for (let t = 0; t < turns; t++) {
    if ("UDRLFBMES".includes(base)) moveCW(c, base);
    else if (wide[base]) { const [f, sl, st] = wide[base]; moveCW(c, f); for (let k = 0; k < st; k++) moveCW(c, sl); }
    else if (rots[base]) { for (const [mv, ct] of rots[base]) for (let k = 0; k < ct; k++) moveCW(c, mv); }
  }
}
function isSolved(c) {
  for (let f = 0; f < 6; f++) {
    const ref = c[f * 9];
    for (let i = 1; i < 9; i++) if (c[f * 9 + i] !== ref) return false;
  }
  return true;
}

// === BUILT-IN 3D PERSPECTIVE CANVAS CUBE RENDERER ===
function rotVec(v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  if (axis === "x") return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
  if (axis === "y") return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}

class Cube3DCanvas {
  constructor(container, stateRef) {
    this.container = container;
    this.state = stateRef;
    this.yaw = -0.58;
    this.pitch = 0.44;
    this.anim = null;
    this.animRaf = null;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;

    this.canvas = document.createElement("canvas");
    this.size = 310;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.canvas.style.cssText = `width:${this.size}px;height:${this.size}px;display:block;cursor:grab;touch-action:none;`;
    this.c2d = this.canvas.getContext("2d");
    this.c2d.scale(dpr, dpr);

    container.innerHTML = "";
    container.style.cssText = `width:${this.size}px;height:${this.size}px;display:block;flex-shrink:0;position:relative;z-index:2;`;
    container.appendChild(this.canvas);

    this.canvas.addEventListener("pointerdown", (e) => {
      this.dragging = true; this.lastX = e.clientX; this.lastY = e.clientY;
      this.canvas.style.cursor = "grabbing";
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      this.yaw += (e.clientX - this.lastX) * 0.01;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + (e.clientY - this.lastY) * 0.01));
      this.lastX = e.clientX; this.lastY = e.clientY;
      this.draw();
    });
    this.canvas.addEventListener("pointerup", () => { this.dragging = false; this.canvas.style.cursor = "grab"; });
    this.canvas.addEventListener("dblclick", () => { this.yaw = -0.58; this.pitch = 0.44; this.draw(); });

    this.draw();
  }

  setState(stateRef) { this.state = stateRef; this.anim = null; this.draw(); }
  resetCamera() { this.yaw = -0.58; this.pitch = 0.44; this.draw(); }

  animateMove(tok, durationMs = 75) {
    if (!tok || typeof tok !== "string") return;
    let base = tok[0], mod = tok.slice(1);
    if (mod.startsWith("w")) { base = base.toLowerCase(); mod = mod.slice(1); }
    const mult = mod.includes("2") ? 2 : mod.includes("'") ? -1 : 1;

    const specs = {
      R: ["x", (cx) => cx === 1, 1], L: ["x", (cx) => cx === -1, -1], M: ["x", (cx) => cx === 0, -1],
      r: ["x", (cx) => cx >= 0, 1], l: ["x", (cx) => cx <= 0, -1], x: ["x", () => true, 1],
      U: ["y", (cx, cy) => cy === 1, 1], D: ["y", (cx, cy) => cy === -1, -1], E: ["y", (cx, cy) => cy === 0, -1],
      u: ["y", (cx, cy) => cy >= 0, 1], d: ["y", (cx, cy) => cy <= 0, -1], y: ["y", () => true, 1],
      F: ["z", (cx, cy, cz) => cz === 1, 1], B: ["z", (cx, cy, cz) => cz === -1, -1], S: ["z", (cx, cy, cz) => cz === 0, 1],
      f: ["z", (cx, cy, cz) => cz >= 0, 1], b: ["z", (cx, cy, cz) => cz <= 0, -1], z: ["z", () => true, 1],
    };
    const sp = specs[base];
    if (!sp) { this.draw(); return; }

    const startAng = sp[2] * mult * (Math.PI / 2);
    const t0 = performance.now();
    cancelAnimationFrame(this.animRaf);

    const step = (now) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - Math.pow(1 - p, 2);
      if (p < 1) {
        this.anim = { axis: sp[0], filter: sp[1], angle: startAng * (1 - ease) };
        this.draw();
        this.animRaf = requestAnimationFrame(step);
      } else {
        this.anim = null;
        this.draw();
      }
    };
    this.animRaf = requestAnimationFrame(step);
  }

  getStickerColor(cx, cy, cz, face) {
    let r = 0, c = 0;
    if (face === "U") { r = cz + 1; c = cx + 1; }
    else if (face === "D") { r = 1 - cz; c = cx + 1; }
    else if (face === "F") { r = 1 - cy; c = cx + 1; }
    else if (face === "B") { r = 1 - cy; c = 1 - cx; }
    else if (face === "R") { r = 1 - cy; c = 1 - cz; }
    else if (face === "L") { r = 1 - cy; c = cz + 1; }
    return STICKER_HEX[this.state[OFF[face] + r * 3 + c]] || "#333";
  }

  draw() {
    const c2d = this.c2d, sz = this.size, camDist = 7.2, half = sz / 2;
    c2d.clearRect(0, 0, sz, sz);

    const quads = [];
    const faceDefs = [
      { key: "U", n: [0, 1, 0], pts: [[-.49,.5,-.49],[-.49,.5,.49],[.49,.5,.49],[.49,.5,-.49]], match: (x, y) => y === 1 },
      { key: "D", n: [0, -1, 0], pts: [[-.49,-.5,.49],[-.49,-.5,-.49],[.49,-.5,-.49],[.49,-.5,.49]], match: (x, y) => y === -1 },
      { key: "F", n: [0, 0, 1], pts: [[-.49,.49,.5],[-.49,-.49,.5],[.49,-.49,.5],[.49,.49,.5]], match: (x, y, z) => z === 1 },
      { key: "B", n: [0, 0, -1], pts: [[.49,.49,-.5],[.49,-.49,-.5],[-.49,-.49,-.5],[-.49,.49,-.5]], match: (x, y, z) => z === -1 },
      { key: "R", n: [1, 0, 0], pts: [[.5,.49,.49],[.5,-.49,.49],[.5,-.49,-.49],[.5,.49,-.49]], match: (x) => x === 1 },
      { key: "L", n: [-1, 0, 0], pts: [[-.5,.49,-.49],[-.5,-.49,-.49],[-.5,-.49,.49],[-.5,.49,.49]], match: (x) => x === -1 },
    ];

    for (let cx = -1; cx <= 1; cx++) for (let cy = -1; cy <= 1; cy++) for (let cz = -1; cz <= 1; cz++) {
      if (cx === 0 && cy === 0 && cz === 0) continue;
      const inSlice = this.anim && this.anim.filter(cx, cy, cz);

      for (const fd of faceDefs) {
        const isOuter = fd.match(cx, cy, cz);
        // Only draw inner black faces during a slice turn for performance & solid core look
        if (!isOuter && !this.anim) continue;

        let n = fd.n;
        let pts = fd.pts.map((p) => [p[0] + cx, p[1] + cy, p[2] + cz]);

        if (inSlice) {
          n = rotVec(n, this.anim.axis, this.anim.angle);
          pts = pts.map((p) => rotVec(p, this.anim.axis, this.anim.angle));
        }

        // Camera orbit (Yaw around Y, Pitch around X)
        n = rotVec(rotVec(n, "y", this.yaw), "x", this.pitch);
        pts = pts.map((p) => rotVec(rotVec(p, "y", this.yaw), "x", this.pitch));

        const mid = [
          (pts[0][0] + pts[2][0]) / 2,
          (pts[0][1] + pts[2][1]) / 2,
          (pts[0][2] + pts[2][2]) / 2,
        ];

        // Perspective backface cull
        if (n[0] * (-mid[0]) + n[1] * (-mid[1]) + n[2] * (camDist - mid[2]) <= 0) continue;

        const sticker = isOuter ? this.getStickerColor(cx, cy, cz, fd.key) : null;
        const shade = Math.min(1, 0.72 + 0.28 * Math.max(0, n[0] * 0.2 + n[1] * 0.55 + n[2] * 0.8));
        quads.push({ pts, z: mid[2], sticker, shade });
      }
    }

    quads.sort((a, b) => a.z - b.z);

    for (const q of quads) {
      const proj = q.pts.map((v) => {
        const sc = (sz * 0.215 * camDist) / (camDist - v[2]);
        return [half + v[0] * sc, half - v[1] * sc];
      });

      // Draw black plastic cubie face
      c2d.beginPath();
      c2d.moveTo(proj[0][0], proj[0][1]);
      for (let i = 1; i < 4; i++) c2d.lineTo(proj[i][0], proj[i][1]);
      c2d.closePath();
      c2d.fillStyle = "#12151c";
      c2d.fill();
      c2d.strokeStyle = "#090b0f";
      c2d.lineWidth = 1;
      c2d.stroke();

      // Draw glossy colored sticker inset inside the plastic face
      if (q.sticker) {
        const mx = (proj[0][0] + proj[2][0]) / 2, my = (proj[0][1] + proj[2][1]) / 2;
        const sp = proj.map((p) => [mx + (p[0] - mx) * 0.84, my + (p[1] - my) * 0.84]);
        c2d.beginPath();
        c2d.moveTo(sp[0][0], sp[0][1]);
        for (let i = 1; i < 4; i++) c2d.lineTo(sp[i][0], sp[i][1]);
        c2d.closePath();
        c2d.fillStyle = q.sticker;
        c2d.fill();

        if (q.shade < 0.98) {
          c2d.fillStyle = `rgba(0,0,0,${(1 - q.shade).toFixed(2)})`;
          c2d.fill();
        }
      }
    }
  }
}

// === VIRTUAL CUBE (VC) ===
let vcState = solvedCube(), vcView = null, vcMode = "idle", vcScramble = "";
let vcStart = 0, vcRaf = null, vcInspStart = 0, vcInspInt = null, vcMoves = 0, vcPenalty = null;

const VC_KEYMAP = {
  KeyI: "R", KeyK: "R'", KeyD: "L", KeyE: "L'", KeyJ: "U", KeyF: "U'",
  KeyS: "D", KeyL: "D'", KeyH: "F", KeyG: "F'", KeyW: "B", KeyO: "B'",
  KeyX: "M'", Period: "M", Digit5: "M'", Digit6: "M",
  KeyU: "r", KeyM: "r'", KeyV: "l", KeyR: "l'",
  Semicolon: "y", KeyA: "y'", KeyT: "x", KeyY: "x", KeyN: "x'", KeyB: "x'", KeyP: "z", KeyQ: "z'",
};

function setVcMode(next) {
  vcMode = next;
  const stage = document.querySelector(".vc-stage-center");
  if (stage) stage.dataset.vcState = next;
  const pill = $("vc-status-pill");
  if (pill) pill.textContent = next === "idle" ? "Idle" : next === "inspecting" ? "Inspect" : next === "ready" ? "Ready" : next === "solving" ? "Solving" : "Solved!";
}

export function mountVcCube(force = false) {
  const frame = document.querySelector("#view-vc .vc-cube-frame") || $("vc-twisty-player")?.parentElement;
  if (!frame) return;
  if (!vcView || force || !frame.contains(vcView.canvas)) {
    vcView = new Cube3DCanvas(frame, vcState);
  } else {
    vcView.setState(vcState);
  }
}

function resetVc() {
  clearInterval(vcInspInt); vcInspInt = null; cancelAnimationFrame(vcRaf); vcRaf = null;
  vcState = solvedCube(); vcScramble = ""; vcMoves = 0; vcPenalty = null;
  setVcMode("idle");
  if ($("vc-timer-display")) $("vc-timer-display").textContent = ctx.formatTime(0, ctx.getSettings().decimals);
  if ($("vc-live-tps")) $("vc-live-tps").textContent = "0.0";
  if ($("vc-live-moves")) $("vc-live-moves").textContent = "0";
  if ($("vc-scramble-text")) $("vc-scramble-text").textContent = "Press SPACE to scramble";
  if (vcView) vcView.setState(vcState); else mountVcCube(true);
}

async function scrambleVc() {
  clearInterval(vcInspInt); vcInspInt = null; cancelAnimationFrame(vcRaf); vcRaf = null;
  const res = await ctx.generateScramble("333");
  vcScramble = res.text; vcState = solvedCube();
  vcScramble.trim().split(/\s+/).filter(Boolean).forEach((t) => applyToken(vcState, t));
  vcMoves = 0; vcPenalty = null;
  if ($("vc-scramble-text")) $("vc-scramble-text").textContent = vcScramble;
  if ($("vc-live-tps")) $("vc-live-tps").textContent = "0.0";
  if ($("vc-live-moves")) $("vc-live-moves").textContent = "0";
  if (vcView) vcView.setState(vcState); else mountVcCube(true);

  if ($("vc-insp-toggle")?.checked) {
    setVcMode("inspecting"); vcInspStart = performance.now();
    if ($("vc-timer-display")) $("vc-timer-display").textContent = "15";
    vcInspInt = setInterval(() => {
      if (vcMode !== "inspecting") { clearInterval(vcInspInt); return; }
      const el = performance.now() - vcInspStart;
      if (el < 15000) { if ($("vc-timer-display")) $("vc-timer-display").textContent = String(Math.ceil((15000 - el) / 1000)); }
      else if (el < 17000) { if ($("vc-timer-display")) $("vc-timer-display").textContent = "+2"; }
      else { clearInterval(vcInspInt); setVcMode("idle"); if ($("vc-timer-display")) $("vc-timer-display").textContent = "DNF"; ctx.showToast("VC Inspection > 17s — DNF"); }
    }, 60);
  } else {
    setVcMode("ready");
    if ($("vc-timer-display")) $("vc-timer-display").textContent = ctx.formatTime(0, ctx.getSettings().decimals);
  }
}

function turnVc(move) {
  const isRot = ["x", "y", "z"].includes(move[0]);
  applyToken(vcState, move);
  const spd = Number($("vc-speed-select")?.value || 5);
  const dur = spd >= 9 ? 25 : spd >= 5 ? 65 : 130;
  if (!vcView) mountVcCube(true);
  vcView?.animateMove(move, dur);

  if ((vcMode === "ready" || vcMode === "inspecting") && !isRot) {
    vcPenalty = null;
    if (vcMode === "inspecting") {
      const ie = performance.now() - vcInspStart; clearInterval(vcInspInt); vcInspInt = null;
      if (ie > 15000) vcPenalty = "+2";
    }
    vcStart = performance.now(); vcMoves = 1; setVcMode("solving");
    if ($("vc-live-moves")) $("vc-live-moves").textContent = "1";
    const tick = () => {
      if (vcMode !== "solving") return;
      const el = performance.now() - vcStart;
      if ($("vc-timer-display")) $("vc-timer-display").textContent = ctx.formatTime(el, ctx.getSettings().decimals);
      if (el > 250 && $("vc-live-tps")) $("vc-live-tps").textContent = (vcMoves / (el / 1000)).toFixed(1);
      vcRaf = requestAnimationFrame(tick);
    };
    vcRaf = requestAnimationFrame(tick);
    return;
  }

  if (vcMode === "solving") {
    if (!isRot) vcMoves++;
    if ($("vc-live-moves")) $("vc-live-moves").textContent = String(vcMoves);
    if (isSolved(vcState)) {
      const stop = performance.now(); cancelAnimationFrame(vcRaf); vcRaf = null;
      const rawMs = Math.max(1, Math.round(stop - vcStart));
      const tps = Number((vcMoves / (rawMs / 1000)).toFixed(2));
      setVcMode("solved");
      const prevBest = ctx.calculateBest(vcSolves);
      const solve = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()), rawMs, penalty: vcPenalty, moves: vcMoves, tps, scramble: vcScramble, createdAt: Date.now() };
      vcPenalty = null;
      if ($("vc-timer-display")) $("vc-timer-display").textContent = ctx.formatSolve(solve, ctx.getSettings().decimals);
      if ($("vc-live-tps")) $("vc-live-tps").textContent = tps.toFixed(1);
      vcSolves.push(solve); localStorage.setItem(STORAGE_VC_SOLVES_KEY, JSON.stringify(vcSolves));
      renderVcStatsAndHistory();
      if (prevBest !== null && prevBest !== Infinity && ctx.getEffectiveMs(solve) < prevBest) {
        ctx.showToast(`NEW VC PB! ${ctx.formatSolve(solve, ctx.getSettings().decimals)} (${tps} TPS)`);
        ctx.triggerConfetti();
      }
    }
  }
}

export function handleVcKeyDown(e) {
  if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "SELECT") return;
  if (e.code === "Space") { e.preventDefault(); if (!e.repeat && vcMode !== "solving") scrambleVc(); return; }
  if (e.key === "Escape") { e.preventDefault(); resetVc(); return; }
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const move = VC_KEYMAP[e.code];
  if (move) { e.preventDefault(); turnVc(move); }
}

export function renderVcStatsAndHistory() {
  if (!$("vc-solve-list") || !ctx) return;
  const dec = ctx.getSettings().decimals, best = ctx.calculateBest(vcSolves), ao5 = ctx.calculateTrimmedAverage(vcSolves, 5), ao12 = ctx.calculateTrimmedAverage(vcSolves, 12);
  const maxTps = vcSolves.length ? Math.max(...vcSolves.map((s) => s.tps || 0)) : 0;
  if ($("vc-stat-best")) $("vc-stat-best").textContent = best === null ? "-" : ctx.formatTime(best, dec);
  if ($("vc-stat-ao5")) $("vc-stat-ao5").textContent = ao5 === null ? "-" : ctx.formatTime(ao5, dec);
  if ($("vc-stat-ao12")) $("vc-stat-ao12").textContent = ao12 === null ? "-" : ctx.formatTime(ao12, dec);
  if ($("vc-stat-tps")) $("vc-stat-tps").textContent = maxTps > 0 ? maxTps.toFixed(1) : "-";
  if ($("vc-solve-count")) $("vc-solve-count").textContent = String(vcSolves.length);
  $("vc-solve-list").innerHTML = vcSolves.slice().reverse().slice(0, 60).map((s, idx) => `
    <li class="solve-item" data-vcid="${s.id}">
      <span class="solve-index">${vcSolves.length - idx}.</span>
      <span class="solve-time">${ctx.formatSolve(s, dec)} <small class="muted-text" style="font-size:0.7rem;">(${s.tps || "-"} TPS)</small></span>
      <div class="solve-item-actions"><button class="mini-btn" data-vcdel="${s.id}" type="button">×</button></div>
    </li>
  `).join("");
}

// === SMART CUBE (GAN + GOCUBE + VIRTUAL) ===
let smartConn = null, smartScramble = [], smartIdx = 0, smartMistakes = [], smartMode = "scrambling";
let smartStart = 0, smartMoves = [], smartRaf = null, smartVirtual = false;
let smartState = solvedCube(), smartView = null, smartStats = [];

function getSmartFrame() {
  return (
    document.querySelector("#view-smart .smart-cube-frame") ||
    document.querySelector("#view-smart .smart-cube-viewport") ||
    $("smart-twisty-player")?.parentElement
  );
}

export function mountSmartCube(force = false) {
  const frame = getSmartFrame();
  if (!frame) return;
  if (!smartView || force || !frame.contains(smartView.canvas)) {
    smartView = new Cube3DCanvas(frame, smartState);
  } else {
    smartView.setState(smartState);
  }
}

function resetSmartTracker() {
  const sc = ctx.getCurrentScramble() || "";
  smartScramble = sc.trim().split(/\s+/).filter(Boolean);
  smartIdx = 0; smartMistakes = []; smartMode = "scrambling"; smartMoves = [];
  smartState = solvedCube();
  if (smartView) smartView.setState(smartState);
  renderSmartGuide();
}

function renderSmartGuide() {
  const target = $("smart-target-move-display"), undo = $("smart-undo-banner"), prog = $("smart-scramble-progress"), bar = $("smart-scramble-tokens-bar");
  if (!target) return;
  if (prog) prog.textContent = `${smartIdx}/${smartScramble.length}`;
  if (smartMistakes.length > 0) {
    const u = smartMistakes[smartMistakes.length - 1];
    target.textContent = u; target.style.color = "var(--neon-red)";
    undo?.classList.remove("hidden");
    if ($("smart-undo-text")) $("smart-undo-text").textContent = u;
    if ($("smart-status-banner")) $("smart-status-banner").textContent = "Mistake detected — follow red undo instruction";
  } else if (smartMode === "scrambling") {
    target.style.color = "var(--neon-blue)"; undo?.classList.add("hidden");
    target.textContent = smartScramble[smartIdx] || "READY";
    if ($("smart-status-banner")) $("smart-status-banner").textContent = "Scramble physical cube using guidance on the left";
  } else if (smartMode === "ready") {
    target.style.color = "#22c55e"; undo?.classList.add("hidden"); target.textContent = "SOLVE!";
    if ($("smart-status-banner")) $("smart-status-banner").textContent = "Cube ready! Timer starts on first turn";
  }
  if (bar) bar.innerHTML = smartScramble.map((t, i) => `<span class="smart-token ${i < smartIdx ? "done" : i === smartIdx ? "current" : ""}">${t}</span>`).join("");
}

function renderSmartSidebarStats() {
  const dec = ctx.getSettings().decimals;
  const best = ctx.calculateBest(smartStats), ao5 = ctx.calculateTrimmedAverage(smartStats, 5), ao12 = ctx.calculateTrimmedAverage(smartStats, 12);
  const avgTps = smartStats.length ? (smartStats.reduce((a, s) => a + (s.tps || 0), 0) / smartStats.length).toFixed(1) : "-";
  if ($("smart-stat-best")) $("smart-stat-best").textContent = best === null ? "-" : ctx.formatTime(best, dec);
  if ($("smart-stat-ao5")) $("smart-stat-ao5").textContent = ao5 === null ? "-" : ctx.formatTime(ao5, dec);
  if ($("smart-stat-ao12")) $("smart-stat-ao12").textContent = ao12 === null ? "-" : ctx.formatTime(ao12, dec);
  if ($("smart-stat-tps")) $("smart-stat-tps").textContent = avgTps;
  if ($("smart-solve-count")) $("smart-solve-count").textContent = `${smartStats.length} solves`;
  if ($("smart-solve-list")) {
    $("smart-solve-list").innerHTML = smartStats.slice().reverse().slice(0, 40).map((s, i) => `
      <li class="solve-item"><span class="solve-index">${smartStats.length - i}.</span><span class="solve-time">${ctx.formatSolve(s, dec)} <small class="muted-text">(${s.tps} TPS)</small><span class="smart-dot"></span></span></li>
    `).join("");
  }
}

function onSmartTurn(move) {
  if (!move || typeof move !== "string") return;
  applyToken(smartState, move);
  if (!smartView) mountSmartCube(true);
  smartView?.animateMove(move, 70);
  if ($("smart-conn-status")) $("smart-conn-status").textContent = `Live • Last: ${move}`;

  const inv = (m) => m.endsWith("2") ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'";
  if (smartMode === "scrambling") {
    if (smartMistakes.length > 0) {
      if (move === smartMistakes[smartMistakes.length - 1]) smartMistakes.pop();
      else smartMistakes.push(inv(move));
    } else if (move === smartScramble[smartIdx]) {
      smartIdx++;
      if (smartIdx >= smartScramble.length) { smartMode = "ready"; if ($("smart-timer-display")) $("smart-timer-display").textContent = "0.00"; }
    } else {
      smartMistakes.push(inv(move));
    }
    renderSmartGuide();
  } else if (smartMode === "ready") {
    smartMode = "solving"; smartStart = performance.now(); smartMoves = [{ move, time: 0 }];
    if ($("smart-live-phase")) $("smart-live-phase").textContent = "Solving";
    const tick = () => {
      if (smartMode !== "solving") return;
      const el = Math.round(performance.now() - smartStart);
      if ($("smart-timer-display")) $("smart-timer-display").textContent = ctx.formatTime(el, 2);
      if ($("smart-live-tps")) $("smart-live-tps").textContent = el > 400 ? (smartMoves.length / (el / 1000)).toFixed(1) : "0.0";
      if ($("smart-live-moves")) $("smart-live-moves").textContent = String(smartMoves.length);
      smartRaf = requestAnimationFrame(tick);
    };
    smartRaf = requestAnimationFrame(tick);
    renderSmartGuide();
  } else if (smartMode === "solving") {
    const el = Math.round(performance.now() - smartStart);
    smartMoves.push({ move, time: el });
    if ($("smart-live-moves")) $("smart-live-moves").textContent = String(smartMoves.length);
    if (isSolved(smartState)) {
      cancelAnimationFrame(smartRaf); smartRaf = null; smartMode = "solved";
      const rawMs = Math.max(1, Math.round(performance.now() - smartStart));
      const tps = Number((smartMoves.length / (rawMs / 1000)).toFixed(2));
      if ($("smart-timer-display")) $("smart-timer-display").textContent = ctx.formatTime(rawMs, 2);
      if ($("smart-live-phase")) $("smart-live-phase").textContent = "Solved!";
      const solveObj = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), event: "333", rawMs, penalty: null, scramble: ctx.getCurrentScramble(), createdAt: Date.now(), smart: true, tps, moves: smartMoves.length };
      smartStats.push(solveObj);
      renderSmartSidebarStats();
      if ($("smart-autosync-toggle")?.checked) {
        ctx.addMainSolve(solveObj);
        ctx.showToast(`Smart solve saved: ${ctx.formatTime(rawMs, 2)} (${tps} TPS)`);
      }
      ctx.loadNextScramble("333").then(() => {
        if ($("smart-scramble-text")) $("smart-scramble-text").textContent = ctx.getCurrentScramble();
        resetSmartTracker();
      });
    }
  }
}

async function connectGan() {
  if (!navigator.bluetooth) { ctx.showToast("Web Bluetooth requires Chrome or Edge."); return; }
  try {
    ctx.showToast("Wake your GAN cube by turning it, then select it...");
    const { connectGanCube } = await import("https://cdn.jsdelivr.net/npm/gan-web-bluetooth@3.0.2/+esm");

    const macProvider = async (device, isFallbackCall) => {
      const key = STORAGE_GAN_MAC_PREFIX + (device.name || "gan");
      let mac = localStorage.getItem(key);
      if (mac) return mac;
      if (!isFallbackCall) return null;
      mac = prompt(
        `Enter the Bluetooth MAC Address for ${device.name || "your GAN cube"} (XX:XX:XX:XX:XX:XX).\n\n` +
        `Find it in Chrome at chrome://bluetooth-internals/#devices or on your GAN box sticker:`,
        "CF:30:16:02:AB:CD"
      );
      if (mac && /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(mac.trim())) {
        mac = mac.trim().toUpperCase().replace(/-/g, ":");
        localStorage.setItem(key, mac);
        return mac;
      }
      return null;
    };

    smartConn = await connectGanCube(macProvider);
    const name = smartConn.deviceName || "GAN Smart Cube";
    if ($("smart-device-name")) $("smart-device-name").textContent = name;
    if ($("smart-conn-status")) $("smart-conn-status").textContent = "Connected • Turn cube to test";
    $("smart-disconnected-box")?.classList.add("hidden");
    $("smart-connected-box")?.classList.remove("hidden");
    ctx.showToast(`Connected to ${name}!`);

    smartConn.events$.subscribe((ev) => {
      if (ev.type === "MOVE") {
        const moveStr = typeof ev.move === "string" ? ev.move : ev.move?.move;
        if (moveStr) onSmartTurn(moveStr);
      } else if (ev.type === "GYRO" && ev.quaternion && smartView && !smartView.dragging) {
        const q = ev.quaternion;
        const sinp = 2 * (q.w * q.y - q.z * q.x);
        smartView.pitch = Math.abs(sinp) >= 1 ? Math.sign(sinp) * 1.4 : Math.asin(sinp);
        smartView.yaw = -Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
        smartView.draw();
      } else if (ev.type === "BATTERY" && $("smart-battery-badge")) {
        $("smart-battery-badge").textContent = `${ev.batteryLevel}%`;
        $("smart-battery-badge").classList.remove("hidden");
      } else if (ev.type === "DISCONNECT") {
        $("smart-disconnected-box")?.classList.remove("hidden");
        $("smart-connected-box")?.classList.add("hidden");
        ctx.showToast("GAN cube disconnected");
      }
    });

    try { await smartConn.sendCubeCommand({ type: "REQUEST_BATTERY" }); } catch {}
    resetSmartTracker();
    mountSmartCube(true);
  } catch (err) {
    console.warn("GAN connect error:", err);
    if (err?.name !== "NotFoundError") ctx.showToast(err?.message || "GAN connection failed — check MAC address");
  }
}

async function connectGoCube() {
  if (!navigator.bluetooth) { ctx.showToast("Web Bluetooth requires Chrome or Edge."); return; }
  try {
    const dev = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: "GoCube" }, { namePrefix: "Rubiks" }],
      optionalServices: ["6e400001-b5a3-f393-e0a9-e50e24dcca9e"],
    });
    const srv = await dev.gatt.connect();
    if ($("smart-device-name")) $("smart-device-name").textContent = dev.name || "GoCube";
    if ($("smart-conn-status")) $("smart-conn-status").textContent = "Connected • Turn cube to test";
    $("smart-disconnected-box")?.classList.add("hidden");
    $("smart-connected-box")?.classList.remove("hidden");
    for (const s of await srv.getPrimaryServices()) for (const c of await s.getCharacteristics()) {
      if (c.properties.notify) {
        await c.startNotifications();
        c.addEventListener("characteristicvaluechanged", (e) => {
          const dv = e.target.value;
          if (dv.byteLength >= 8 && dv.getUint8(0) === 0x2a) {
            const f = ["B", "F", "U", "D", "L", "R"][dv.getUint8(1)];
            if (f) onSmartTurn(dv.getUint8(2) === 1 ? f : f + "'");
          }
        });
      }
    }
    ctx.showToast(`Connected to ${dev.name}!`);
    resetSmartTracker(); mountSmartCube(true);
  } catch (e) { if (e?.name !== "NotFoundError") ctx.showToast(e?.message || "GoCube connection failed"); }
}

export function initCubes(context) {
  ctx = context;
  try { vcSolves = JSON.parse(localStorage.getItem(STORAGE_VC_SOLVES_KEY)) || []; } catch { vcSolves = []; }

  $("vc-new-scramble-btn")?.addEventListener("click", () => { $("vc-new-scramble-btn").blur(); scrambleVc(); });
  $("vc-reset-btn")?.addEventListener("click", () => { $("vc-reset-btn").blur(); resetVc(); });
  $("vc-keymap-toggle-btn")?.addEventListener("click", () => $("vc-keymap-card")?.classList.toggle("hidden"));
  $("vc-touch-pad")?.addEventListener("click", (e) => { const b = e.target.closest("button[data-vcmove]"); if (b) { b.blur(); turnVc(b.dataset.vcmove); } });
  $("vc-clear-btn")?.addEventListener("click", () => { if (vcSolves.length && confirm(`Clear ${vcSolves.length} Virtual Cube solves?`)) { vcSolves = []; localStorage.setItem(STORAGE_VC_SOLVES_KEY, "[]"); renderVcStatsAndHistory(); } });
  $("vc-solve-list")?.addEventListener("click", (e) => { const d = e.target.closest("button[data-vcdel]"); if (d) { vcSolves = vcSolves.filter((s) => s.id !== d.dataset.vcdel); localStorage.setItem(STORAGE_VC_SOLVES_KEY, JSON.stringify(vcSolves)); renderVcStatsAndHistory(); } });
  renderVcStatsAndHistory();

  const discBox = $("smart-disconnected-box");
  if (discBox && !$("smart-gocube-btn")) {
    const goBtn = document.createElement("button");
    goBtn.id = "smart-gocube-btn"; goBtn.type = "button"; goBtn.className = "btn-outline full-width";
    goBtn.style.marginTop = "0.4rem"; goBtn.textContent = "Connect GoCube";
    goBtn.addEventListener("click", connectGoCube);
    discBox.insertBefore(goBtn, $("smart-virtual-btn"));

    const resetMacBtn = document.createElement("button");
    resetMacBtn.type = "button"; resetMacBtn.className = "btn-text full-width";
    resetMacBtn.style.marginTop = "0.2rem"; resetMacBtn.textContent = "Clear Saved GAN MAC";
    resetMacBtn.addEventListener("click", () => {
      Object.keys(localStorage).forEach((k) => { if (k.startsWith(STORAGE_GAN_MAC_PREFIX)) localStorage.removeItem(k); });
      ctx.showToast("Saved GAN MAC cleared");
    });
    discBox.appendChild(resetMacBtn);
  }

  $("smart-connect-btn")?.addEventListener("click", connectGan);
  $("smart-disconnect-btn")?.addEventListener("click", () => {
    try { smartConn?.disconnect?.(); } catch {}
    smartConn = null; $("smart-disconnected-box")?.classList.remove("hidden"); $("smart-connected-box")?.classList.add("hidden"); $("smart-battery-badge")?.classList.add("hidden"); ctx.showToast("Cube disconnected");
  });
  $("smart-new-scramble-btn")?.addEventListener("click", () => ctx.loadNextScramble("333").then(() => { if ($("smart-scramble-text")) $("smart-scramble-text").textContent = ctx.getCurrentScramble(); resetSmartTracker(); }));
  $("smart-reset-cube-btn")?.addEventListener("click", () => { smartView?.resetCamera(); resetSmartTracker(); ctx.showToast("View reset"); });
  $("smart-virtual-btn")?.addEventListener("click", () => { smartVirtual = !smartVirtual; $("smart-virtual-btn").classList.toggle("active", smartVirtual); ctx.showToast(smartVirtual ? "Keyboard mode on: U, D, L, R, F, B" : "Keyboard mode off"); resetSmartTracker(); });
  window.addEventListener("keydown", (e) => {
    if (!smartVirtual || ctx.getActiveTab() !== "smart") return;
    const k = e.key.toUpperCase();
    if (["U", "D", "L", "R", "F", "B"].includes(k)) onSmartTurn(e.shiftKey ? `${k}'` : k);
  });
  if ($("smart-scramble-text")) $("smart-scramble-text").textContent = ctx.getCurrentScramble() || "Loading...";
  resetSmartTracker();
}