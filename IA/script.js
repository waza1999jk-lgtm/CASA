/* =========================================================
   TRAZADO — lógica del constructor de planos 2D
   =========================================================
   Regla de estabilidad (simple, a propósito):
   - El suelo (última fila) y los pilares son siempre estables.
   - Cualquier otra pieza es estable en la medida en que esté
     conectada, celda por celda, a una fuente estable.
   - La distancia (en pasos) hasta esa fuente define el color:
     cerca del suelo/pilar = tono neutro; lejos o desconectada
     = rojo.
   ========================================================= */

(function () {
  "use strict";

  const COLS = 18;
  const ROWS = 11;
  const GROUND_ROW = ROWS - 1;
  const MAX_HOPS = 5; // a partir de aquí, el rojo ya es máximo

  const PIECE_DEFS = {
    pilar:   { label: "Pilar" },
    pared:   { label: "Pared" },
    puerta:  { label: "Puerta" },
    ventana: { label: "Ventana" }
  };

  const gridEl = document.getElementById("grid");
  const toolButtons = Array.from(document.querySelectorAll(".tool"));
  const btnRotate = document.getElementById("btn-rotate");
  const btnCancel = document.getElementById("btn-cancel");
  const btnReset = document.getElementById("btn-reset");
  const swatchesEl = document.getElementById("swatches");
  const customColorInput = document.getElementById("custom-color");
  const statTotal = document.getElementById("stat-total");
  const statEstable = document.getElementById("stat-estable");
  const statCritica = document.getElementById("stat-critica");

  // occupancy[row][col] = pieceId | null
  let occupancy = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  let pieces = {}; // id -> { id, type, row, col, w, h, el }
  let nextId = 1;

  let armed = null; // { type, w, h }
  let hoverCell = null;

  /* ---------- construir la cuadrícula ---------- */

  function buildGrid() {
    gridEl.style.setProperty("--cols", COLS);
    gridEl.style.setProperty("--rows", ROWS);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = document.createElement("div");
        cell.className = "cell" + (r === GROUND_ROW ? " ground" : "");
        cell.dataset.row = r;
        cell.dataset.col = c;
        gridEl.appendChild(cell);
      }
    }
  }

  function cellsOf(list) {
    return list;
  }

  /* ---------- selección de herramienta ---------- */

  toolButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const type = btn.dataset.type;
      // Volver a hacer clic en la misma herramienta la re-arma con su
      // orientación original (útil para deshacer un giro), en vez de
      // desarmarla — eso es trabajo del botón "Cancelar" o Escape.
      armed = {
        type,
        w: parseInt(btn.dataset.w, 10),
        h: parseInt(btn.dataset.h, 10)
      };
      toolButtons.forEach((b) => b.classList.toggle("armed", b === btn));
      btnRotate.disabled = false;
      btnCancel.disabled = false;
      clearPreview();
    });
  });

  function disarm() {
    armed = null;
    toolButtons.forEach((b) => b.classList.remove("armed"));
    btnRotate.disabled = true;
    btnCancel.disabled = true;
    clearPreview();
  }

  btnCancel.addEventListener("click", disarm);

  btnRotate.addEventListener("click", rotateArmed);

  document.addEventListener("keydown", (e) => {
    if (!armed) return;
    if (e.key.toLowerCase() === "r") rotateArmed();
    if (e.key === "Escape") disarm();
  });

  function rotateArmed() {
    if (!armed) return;
    const { w, h } = armed;
    armed.w = h;
    armed.h = w;
    if (hoverCell) updatePreview(hoverCell.row, hoverCell.col);
  }

  /* ---------- interacción con la cuadrícula ---------- */

  gridEl.addEventListener("mousemove", (e) => {
    const cell = e.target.closest(".cell");
    if (!cell) return;
    const row = parseInt(cell.dataset.row, 10);
    const col = parseInt(cell.dataset.col, 10);
    hoverCell = { row, col };
    updatePreview(row, col);
  });

  gridEl.addEventListener("mouseleave", clearPreview);

  gridEl.addEventListener("click", (e) => {
    // Un clic sobre una pieza ya colocada lo maneja su propio listener
    // (ver placePiece). Aquí solo se procesan clics sobre celdas vacías.
    const cell = e.target.closest(".cell");
    if (!cell) return;

    const row = parseInt(cell.dataset.row, 10);
    const col = parseInt(cell.dataset.col, 10);

    if (!armed) return;
    if (!canPlace(row, col, armed.w, armed.h)) return;

    placePiece(armed.type, row, col, armed.w, armed.h);
    recomputeStability();
  });

  function clearPreview() {
    gridEl.querySelectorAll(".cell.preview-ok, .cell.preview-bad").forEach((c) => {
      c.classList.remove("preview-ok", "preview-bad");
    });
  }

  function updatePreview(row, col) {
    clearPreview();
    if (!armed) return;
    const ok = canPlace(row, col, armed.w, armed.h);
    for (let dr = 0; dr < armed.h; dr++) {
      for (let dc = 0; dc < armed.w; dc++) {
        const r = row + dr, c = col + dc;
        if (r >= ROWS || c >= COLS) continue;
        const cell = gridEl.querySelector(
          `.cell[data-row="${r}"][data-col="${c}"]`
        );
        if (cell) cell.classList.add(ok ? "preview-ok" : "preview-bad");
      }
    }
  }

  function canPlace(row, col, w, h) {
    if (row + h > ROWS || col + w > COLS) return false;
    for (let dr = 0; dr < h; dr++) {
      for (let dc = 0; dc < w; dc++) {
        if (occupancy[row + dr][col + dc]) return false;
      }
    }
    return true;
  }

  /* ---------- colocar / quitar piezas ---------- */

  function placePiece(type, row, col, w, h) {
    const id = "p" + nextId++;
    for (let dr = 0; dr < h; dr++) {
      for (let dc = 0; dc < w; dc++) {
        occupancy[row + dr][col + dc] = id;
      }
    }

    const el = document.createElement("div");
    el.className = "piece " + type;
    el.dataset.id = id;
    el.title = "Clic para quitar";
    el.style.left = col * cellSize() + "px";
    el.style.top = row * cellSize() + "px";
    el.style.width = w * cellSize() + "px";
    el.style.height = h * cellSize() + "px";

    // La pieza queda encima de su celda en el DOM, así que su propio
    // clic es lo que debe manejar la eliminación (un clic "a través"
    // de ella nunca llegaría a la celda de abajo).
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      removePiece(id);
    });
    el.addEventListener("mouseenter", clearPreview);

    gridEl.appendChild(el);

    pieces[id] = { id, type, row, col, w, h, el };
  }

  function removePiece(id) {
    const piece = pieces[id];
    if (!piece) return;
    for (let dr = 0; dr < piece.h; dr++) {
      for (let dc = 0; dc < piece.w; dc++) {
        occupancy[piece.row + dr][piece.col + dc] = null;
      }
    }
    piece.el.remove();
    delete pieces[id];
    recomputeStability();
  }

  function cellSize() {
    const value = getComputedStyle(gridEl).getPropertyValue("--cell").trim();
    return parseFloat(value);
  }

  /* ---------- cálculo de estabilidad (BFS) ---------- */

  function recomputeStability() {
    // distancia mínima (en celdas) de cada casilla ocupada hasta
    // una fuente estable: el suelo o un pilar.
    const dist = Array.from({ length: ROWS }, () => Array(COLS).fill(Infinity));
    const queue = [];

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const id = occupancy[r][c];
        if (!id) continue;
        const piece = pieces[id];
        const isSource = r === GROUND_ROW || piece.type === "pilar";
        if (isSource) {
          dist[r][c] = 0;
          queue.push([r, c]);
        }
      }
    }

    let head = 0;
    while (head < queue.length) {
      const [r, c] = queue[head++];
      const neighbors = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
      for (const [nr, nc] of neighbors) {
        if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
        if (!occupancy[nr][nc]) continue;
        if (dist[nr][nc] > dist[r][c] + 1) {
          dist[nr][nc] = dist[r][c] + 1;
          queue.push([nr, nc]);
        }
      }
    }

    let estableCount = 0;
    let criticaCount = 0;

    Object.values(pieces).forEach((piece) => {
      let minDist = Infinity;
      for (let dr = 0; dr < piece.h; dr++) {
        for (let dc = 0; dc < piece.w; dc++) {
          minDist = Math.min(minDist, dist[piece.row + dr][piece.col + dc]);
        }
      }
      const t = minDist === Infinity ? 1 : Math.min(minDist / MAX_HOPS, 1);
      piece.el.style.backgroundColor = mixColor(t);

      if (t <= 0.34) estableCount++;
      else if (t >= 0.75) criticaCount++;
    });

    statTotal.textContent = Object.keys(pieces).length;
    statEstable.textContent = estableCount;
    statCritica.textContent = criticaCount;
  }

  // interpola entre grafito (estable) y rojo (inestable)
  const STABLE_RGB = [83, 86, 92];   // --graphite
  const ALERT_RGB = [178, 58, 46];   // --alert

  function mixColor(t) {
    const r = Math.round(STABLE_RGB[0] + (ALERT_RGB[0] - STABLE_RGB[0]) * t);
    const g = Math.round(STABLE_RGB[1] + (ALERT_RGB[1] - STABLE_RGB[1]) * t);
    const b = Math.round(STABLE_RGB[2] + (ALERT_RGB[2] - STABLE_RGB[2]) * t);
    return `rgb(${r}, ${g}, ${b})`;
  }

  /* ---------- fondo del plano ---------- */

  const BG_PRESETS = [
    "#ffffff", "#f4f4f3", "#e4e4e3", "#c9cace", "#53565c", "#1b1c1e"
  ];

  function buildSwatches() {
    BG_PRESETS.forEach((color) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch";
      btn.style.background = color;
      if (color === "#ffffff") btn.classList.add("active");
      btn.addEventListener("click", () => setBackground(color, btn));
      swatchesEl.appendChild(btn);
    });
  }

  function setBackground(color, activeBtn) {
    gridEl.style.setProperty("--plan-bg", color);
    document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
    if (activeBtn) activeBtn.classList.add("active");
    customColorInput.value = toHex(color);
  }

  function toHex(color) {
    if (color.startsWith("#")) return color;
    return "#ffffff";
  }

  customColorInput.addEventListener("input", (e) => {
    setBackground(e.target.value, null);
  });

  /* ---------- reiniciar ---------- */

  btnReset.addEventListener("click", () => {
    Object.keys(pieces).forEach(removePiece);
    disarm();
  });

  /* ---------- inicio ---------- */

  buildGrid();
  buildSwatches();
  recomputeStability();
})();
