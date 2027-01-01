// StyleKit · Figma plugin. No runtime dependencies.
const regular = { family: "Inter", style: "Regular" };
const bold = { family: "Inter", style: "Bold" };

function rgb(hex) {
  return { r: parseInt(hex.slice(1, 3), 16) / 255,
    g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 };
}

function solid(hex, opacity) {
  return [{ type: "SOLID", color: rgb(hex), opacity: opacity === undefined ? 1 : opacity }];
}

function asHex(c) {
  return "#" + [c.r, c.g, c.b].map(n =>
    ("0" + Math.round(n * 255).toString(16)).slice(-2)).join("").toUpperCase();
}

function metric(m) {
  if (!m || m.unit === "AUTO") return "авто";
  return Math.round(m.value * 100) / 100 + (m.unit === "PERCENT" ? "%" : " px");
}

function scan(roots) {
  const palette = new Map(), typography = new Map(), seen = new Set();
  function add(color, opacity) {
    if (opacity <= 0) return;
    const hex = asHex(color);
    const alpha = Math.max(0.01, Math.round(opacity * 10000) / 100);
    const key = hex + "/" + alpha;
    if (!palette.has(key)) palette.set(key, { hex, alpha });
  }
  function paints(list) {
    if (!Array.isArray(list)) return;
    for (const p of list) {
      if (p.visible === false) continue;
      const a = p.opacity === undefined ? 1 : p.opacity;
      if (p.type === "SOLID") add(p.color, a);
      else if (p.type.indexOf("GRADIENT_") === 0)
        for (const stop of p.gradientStops) add(stop.color, a * stop.color.a);
    }
  }
  const stack = roots.slice().reverse();
  while (stack.length) {
    const n = stack.pop();
    if (seen.has(n.id) || n.visible === false || n.opacity === 0) continue;
    seen.add(n.id);
    if (seen.size > 20000) throw Error("Больше 20 000 слоёв. Выдели часть макета.");
    if (n.type === "TEXT") {
      const fields = ["fontName", "fontSize", "lineHeight", "letterSpacing", "fills"];
      for (const run of n.getStyledTextSegments(fields)) {
        paints(run.fills);
        const style = { family: run.fontName.family, style: run.fontName.style,
          size: run.fontSize, line: metric(run.lineHeight), tracking: metric(run.letterSpacing) };
        typography.set(JSON.stringify(style), style);
      }
    } else if ("fills" in n) paints(n.fills);
    if ("strokes" in n && n.strokeWeight !== 0) paints(n.strokes);
    if ("children" in n) {
      const kids = n.children;
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
  }
  return { layers: seen.size, colors: Array.from(palette.values()),
    styles: Array.from(typography.values()).sort((a,b) => b.size - a.size) };
}

function fontKey(font) { return JSON.stringify([font.family, font.style]); }

async function loadFonts(styles) {
  await Promise.all([regular, bold].map(f => figma.loadFontAsync(f)));
  const missing = new Set(), fonts = new Map();
  for (const s of styles) fonts.set(fontKey(s), { family: s.family, style: s.style });
  await Promise.all(Array.from(fonts.values()).map(async f => {
    try { await figma.loadFontAsync(f); } catch (_) { missing.add(fontKey(f)); }
  }));
  return missing;
}

// Use standard desktop Plugin API frames with auto layout.
function stackFrame(parent, name, width, gap, horizontal) {
  const f = figma.createFrame();
  if (parent) parent.appendChild(f);
  f.name = name;
  f.fills = [];
  f.layoutMode = horizontal ? "HORIZONTAL" : "VERTICAL";
  f.resize(width, 10);
  f.primaryAxisSizingMode = horizontal ? "FIXED" : "AUTO";
  f.counterAxisSizingMode = horizontal ? "AUTO" : "FIXED";
  if (horizontal) f.counterAxisAlignItems = "CENTER";
  f.itemSpacing = gap;
  f.clipsContent = false;
  return f;
}

function guide(data, title, dark, missing, position) {
  const paper = dark ? "#16191E" : "#FFFFFF";
  const ink = dark ? "#F7F9FD" : "#16191E";
  const grey = dark ? "#B5BBC7" : "#5D6472";
  const line = dark ? "#363B44" : "#DFE2E7";
  const w = 960;
  function label(parent, text, width, size, font, color, right) {
    const t = figma.createText();
    parent.appendChild(t);
    t.fontName = font || regular;
    t.fontSize = size;
    t.fills = solid(color || ink);
    t.characters = text;
    t.resize(width, 10);
    t.textAutoResize = "HEIGHT";
    if (right) t.textAlignHorizontal = "RIGHT";
    return t;
  }
  function block(parent, name, width, height, hex, opacity) {
    const r = figma.createRectangle();
    parent.appendChild(r);
    r.name = name;
    r.resize(width, height);
    r.fills = solid(hex, opacity);
    return r;
  }
  const root = stackFrame(null, "StyleKit / " + title, w + 128, 48);
  try {
    root.x = position.x;
    root.y = position.y;
    root.fills = solid(paper);
    root.paddingTop = root.paddingBottom = 56;
    root.paddingLeft = root.paddingRight = 64;
    const head = stackFrame(root, "Обложка", w, 22);
    const top = stackFrame(head, "Колонтитул", w, 0, true);
    label(top, "StyleKit", 480, 18, bold);
    label(top, "ВИЗУАЛЬНЫЙ ГАЙД", 480, 13, regular, grey, true);
    label(head, title, w, 64, bold);
    const strip = stackFrame(head, "Акцент", w, 0, true);
    const accents = data.colors.length ? data.colors.slice(0, 12) : [{ hex: ink }];
    for (const c of accents) block(strip, c.hex, w / accents.length, 8, c.hex);
    let sectionIndex = 0;
    function section(name, count) {
      const body = stackFrame(root, name, w, 24);
      const h = stackFrame(body, "Заголовок", w, 0, true);
      label(h, "0" + (++sectionIndex), 58, 16, regular, grey);
      label(h, name, 802, 30, bold);
      label(h, String(count), 100, 18, regular, grey, true);
      return body;
    }
    if (data.colors.length) {
      const body = section("Палитра", data.colors.length);
      let row;
      data.colors.forEach((c, i) => {
        if (i % 5 === 0) row = stackFrame(body, "Цвета", w, 15, true);
        const tile = stackFrame(row, c.hex, 180, 10);
        const color = block(tile, c.hex, 180, 114, c.hex, c.alpha / 100);
        color.cornerRadius = 10;
        color.strokes = solid(ink, 0.12);
        color.strokeAlign = "INSIDE";
        const caption = stackFrame(tile, "Значение", 180, 0, true);
        label(caption, c.hex, 105, 17, bold);
        label(caption, c.alpha + "%", 75, 14, regular, grey, true);
      });
    }
    if (data.styles.length) {
      const body = section("Типографика", data.styles.length);
      for (const s of data.styles) {
        block(body, "Линия", w, 1, line);
        const row = stackFrame(body, s.family + " / " + s.size, w, 20, true);
        const info = stackFrame(row, "Шрифт", 300, 6);
        label(info, s.family, 300, 20, bold);
        const fallback = missing.has(fontKey(s));
        label(info, s.style + (fallback ? " · образец в Inter" : ""), 300, 15, regular, grey);
        const face = fallback ? regular : { family: s.family, style: s.style };
        label(row, "Aa Bb 0123", 370, Math.max(18, Math.min(54, s.size)), face);
        const spec = stackFrame(row, "Параметры", 250, 6);
        label(spec, s.size + " px / " + s.line, 250, 18, bold, ink, true);
        label(spec, "Трекинг " + s.tracking, 250, 14, regular, grey, true);
      }
    }
    return root;
  } catch (error) {
    root.remove();
    throw error;
  }
}

// Desktop entry point
function placement(page, roots) {
  const box = roots[0].absoluteBoundingBox;
  let right = box ? box.x + box.width : 0;
  for (const n of page.children) {
    const bounds = n.absoluteBoundingBox;
    if (bounds) right = Math.max(right, bounds.x + bounds.width);
  }
  return { x: Math.ceil(right) + 120, y: box ? Math.round(box.y) : 0 };
}

function start() {
  let busy = false;
  figma.showUI(__html__, { width: 380, height: 508, title: "StyleKit" });
  function preview() {
    if (busy) return;
    try {
      const selection = figma.currentPage.selection;
      const data = scan(selection);
      figma.ui.postMessage({ type: "preview", selected: selection.length,
        name: selection.length === 1 ? selection[0].name : "Визуальный стиль",
        layers: data.layers, colors: data.colors.slice(0, 9), count: data.colors.length,
        samples: data.styles.slice(0, 3), styles: data.styles.length });
    } catch (e) { figma.ui.postMessage({ type: "error", reset: true, message: e.message }); }
  }
  figma.on("selectionchange", preview);
  figma.ui.onmessage = async msg => {
    if (busy || !msg) return;
    if (msg.type === "refresh") return preview();
    if (msg.type !== "build") return;
    busy = true;
    try {
      const page = figma.currentPage, roots = page.selection;
      const data = scan(roots);
      if (!msg.palette) data.colors = [];
      if (!msg.typefaces) data.styles = [];
      if (!data.colors.length && !data.styles.length) throw Error("Выбери слои с цветами или текстом.");
      if (data.colors.length > 500 || data.styles.length > 300)
        throw Error("Слишком много образцов. Выдели часть макета или отключи один раздел.");
      const title = String(msg.title || "").trim().slice(0, 72) || "Визуальный стиль";
      const missing = await loadFonts(data.styles);
      if (page.id !== figma.currentPage.id || JSON.stringify(roots.map(n=>n.id)) !== JSON.stringify(page.selection.map(n=>n.id)))
        throw Error("Выделение изменилось. Нажми «Обновить» и попробуй ещё раз.");
      const frame = guide(data, title, !!msg.dark, missing, placement(page, roots));
      page.selection = [frame];
      figma.viewport.scrollAndZoomIntoView([frame]);
      figma.closePlugin(missing.size ? "Гайдлайн готов. Для недоступных шрифтов использован Inter." : "Гайдлайн готов");
    } catch (e) {
      busy = false;
      figma.ui.postMessage({ type: "error", message: e.message || "Не удалось создать гайдлайн." });
    }
  };
}
if (typeof figma !== "undefined") start();
