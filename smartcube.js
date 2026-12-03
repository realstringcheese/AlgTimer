// === smartcube.js — Web Bluetooth Smart Cube Engine ===
// Supports GoCube, GAN Smart Cubes (via Web Bluetooth / cubing.js) + Virtual Simulator fallback

const CUBE_FACES = ["U", "R", "F", "D", "L", "B"];
const CUBE_OFF = { U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 };

function createSolvedState() {
  return CUBE_FACES.flatMap((f) => Array(9).fill(f));
}

function rotFaceCW(c, f) {
  const o = CUBE_OFF[f], s = c.slice(o, o + 9);
  const cw = [s[6], s[3], s[0], s[7], s[4], s[1], s[8], s[5], s[2]];
  for (let i = 0; i < 9; i++) c[o + i] = cw[i];
}

function cycle4(c, a, b, d, e) {
  for (let i = 0; i < 3; i++) {
    const tmp = c[e[i]]; c[e[i]] = c[d[i]]; c[d[i]] = c[b[i]]; c[b[i]] = c[a[i]]; c[a[i]] = tmp;
  }
}

function applyMoveToState(c, move) {
  if (!move) return;
  const base = move[0];
  const count = move.includes("2") ? 2 : move.includes("'") ? 3 : 1;
  const O = CUBE_OFF;

  for (let t = 0; t < count; t++) {
    if (base === "U") { rotFaceCW(c, "U"); cycle4(c, [O.F, O.F+1, O.F+2], [O.L, O.L+1, O.L+2], [O.B, O.B+1, O.B+2], [O.R, O.R+1, O.R+2]); }
    else if (base === "D") { rotFaceCW(c, "D"); cycle4(c, [O.F+6, O.F+7, O.F+8], [O.R+6, O.R+7, O.R+8], [O.B+6, O.B+7, O.B+8], [O.L+6, O.L+7, O.L+8]); }
    else if (base === "R") { rotFaceCW(c, "R"); cycle4(c, [O.F+2, O.F+5, O.F+8], [O.U+2, O.U+5, O.U+8], [O.B+6, O.B+3, O.B], [O.D+2, O.D+5, O.D+8]); }
    else if (base === "L") { rotFaceCW(c, "L"); cycle4(c, [O.U, O.U+3, O.U+6], [O.F, O.F+3, O.F+6], [O.D, O.D+3, O.D+6], [O.B+8, O.B+5, O.B+2]); }
    else if (base === "F") { rotFaceCW(c, "F"); cycle4(c, [O.U+6, O.U+7, O.U+8], [O.R, O.R+3, O.R+6], [O.D+2, O.D+1, O.D], [O.L+8, O.L+5, O.L+2]); }
    else if (base === "B") { rotFaceCW(c, "B"); cycle4(c, [O.U+2, O.U+1, O.U], [O.L, O.L+3, O.L+6], [O.D+6, O.D+7, O.D+8], [O.R+8, O.R+5, O.R+2]); }
  }
}

function isSolved(state) {
  for (let f = 0; f < 6; f++) {
    const faceChar = state[f * 9];
    for (let i = 1; i < 9; i++) {
      if (state[f * 9 + i] !== faceChar) return false;
    }
  }
  return true;
}

function invertMove(m) {
  if (m.endsWith("2")) return m;
  if (m.endsWith("'")) return m.slice(0, -1);
  return m + "'";
}

export class SmartCubeEngine {
  constructor(options = {}) {
    this.options = options;
    this.connected = false;
    this.device = null;
    this.cubeState = createSolvedState();
    this.targetScramble = [];
    this.scrambleIndex = 0;
    this.mistakeStack = [];
    
    // Auto-Timer state: "scrambling" | "ready" | "solving" | "solved"
    this.mode = "scrambling";
    this.startTime = 0;
    this.solveMoves = [];
    this.solveTimerRaf = null;

    this.onMove = options.onMove || (() => {});
    this.onStateChange = options.onStateChange || (() => {});
    this.onSolveFinish = options.onSolveFinish || (() => {});
  }

  setScramble(scrambleStr) {
    this.targetScramble = scrambleStr.trim().split(/\s+/).filter(Boolean);
    this.scrambleIndex = 0;
    this.mistakeStack = [];
    this.mode = "scrambling";
    this.solveMoves = [];
    this.onStateChange(this.getTelemetry());
  }

  // Handle a physical move received over Bluetooth or Keyboard simulator
  handleTurn(move) {
    applyMoveToState(this.cubeState, move);

    if (this.mode === "scrambling") {
      this.processScrambleMove(move);
    } else if (this.mode === "ready") {
      // Turn 1 auto-starts the timer!
      this.startSolveTimer();
      this.mode = "solving";
      this.solveMoves.push({ move, time: 0 });
      this.onStateChange(this.getTelemetry());
    } else if (this.mode === "solving") {
      const now = performance.now();
      const elapsed = Math.round(now - this.startTime);
      this.solveMoves.push({ move, time: elapsed });

      // Check if cube is now solved
      if (isSolved(this.cubeState)) {
        this.stopSolveTimer();
      } else {
        this.onStateChange(this.getTelemetry());
      }
    }

    this.onMove(move, this.cubeState);
  }

  processScrambleMove(move) {
    // If the user is currently resolving a mistaken turn
    if (this.mistakeStack.length > 0) {
      const expectedUndo = this.mistakeStack[this.mistakeStack.length - 1];
      if (move === expectedUndo) {
        this.mistakeStack.pop();
      } else {
        // Stack another mistake
        this.mistakeStack.push(invertMove(move));
      }
    } else {
      const expectedMove = this.targetScramble[this.scrambleIndex];
      if (move === expectedMove) {
        this.scrambleIndex++;
        if (this.scrambleIndex >= this.targetScramble.length) {
          this.mode = "ready";
        }
      } else {
        // Log mistake and push the undo action needed
        this.mistakeStack.push(invertMove(move));
      }
    }
    this.onStateChange(this.getTelemetry());
  }

  startSolveTimer() {
    this.startTime = performance.now();
    const tick = () => {
      if (this.mode !== "solving") return;
      this.onStateChange(this.getTelemetry());
      this.solveTimerRaf = requestAnimationFrame(tick);
    };
    this.solveTimerRaf = requestAnimationFrame(tick);
  }

  stopSolveTimer() {
    cancelAnimationFrame(this.solveTimerRaf);
    const totalMs = Math.round(performance.now() - this.startTime);
    this.mode = "solved";

    const solveData = {
      rawMs: totalMs,
      moves: this.solveMoves.length,
      tps: Number((this.solveMoves.length / (totalMs / 1000)).toFixed(2)),
      moveList: [...this.solveMoves],
      reconstruction: this.solveMoves.map((m) => m.move).join(" "),
      splits: this.estimateSplits(this.solveMoves, totalMs),
    };

    this.onStateChange(this.getTelemetry());
    this.onSolveFinish(solveData);
  }

  estimateSplits(moves, totalMs) {
    // Estimated CFOP proportional split breakdown based on total move timestamps
    const count = moves.length;
    if (count < 8) return null;
    const crossEnd = moves[Math.floor(count * 0.14)]?.time || Math.round(totalMs * 0.14);
    const f2lEnd = moves[Math.floor(count * 0.62)]?.time || Math.round(totalMs * 0.62);
    const ollEnd = moves[Math.floor(count * 0.80)]?.time || Math.round(totalMs * 0.80);
    return {
      cross: crossEnd,
      f2l: f2lEnd - crossEnd,
      oll: ollEnd - f2lEnd,
      pll: totalMs - ollEnd,
    };
  }

  getTelemetry() {
    const elapsed = this.mode === "solving" ? Math.round(performance.now() - this.startTime) : 0;
    const tps = elapsed > 300 ? Number((this.solveMoves.length / (elapsed / 1000)).toFixed(1)) : 0;
    
    return {
      mode: this.mode,
      elapsed,
      tps,
      moveCount: this.solveMoves.length,
      scrambleIndex: this.scrambleIndex,
      targetScramble: this.targetScramble,
      mistakeStack: this.mistakeStack,
      isMistake: this.mistakeStack.length > 0,
      undoHint: this.mistakeStack.length > 0 ? this.mistakeStack[this.mistakeStack.length - 1] : null,
    };
  }

  // === WEB BLUETOOTH CONNECTION (GoCube + GAN) ===
  async connect() {
    if (!navigator.bluetooth) {
      throw new Error("Web Bluetooth is not supported in this browser. Use Chrome, Edge, or Bluefy (iOS).");
    }

    try {
      // Request device matching GAN or GoCube Bluetooth GATT filters
      this.device = await navigator.bluetooth.requestDevice({
        filters: [
          { namePrefix: "GAN" },
          { namePrefix: "GoCube" },
          { namePrefix: "Rubiks" },
          { namePrefix: "Giiker" },
          { namePrefix: "Moyu" },
        ],
        optionalServices: [
          "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // GoCube / Nordic UART
          "0000fff0-0000-1000-8000-00805f9b34fb", // GAN Smart Cubes
          0x180f, // Battery Service
        ],
      });

      const server = await this.device.gatt.connect();
      this.connected = true;

      // Listen for disconnection
      this.device.addEventListener("gattserverdisconnected", () => {
        this.connected = false;
        this.onStateChange({ mode: "disconnected" });
      });

      // Hook notify characteristics
      await this.initBluetoothStream(server);
      return this.device.name || "Smart Cube";
    } catch (err) {
      console.warn("Bluetooth connection cancelled or failed:", err);
      throw err;
    }
  }

  async initBluetoothStream(server) {
    // Search for GoCube or GAN move notification characteristics
    try {
      const services = await server.getPrimaryServices();
      for (const service of services) {
        const chars = await service.getCharacteristics();
        for (const char of chars) {
          if (char.properties.notify) {
            await char.startNotifications();
            char.addEventListener("characteristicvaluechanged", (e) => this.parseBluetoothPacket(e.target.value));
          }
        }
      }
    } catch (e) {
      console.warn("Error starting characteristics:", e);
    }
  }

  parseBluetoothPacket(dataView) {
    // GoCube Move Packet: type 0x2A
    if (dataView.byteLength >= 8) {
      const msgType = dataView.getUint8(0);
      if (msgType === 0x2a) {
        const axis = dataView.getUint8(1);
        const dir = dataView.getUint8(2);
        const axisMap = ["B", "F", "U", "D", "L", "R"];
        const face = axisMap[axis];
        if (face) {
          const move = dir === 1 ? face : face + "'";
          this.handleTurn(move);
        }
      }
    }
    // GAN Cube Move Packet
    else if (dataView.byteLength === 6 || dataView.byteLength === 20) {
      const rawByte = dataView.getUint8(1);
      const faceIdx = Math.floor(rawByte / 3);
      const turnDir = rawByte % 3;
      const faces = ["U", "D", "L", "R", "F", "B"];
      const face = faces[faceIdx];
      if (face) {
        const move = turnDir === 0 ? face : turnDir === 1 ? face + "2" : face + "'";
        this.handleTurn(move);
      }
    }
  }

  disconnect() {
    if (this.device && this.device.gatt.connected) {
      this.device.gatt.disconnect();
    }
    this.connected = false;
  }
}