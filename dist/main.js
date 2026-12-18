"use strict";
(() => {
  // src/features/rendered-rows.ts
  var serial = 0;
  var pending = /* @__PURE__ */ new Map();
  function acceptRenderedRows(message) {
    var _a;
    (_a = pending.get(message.id)) == null ? void 0 : _a(message);
  }
  async function readRenderedRows(text) {
    const svg = await text.exportAsync({ format: "SVG_STRING", svgOutlineText: false, useAbsoluteBounds: true });
    const id = ++serial;
    return new Promise((resolve2, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(Error("分行读取超时"));
      }, 1e4);
      pending.set(id, (message) => {
        var _a;
        clearTimeout(timeout);
        pending.delete(id);
        if (message.error || !((_a = message.rows) == null ? void 0 : _a.length)) reject(Error(message.error || "无法读取完整分行"));
        else resolve2(message.rows);
      });
      figma.ui.postMessage({ type: "parse-rendered-rows", id, svg, text: text.characters });
    });
  }

  // src/shared/line-center.ts
  function horizontalBounds(frame) {
    let left = Infinity;
    let right = -Infinity;
    const [[xx, xy, origin], [yx]] = frame.absoluteTransform;
    for (const child of frame.children) {
      if (!child.visible) continue;
      const [[a, b, x]] = child.relativeTransform;
      const dx = a * child.width;
      const dy = b * child.height;
      left = Math.min(left, x, x + dx, x + dy, x + dx + dy);
      right = Math.max(right, x, x + dx, x + dy, x + dx + dy);
      if (Math.abs(xy) < 1e-6 && Math.abs(yx) < 1e-6 && xx > 0) {
        const ink = "absoluteRenderBounds" in child ? child.absoluteRenderBounds : null;
        if (ink) {
          left = Math.min(left, (ink.x - origin) / xx);
          right = Math.max(right, (ink.x + ink.width - origin) / xx);
        }
      }
    }
    return { left, right };
  }
  function inkBox(piece, frame) {
    const copy = piece.clone();
    let vector;
    try {
      vector = figma.flatten([copy], frame);
      return { left: vector.x, right: vector.x + vector.width, top: vector.y, bottom: vector.y + vector.height };
    } finally {
      if (vector && !vector.removed) vector.remove();
      if (!copy.removed) copy.remove();
    }
  }
  function separateOverlappingRuns(frame) {
    let previous;
    let previousInk;
    let shift = 0;
    for (const piece of frame.children) {
      if (piece.type !== "TEXT" || !piece.visible || !piece.characters) continue;
      if (shift) piece.x += shift;
      let measured;
      if (previous && previous.x + previous.width >= piece.x - 1 && previous.characters.trim() && piece.characters.trim() && mayTouch(previous, piece)) {
        const a = previousInk != null ? previousInk : inkBox(previous, frame);
        const b = measured = inkBox(piece, frame);
        if (a.top < b.bottom && b.top < a.bottom && a.right > b.left + 0.01) {
          const correction = a.right - b.left + 0.25;
          piece.x += correction;
          shift += correction;
          b.left += correction;
          b.right += correction;
        }
      }
      previous = piece;
      previousInk = measured;
    }
  }
  function mayTouch(left, right) {
    const a = left.absoluteRenderBounds;
    const b = right.absoluteRenderBounds;
    if (!a || !b) return true;
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  }
  function captureLineCenter(frame) {
    const before = horizontalBounds(frame);
    const transform = frame.relativeTransform;
    return () => {
      separateOverlappingRuns(frame);
      const { left, right } = horizontalBounds(frame);
      const width = Math.max(0.01, right - left);
      if (Math.abs(width - frame.width) > 1e-4) frame.resizeWithoutConstraints(width, frame.height);
      if (Math.abs(left) > 1e-4) for (const child of frame.children) child.x -= left;
      const delta = (before.left + before.right - width) / 2;
      if (Math.abs(delta) > 1e-4) {
        const [[a, b, x], [c, d, y]] = transform;
        frame.relativeTransform = [[a, b, x + a * delta], [c, d, y + c * delta]];
      }
    };
  }
  function centerAfterTextChange(node, oldWidth, transform) {
    const parent = node.parent;
    if (parent && "layoutMode" in parent && parent.layoutMode !== "NONE" && node.layoutPositioning === "AUTO") return;
    const delta = (oldWidth - node.width) / 2;
    if (Math.abs(delta) < 1e-4) return;
    const [[a, b, x], [c, d, y]] = transform;
    node.relativeTransform = [[a, b, x + a * delta], [c, d, y + c * delta]];
  }

  // node_modules/diff/libesm/diff/base.js
  var Diff = class {
    diff(oldStr, newStr, options = {}) {
      let callback;
      if (typeof options === "function") {
        callback = options;
        options = {};
      } else if ("callback" in options) {
        callback = options.callback;
      }
      const oldString = this.castInput(oldStr, options);
      const newString = this.castInput(newStr, options);
      const oldTokens = this.removeEmpty(this.tokenize(oldString, options));
      const newTokens = this.removeEmpty(this.tokenize(newString, options));
      return this.diffWithOptionsObj(oldTokens, newTokens, options, callback);
    }
    diffWithOptionsObj(oldTokens, newTokens, options, callback) {
      var _a;
      const done = (value) => {
        value = this.postProcess(value, options);
        if (callback) {
          setTimeout(function() {
            callback(value);
          }, 0);
          return void 0;
        } else {
          return value;
        }
      };
      const newLen = newTokens.length, oldLen = oldTokens.length;
      let editLength = 1;
      let maxEditLength = newLen + oldLen;
      if (options.maxEditLength != null) {
        maxEditLength = Math.min(maxEditLength, options.maxEditLength);
      }
      const maxExecutionTime = (_a = options.timeout) !== null && _a !== void 0 ? _a : Infinity;
      const abortAfterTimestamp = Date.now() + maxExecutionTime;
      const bestPath = [{ oldPos: -1, lastComponent: void 0 }];
      let newPos = this.extractCommon(bestPath[0], newTokens, oldTokens, 0, options);
      if (bestPath[0].oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
        return done(this.buildValues(bestPath[0].lastComponent, newTokens, oldTokens));
      }
      let minDiagonalToConsider = -Infinity, maxDiagonalToConsider = Infinity;
      const execEditLength = () => {
        for (let diagonalPath = Math.max(minDiagonalToConsider, -editLength); diagonalPath <= Math.min(maxDiagonalToConsider, editLength); diagonalPath += 2) {
          let basePath;
          const removePath = bestPath[diagonalPath - 1], addPath = bestPath[diagonalPath + 1];
          if (removePath) {
            bestPath[diagonalPath - 1] = void 0;
          }
          let canAdd = false;
          if (addPath) {
            const addPathNewPos = addPath.oldPos - diagonalPath;
            canAdd = addPath && 0 <= addPathNewPos && addPathNewPos < newLen;
          }
          const canRemove = removePath && removePath.oldPos + 1 < oldLen;
          if (!canAdd && !canRemove) {
            bestPath[diagonalPath] = void 0;
            continue;
          }
          if (!canRemove || canAdd && removePath.oldPos < addPath.oldPos) {
            basePath = this.addToPath(addPath, true, false, 0, options);
          } else {
            basePath = this.addToPath(removePath, false, true, 1, options);
          }
          newPos = this.extractCommon(basePath, newTokens, oldTokens, diagonalPath, options);
          if (basePath.oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
            return done(this.buildValues(basePath.lastComponent, newTokens, oldTokens)) || true;
          } else {
            bestPath[diagonalPath] = basePath;
            if (basePath.oldPos + 1 >= oldLen) {
              maxDiagonalToConsider = Math.min(maxDiagonalToConsider, diagonalPath - 1);
            }
            if (newPos + 1 >= newLen) {
              minDiagonalToConsider = Math.max(minDiagonalToConsider, diagonalPath + 1);
            }
          }
        }
        editLength++;
      };
      if (callback) {
        (function exec() {
          setTimeout(function() {
            if (editLength > maxEditLength || Date.now() > abortAfterTimestamp) {
              return callback(void 0);
            }
            if (!execEditLength()) {
              exec();
            }
          }, 0);
        })();
      } else {
        while (editLength <= maxEditLength && Date.now() <= abortAfterTimestamp) {
          const ret = execEditLength();
          if (ret) {
            return ret;
          }
        }
      }
    }
    addToPath(path, added, removed, oldPosInc, options) {
      const last = path.lastComponent;
      if (last && !options.oneChangePerToken && last.added === added && last.removed === removed) {
        return {
          oldPos: path.oldPos + oldPosInc,
          lastComponent: { count: last.count + 1, added, removed, previousComponent: last.previousComponent }
        };
      } else {
        return {
          oldPos: path.oldPos + oldPosInc,
          lastComponent: { count: 1, added, removed, previousComponent: last }
        };
      }
    }
    extractCommon(basePath, newTokens, oldTokens, diagonalPath, options) {
      const newLen = newTokens.length, oldLen = oldTokens.length;
      let oldPos = basePath.oldPos, newPos = oldPos - diagonalPath, commonCount = 0;
      while (newPos + 1 < newLen && oldPos + 1 < oldLen && this.equals(oldTokens[oldPos + 1], newTokens[newPos + 1], options)) {
        newPos++;
        oldPos++;
        commonCount++;
        if (options.oneChangePerToken) {
          basePath.lastComponent = { count: 1, previousComponent: basePath.lastComponent, added: false, removed: false };
        }
      }
      if (commonCount && !options.oneChangePerToken) {
        basePath.lastComponent = { count: commonCount, previousComponent: basePath.lastComponent, added: false, removed: false };
      }
      basePath.oldPos = oldPos;
      return newPos;
    }
    equals(left, right, options) {
      if (options.comparator) {
        return options.comparator(left, right);
      } else {
        return left === right || !!options.ignoreCase && left.toLowerCase() === right.toLowerCase();
      }
    }
    removeEmpty(array) {
      const ret = [];
      for (let i = 0; i < array.length; i++) {
        if (array[i]) {
          ret.push(array[i]);
        }
      }
      return ret;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    castInput(value, options) {
      return value;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    tokenize(value, options) {
      return Array.from(value);
    }
    join(chars) {
      return chars.join("");
    }
    postProcess(changeObjects, options) {
      return changeObjects;
    }
    get useLongestToken() {
      return false;
    }
    buildValues(lastComponent, newTokens, oldTokens) {
      const components = [];
      let nextComponent;
      while (lastComponent) {
        components.push(lastComponent);
        nextComponent = lastComponent.previousComponent;
        delete lastComponent.previousComponent;
        lastComponent = nextComponent;
      }
      components.reverse();
      const componentLen = components.length;
      let componentPos = 0, newPos = 0, oldPos = 0;
      for (; componentPos < componentLen; componentPos++) {
        const component = components[componentPos];
        if (!component.removed) {
          if (!component.added && this.useLongestToken) {
            let value = newTokens.slice(newPos, newPos + component.count);
            value = value.map(function(value2, i) {
              const oldValue = oldTokens[oldPos + i];
              return oldValue.length > value2.length ? oldValue : value2;
            });
            component.value = this.join(value);
          } else {
            component.value = this.join(newTokens.slice(newPos, newPos + component.count));
          }
          newPos += component.count;
          if (!component.added) {
            oldPos += component.count;
          }
        } else {
          component.value = this.join(oldTokens.slice(oldPos, oldPos + component.count));
          oldPos += component.count;
        }
      }
      return components;
    }
  };

  // node_modules/diff/libesm/diff/character.js
  var CharacterDiff = class extends Diff {
  };
  var characterDiff = new CharacterDiff();
  function diffChars(oldStr, newStr, options) {
    return characterDiff.diff(oldStr, newStr, options);
  }

  // src/features/edit-line.ts
  var resultKey = "visualCenterSource";
  function editableLines(selection) {
    const found = /* @__PURE__ */ new Map();
    function visit(node) {
      if (!node.visible || node.locked) return;
      if (node.type === "FRAME" && node.getPluginData(resultKey)) found.set(node.id, node);
      else if (node.type === "TEXT") {
        const p = node.parent;
        if ((p == null ? void 0 : p.type) === "FRAME" && p.getPluginData(resultKey)) found.set(p.id, p);
        else found.set(node.id, node);
      } else if (node.type === "FRAME" || node.type === "GROUP" || node.type === "SECTION") node.children.forEach(visit);
    }
    selection.forEach(visit);
    return [...found.values()];
  }
  function piecesOf(line) {
    return line.children.filter((n) => n.type === "TEXT" && n.visible);
  }
  function lineText(line) {
    return line.type === "TEXT" ? line.characters : piecesOf(line).map((n) => n.characters).join("");
  }
  function patchText(node, value) {
    let at = 0;
    for (const change of diffChars(node.characters, value)) {
      if (change.removed) node.deleteCharacters(at, at + change.value.length);
      else {
        if (change.added) node.insertCharacters(at, change.value);
        at += change.value.length;
      }
    }
  }
  async function loadFonts(nodes) {
    const fonts = /* @__PURE__ */ new Map();
    for (const n of nodes) {
      if (n.hasMissingFont) throw Error("请先补齐文本使用的字体");
      const list = n.characters.length ? n.getRangeAllFontNames(0, n.characters.length) : n.fontName === figma.mixed ? [] : [n.fontName];
      for (const f of list) fonts.set(JSON.stringify(f), f);
    }
    await Promise.all([...fonts.values()].map((f) => figma.loadFontAsync(f)));
  }
  async function resolveBackup(frame) {
    const key2 = frame.getPluginData("visualParagraphSource") ? "visualParagraphSource" : resultKey;
    const original = await figma.getNodeByIdAsync(frame.getPluginData(key2));
    if ((original == null ? void 0 : original.type) !== "TEXT") throw Error("找不到原文备份");
    if (original.getPluginData("visualCenterResult") === frame.id) return original;
    const parent = frame.parent;
    if (!parent || !("insertChild" in parent)) throw Error("无法在当前位置创建副本备份");
    const backup = original.clone();
    try {
      parent.insertChild(parent.children.indexOf(frame), backup);
      backup.visible = false;
      backup.relativeTransform = frame.relativeTransform;
      backup.setPluginData("visualCenterResult", frame.id);
      frame.setPluginData(key2, backup.id);
      return backup;
    } catch (e) {
      backup.remove();
      throw e;
    }
  }
  async function editLine(id, previous, value) {
    var _a;
    const target = await figma.getNodeByIdAsync(id);
    if (!target || !(target.type === "TEXT" || target.type === "FRAME" && target.getPluginData(resultKey))) throw Error("所编辑的图层已不存在");
    const line = target;
    const writable = () => !line.removed && line.visible && !line.locked && lineText(line) === previous;
    if (!writable()) throw Error("文案或图层状态已改变，请重新读取");
    if (line.type === "TEXT") {
      await loadFonts([line]);
      if (!writable()) throw Error("选区或文案已改变");
      const width = line.width;
      const transform = line.relativeTransform;
      patchText(line, value);
      centerAfterTextChange(line, width, transform);
      return;
    }
    if (/[\r\n\u2028\u2029]/.test(value)) throw Error("视觉居中结果仅支持单行文案");
    const backup = await resolveBackup(line);
    const pieces = piecesOf(line);
    if (pieces.some((n) => n.locked)) throw Error("请先解锁文字片段");
    await loadFonts([backup, ...pieces]);
    if (!writable()) throw Error("选区或文案已改变");
    const fitCentered = captureLineCenter(line);
    const draft = backup.clone();
    const staged = [];
    const keep = /* @__PURE__ */ new Set();
    const output = [];
    try {
      let slice2 = function(node, from, to) {
        const copy = node.clone();
        staged.push(copy);
        lineAsFrame.insertChild(lineAsFrame.children.length, copy);
        if (to < node.characters.length) copy.deleteCharacters(to, node.characters.length);
        if (from) copy.deleteCharacters(0, from);
        copy.name = copy.characters;
        return copy;
      };
      var slice = slice2;
      patchText(draft, value);
      let pi = 0, local = 0, dest = 0;
      let x = ((_a = pieces[0]) == null ? void 0 : _a.x) || 0;
      let lastEnd = -1;
      const lineAsFrame = line;
      for (const change of diffChars(previous, value)) {
        if (change.added) {
          const copy = slice2(draft, dest, dest + change.value.length);
          copy.visible = true;
          copy.setPluginData("visualCenterResult", "");
          copy.textAutoResize = "WIDTH_AND_HEIGHT";
          copy.y = 0;
          copy.letterSpacing = { unit: "PIXELS", value: 0 };
          output.push({ node: copy, x });
          x += copy.width;
          dest += change.value.length;
          lastEnd = -1;
          continue;
        }
        let remaining = change.value.length;
        while (remaining) {
          const source = pieces[pi];
          const n = Math.min(remaining, source.characters.length - local);
          if (!change.removed && n) {
            if (lastEnd === pi - 1 && pi > 0 && !local) x += source.x - pieces[pi - 1].x - pieces[pi - 1].width;
            const whole = !local && n === source.characters.length;
            const node = whole ? source : slice2(source, local, local + n);
            if (whole) keep.add(node);
            if (!whole) {
              node.y = source.y;
              if (local + n < source.characters.length) node.setPluginData("kerningBoundaryPx", "");
            }
            output.push({ node, x });
            x += node.width;
            lastEnd = pi;
            dest += n;
          } else lastEnd = -1;
          local += n;
          remaining -= n;
          if (local === source.characters.length) {
            local = 0;
            pi++;
          }
        }
      }
      if (!output.length) {
        const empty = slice2(draft, 0, 0);
        empty.visible = true;
        empty.y = 0;
        empty.setPluginData("visualCenterResult", "");
        output.push({ node: empty, x: 0 });
      }
      patchText(backup, value);
      for (const entry of output) {
        line.appendChild(entry.node);
        entry.node.x = entry.x;
      }
      for (const piece of pieces) if (!keep.has(piece)) piece.remove();
      fitCentered();
    } catch (e) {
      for (const n of staged) if (!n.removed) n.remove();
      throw e;
    } finally {
      draft.remove();
    }
  }

  // src/features/font-mixer.ts
  function fontLabel(f) {
    return f ? `${f.family} ${f.style}` : "(空字体)";
  }
  function errText(e) {
    const m = e instanceof Error ? e.message : String(e);
    return String(m || "未知错误").slice(0, 90);
  }
  function isCJK(ch) {
    return /[\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uFF00-\uFFEF]/.test(ch);
  }
  function isSymbol(ch) {
    return /[\p{P}\p{S}]/u.test(ch);
  }
  function isRomanNumeral(ch) {
    return /[\u2160-\u216B\u2170-\u217B]/u.test(ch);
  }
  var ASCII_ROMAN_TOKEN = /^(?:M{0,4}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3}))$/;
  function romanValue(token) {
    const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1e3 };
    let total = 0;
    for (let i = 0; i < token.length; i++) {
      const value = values[token[i]] || 0;
      const next = values[token[i + 1]] || 0;
      total += value < next ? -value : value;
    }
    return total;
  }
  function isAsciiRomanNumeralAt(text, index) {
    if (!/[IVXLCDM]/.test(text[index] || "")) return false;
    let start = index;
    while (start > 0 && /[IVXLCDM]/.test(text[start - 1])) start--;
    let end = index + 1;
    while (end < text.length && /[IVXLCDM]/.test(text[end])) end++;
    const token = text.slice(start, end);
    if (!ASCII_ROMAN_TOKEN.test(token) || !/[IVX]/.test(token)) return false;
    if (romanValue(token) > 25) return false;
    const prev = start > 0 ? text[start - 1] : "";
    const next = end < text.length ? text[end] : "";
    if (/[A-Za-z0-9_-]/.test(prev) || /[A-Za-z0-9_-]/.test(next)) return false;
    if (token.length === 1 && !isCJK(prev) && !isCJK(next)) return false;
    return true;
  }
  function isChineseSide(ch, symbolFontSide) {
    if (isRomanNumeral(ch)) return true;
    if (symbolFontSide && isSymbol(ch)) return symbolFontSide === "cn";
    return isCJK(ch);
  }
  function isChineseSideAt(text, index, symbolFontSide) {
    const ch = String.fromCodePoint(text.codePointAt(index));
    if (isRomanNumeral(ch) || isAsciiRomanNumeralAt(text, index)) return true;
    return isChineseSide(ch, symbolFontSide);
  }
  function applyChinesePairSpacing(node, symbolFontSide, pairedOuterValue = -45) {
    const pairs = {
      "(": ")",
      "[": "]",
      "{": "}",
      "（": "）",
      "［": "］",
      "｛": "｝",
      "＜": "＞",
      "【": "】",
      "〔": "〕",
      "〖": "〗",
      "〘": "〙",
      "〚": "〛",
      "《": "》",
      "〈": "〉",
      "“": "”",
      "‘": "’",
      "「": "」",
      "『": "』",
      "﹁": "﹂",
      "﹃": "﹄",
      "﹙": "﹚",
      "﹛": "﹜",
      "﹝": "﹞"
    };
    const stack = [];
    const matched = [];
    const text = node.characters || "";
    for (let i = 0; i < text.length; i++) {
      if (pairs[text[i]]) stack.push({ ch: text[i], index: i });
      else if (stack.length && pairs[stack[stack.length - 1].ch] === text[i]) matched.push([stack.pop().index, i]);
    }
    for (const [open, close] of matched) {
      const value = isCJK(text[open]) && isCJK(text[close]) ? pairedOuterValue : 0;
      if (open > 0) node.setRangeLetterSpacing(open - 1, open, { unit: "PERCENT", value });
      if (close < text.length - 1) node.setRangeLetterSpacing(close, close + 1, { unit: "PERCENT", value });
    }
  }
  var FONT_LOAD_TIMEOUT_MS = 4e3;
  var fontLoads = /* @__PURE__ */ new WeakMap();
  function loadFontSafe(f) {
    const loader = figma.loadFontAsync;
    let cache = fontLoads.get(loader);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      fontLoads.set(loader, cache);
    }
    const key2 = JSON.stringify([f.family, f.style]);
    let pending2 = cache.get(key2);
    if (!pending2) {
      pending2 = Promise.resolve().then(() => figma.loadFontAsync(f)).then(
        () => "ok",
        () => {
          cache.delete(key2);
          return "missing";
        }
      );
      cache.set(key2, pending2);
    }
    return new Promise((resolve2) => {
      const timer = setTimeout(() => {
        resolve2("timeout");
      }, FONT_LOAD_TIMEOUT_MS);
      pending2.then((outcome) => {
        clearTimeout(timer);
        resolve2(outcome);
      });
    });
  }
  async function warmFontPresets(presets) {
    if (!Array.isArray(presets)) return;
    const fonts = /* @__PURE__ */ new Map();
    for (const preset of presets) {
      for (const f of [preset == null ? void 0 : preset.cnFont, preset == null ? void 0 : preset.enFont]) {
        if (f && typeof f.family === "string" && typeof f.style === "string") {
          fonts.set(JSON.stringify([f.family, f.style]), f);
        }
      }
    }
    await Promise.all(Array.from(fonts.values(), loadFontSafe));
  }
  async function applyFontMix(nodes, cfg) {
    const result = { ok: 0, failed: [], missingFonts: [], timedOut: false };
    if (nodes.length === 0) return result;
    const targets = [];
    if (cfg) {
      for (const f of [cfg.cnFont, cfg.enFont]) {
        if (!f || !f.family) continue;
        if (!targets.some((t) => t.family === f.family && t.style === f.style)) targets.push(f);
      }
    }
    const outcomes = await Promise.all(targets.map(loadFontSafe));
    outcomes.forEach((outcome, i) => {
      if (outcome === "missing") result.missingFonts.push(fontLabel(targets[i]));
      else if (outcome === "timeout") result.timedOut = true;
    });
    if (result.missingFonts.length) return result;
    if (result.timedOut) {
      result.failed = nodes.map((node) => ({ name: node.name, reason: "目标字体加载超时，尚未修改，请重试" }));
      return result;
    }
    for (const node of nodes) {
      try {
        const text = node.characters;
        if (!text) {
          result.ok++;
          continue;
        }
        node.fontName = cfg.cnFont;
        const rangeErrors = [];
        const applySafe = (start2, end, cjk) => {
          try {
            applyRange(node, start2, end, cjk, cfg);
          } catch (e) {
            rangeErrors.push(`${start2}-${end}: ${errText(e)}`);
          }
        };
        let start = 0;
        const first = String.fromCodePoint(text.codePointAt(0));
        let prev = isChineseSideAt(text, 0, cfg.symbolFontSide);
        for (let i = first.length; i < text.length; ) {
          const ch = String.fromCodePoint(text.codePointAt(i));
          const end = i + ch.length;
          const cur = isChineseSideAt(text, i, cfg.symbolFontSide);
          if (cur !== prev) {
            applySafe(start, i, prev);
            prev = cur;
            start = i;
          }
          i = end;
        }
        applySafe(start, text.length, prev);
        try {
          applyChinesePairSpacing(node, cfg.symbolFontSide, Number.isFinite(cfg.pairedOuterValue) ? cfg.pairedOuterValue : -45);
        } catch (e) {
          rangeErrors.push(`spacing: ${errText(e)}`);
        }
        if (rangeErrors.length) {
          result.failed.push({ name: node.name, reason: `部分区间应用失败（${rangeErrors.slice(0, 2).join("；")}${rangeErrors.length > 2 ? "…" : ""}）` });
        } else {
          result.ok++;
        }
      } catch (e) {
        result.failed.push({ name: node.name, reason: errText(e) });
      }
    }
    return result;
  }
  function applyRange(node, start, end, cjk, cfg) {
    const font = cjk ? cfg.cnFont : cfg.enFont;
    if (font && font.family) {
      node.setRangeFontName(start, end, font);
    }
    const size = cjk ? cfg.cnSize : cfg.enSize;
    if (size != null) node.setRangeFontSize(start, end, size);
    if (cfg.applyColors) {
      const color = cjk ? cfg.cnColor : cfg.enColor;
      if (color != null) node.setRangeFills(start, end, [{
        type: "SOLID",
        color: { r: color.r, g: color.g, b: color.b },
        opacity: color.a == null ? 1 : Math.max(0, Math.min(1, color.a)),
        blendMode: color.blendMode || "NORMAL"
      }]);
    }
  }
  function detectFontMix(input) {
    var _a;
    const out = {
      cnFont: null,
      enFont: null,
      cnSize: null,
      enSize: null,
      cnColor: null,
      enColor: null,
      cnSizeMixed: false,
      enSizeMixed: false
    };
    const nodes = Array.isArray(input) ? input : [input];
    const sizes = { cn: /* @__PURE__ */ new Set(), en: /* @__PURE__ */ new Set() };
    const seen = { cn: false, en: false };
    const unknown = { cn: false, en: false };
    for (const node of nodes) {
      const text = node.characters || "";
      for (let i = 0; i < text.length; ) {
        const ch = String.fromCodePoint(text.codePointAt(i));
        const end = i + ch.length;
        if (!/\s/.test(ch)) {
          const side = isChineseSideAt(text, i) ? "cn" : "en";
          if (!seen[side]) {
            try {
              const font = node.getRangeFontName(i, end);
              if (typeof font === "object" && font) out[`${side}Font`] = font;
            } catch {
            }
            try {
              const fills = node.getRangeFills(i, end);
              if (Array.isArray(fills)) {
                const solid = fills.find((p) => p.type === "SOLID");
                if (solid) out[`${side}Color`] = { ...solid.color, a: (_a = solid.opacity) != null ? _a : 1, blendMode: solid.blendMode || "NORMAL" };
              }
            } catch {
            }
          }
          seen[side] = true;
          try {
            const size = node.getRangeFontSize(i, end);
            if (typeof size === "number" && Number.isFinite(size)) sizes[side].add(size);
            else unknown[side] = true;
          } catch {
            unknown[side] = true;
          }
        }
        i = end;
      }
    }
    for (const side of ["cn", "en"]) {
      const source = seen[side] ? side : side === "cn" ? "en" : "cn";
      out[`${side}Size`] = !unknown[source] && sizes[source].size === 1 ? Array.from(sizes[source])[0] : null;
      out[`${side}SizeMixed`] = sizes[source].size > 1;
      if (!seen[side]) {
        out[`${side}Font`] = out[`${source}Font`];
        out[`${side}Color`] = out[`${source}Color`];
      }
    }
    return out;
  }
  function collapseFontFamilies(fonts) {
    const map = /* @__PURE__ */ new Map();
    for (const f of fonts || []) {
      const n = f && f.fontName;
      if (!n || !n.family) continue;
      const styles = map.get(n.family);
      if (styles) {
        if (!styles.includes(n.style)) styles.push(n.style);
      } else {
        map.set(n.family, [n.style]);
      }
    }
    const out = [];
    map.forEach((styles, family) => out.push({ family, styles }));
    out.sort((a, b) => a.family.localeCompare(b.family));
    return out;
  }

  // src/features/symbol-superscript.ts
  function superscriptMask(text) {
    const mask = new Array(text.length).fill(false);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const star = (ch === "*" || ch === "＊") && !/^[\uFE0E\uFE0F\u20E3]/.test(text.slice(i + 1));
      const roman = /[\u2160-\u2182\u2185-\u2188]/.test(ch);
      mask[i] = star || roman || isAsciiRomanNumeralAt(text, i);
    }
    return mask;
  }
  function tuckDistance(text, index, size, mask) {
    if (!index || /\s/.test(text[index - 1]) || mask[index - 1]) return 0;
    return Math.min(size * 0.1, 6);
  }
  function superscriptPieces(frame, pieces) {
    const text = pieces.map((piece) => piece.characters).join("");
    const mask = superscriptMask(text);
    if (!mask.includes(true)) throw Error("未找到罗马数字或星号");
    const fitCentered = captureLineCenter(frame);
    const created = [];
    const replaced = [];
    const moved = [];
    let shift = 0;
    let offset = 0;
    let count = 0;
    const tagged = [];
    try {
      for (const original of pieces) {
        const length = original.characters.length;
        const flags = mask.slice(offset, offset + length);
        const startOffset = offset;
        offset += length;
        if (!flags.includes(true) || original.getPluginData("symbolSuperscript")) {
          if (original.getPluginData("symbolSuperscript") && flags[0] && !original.getPluginData("superscriptTucked")) {
            const size = original.getRangeFontSize(0, 1);
            if (typeof size === "number") {
              shift -= tuckDistance(text, startOffset, size / 0.65, mask);
              tagged.push(original);
            }
          }
          if (shift) {
            moved.push({ piece: original, x: original.x });
            original.x += shift;
          }
          continue;
        }
        if (original.locked) throw Error("请先解锁符号片段");
        const layout = original.clone();
        created.push(layout);
        const ranges = [];
        for (let start = 0; start < length; ) {
          let end = start + 1;
          while (end < length && flags[end] === flags[start]) end++;
          let rise = 0;
          if (flags[start]) {
            const styles = layout.getStyledTextSegments(["fontSize"], start, end);
            rise = styles[0].fontSize * 0.12;
            for (const style of styles) layout.setRangeFontSize(style.start, style.end, Math.max(1, style.fontSize * 0.65));
            count += end - start;
          }
          ranges.push({ start, end, rise });
          start = end;
        }
        const fullWidth = layout.width;
        let consumed = 0;
        for (const { start, end, rise } of ranges) {
          if (start > consumed) layout.deleteCharacters(0, start - consumed);
          consumed = start;
          const part = layout.clone();
          created.push(part);
          frame.insertChild(frame.children.indexOf(original), part);
          if (end < length) part.deleteCharacters(end - start, length - start);
          part.name = part.characters;
          if (flags[start]) shift -= tuckDistance(text, startOffset + start, rise / 0.12, mask);
          part.x = original.x + shift + fullWidth - layout.width;
          part.y = original.y - rise;
          if (end < length) part.setPluginData("kerningBoundaryPx", "");
          if (flags[start]) {
            part.setPluginData("symbolSuperscript", "1");
            part.setPluginData("superscriptTucked", "1");
            part.setPluginData("visualCenterLatin", "");
          }
        }
        layout.remove();
        replaced.push(original);
        shift += fullWidth - original.width;
      }
    } catch (error) {
      for (const part of created) if (!part.removed) part.remove();
      for (const move of moved) move.piece.x = move.x;
      throw error;
    }
    for (const original of replaced) original.remove();
    fitCentered();
    for (const piece of tagged) piece.setPluginData("superscriptTucked", "1");
    if (!count && tagged.length) return "已收紧上标间距";
    return count ? "已将 " + count + " 个符号设为上标" : "符号已是上标";
  }

  // src/features/visual-center.ts
  function metricCenter(piece, frame, sample, index = 0) {
    if (piece.fontName === figma.mixed || piece.fontSize === figma.mixed || piece.lineHeight === figma.mixed) return null;
    const copy = piece.clone();
    let outline;
    try {
      copy.insertCharacters(index, sample, "AFTER");
      if (copy.characters.length > index + 1) copy.deleteCharacters(index + 1, copy.characters.length);
      if (index) copy.deleteCharacters(0, index);
      outline = figma.flatten([copy], frame);
      return outline.y + outline.height / 2;
    } finally {
      if (outline && !outline.removed) outline.remove();
      if (!copy.removed) copy.remove();
    }
  }
  function visualRuns(text, tokens) {
    const mask = superscriptMask(text);
    const hasRoman = mask.some((marked, i) => marked && !/[*＊]/.test(text[i]));
    const runs = [];
    let offset = 0;
    for (const token of tokens) {
      const roman = mask[offset] && /^([IVXLCDM]+|[\u2160-\u2182\u2185-\u2188])/.test(token);
      const fixed = !/^[A-Za-z0-9]/.test(token) || roman;
      const last = runs[runs.length - 1];
      if (hasRoman && fixed && (last == null ? void 0 : last.fixed)) last.text += token;
      else runs.push({ text: token, fixed });
      offset += token.length;
    }
    return runs;
  }
  async function centerParagraph(source, current, superscript) {
    const parent = source.parent;
    if (!parent || !("insertChild" in parent)) throw Error("无法放置多行结果");
    const text = source.characters;
    const rows = await readRenderedRows(source);
    const frame = figma.createFrame();
    try {
      parent.insertChild(parent.children.indexOf(source), frame);
      frame.fills = [];
      frame.clipsContent = false;
      frame.resizeWithoutConstraints(source.width, source.height);
      frame.x = source.x;
      frame.y = source.y;
      frame.name = source.name + " · 逐行排版";
      let changed = 0;
      for (const row of rows) {
        const piece = source.clone();
        frame.appendChild(piece);
        if (row.end < text.length) piece.deleteCharacters(row.end, text.length);
        if (row.start) piece.deleteCharacters(0, row.start);
        piece.textAutoResize = "WIDTH_AND_HEIGHT";
        piece.textAlignHorizontal = "LEFT";
        piece.textAlignVertical = "TOP";
        piece.paragraphIndent = 0;
        const [local] = await readRenderedRows(piece);
        piece.x = row.x - local.x;
        piece.y = row.baseline - local.baseline;
        const kinds = [/[A-Za-z]/, /[0-9]/, /[\u3400-\u9fff]/].filter((pattern) => pattern.test(piece.characters));
        if (superscript ? superscriptMask(piece.characters).includes(true) : kinds.length >= 2) {
          const result = await centerText(piece, current, superscript);
          if (result.frame) changed++;
        }
      }
      if (!current() || source.removed || source.characters !== text) throw Error("选区或文案已改变，请重新点击");
      if (!changed) {
        frame.remove();
        return { frame: null, message: superscript ? "本段没有需要上标的符号" : alignedMessage };
      }
      frame.setPluginData("visualParagraphSource", source.id);
      source.setPluginData("visualCenterResult", frame.id);
      source.visible = false;
      return { frame, message: "已逐行处理，共 " + rows.length + " 行，调整 " + changed + " 行" };
    } catch (error) {
      frame.remove();
      throw error;
    }
  }
  async function centerText(source, current, superscript) {
    const parent = source.parent;
    if (!parent || !(parent.type === "PAGE" || parent.type === "GROUP" || parent.type === "FRAME" && parent.layoutMode === "NONE")) throw Error("请在画布或普通画框中选择文本");
    if (source.rotation) throw Error("请选择未旋转的文本");
    if (source.locked || !source.visible || source.hasMissingFont) throw Error("请确认文本可见、已解锁且字体可用");
    if (source.textAutoResize !== "WIDTH_AND_HEIGHT" || /[\r\n\u2028\u2029]/.test(source.characters)) {
      return centerParagraph(source, current, superscript);
    }
    const text = source.characters;
    if (superscript && source.getPluginData("symbolSuperscript")) return { frame: null, message: "符号已是上标" };
    if (superscript && !superscriptMask(text).includes(true)) throw Error("未找到罗马数字或星号");
    const tokens = text.match(/[A-Za-z]+|[0-9]+(?:[.,][0-9]+)*(?:[%％‰℃℉°])?|[\u3400-\u9fff]+|[^A-Za-z0-9\u3400-\u9fff]+/g) || [];
    const runs = visualRuns(text, tokens);
    if (!superscript && runs.length === 1 && runs[0].fixed && superscriptMask(text).some((v, i) => v && !/[*＊]/.test(text[i]))) {
      return { frame: null, message: "罗马数字已保留原字距，无需移动" };
    }
    const hasChinese = tokens.some((t) => /[\u3400-\u9fff]/.test(t));
    const hasLetters = tokens.some((t) => /^[A-Za-z]+$/.test(t));
    const hasDigits = tokens.some((t) => /^[0-9]/.test(t));
    if (!superscript && Number(hasChinese) + Number(hasLetters) + Number(hasDigits) < 2) {
      throw Error("所选文本需包含中文、英文、数字中的至少两类");
    }
    const reference = hasChinese ? /[\u3400-\u9fff]/ : /^[A-Za-z]+$/;
    const movable = hasChinese ? /^[A-Za-z0-9]/ : /^[0-9]/;
    if (source.removed || source.characters !== text || !current()) throw Error("选区或文字已改变，请重新点击");
    const frame = figma.createFrame();
    try {
      parent.insertChild(parent.children.indexOf(source), frame);
      frame.name = source.name + (superscript ? " · 符号上标" : " · 视觉居中");
      frame.fills = [];
      frame.clipsContent = false;
      frame.layoutMode = "HORIZONTAL";
      frame.counterAxisAlignItems = "BASELINE";
      frame.primaryAxisSizingMode = frame.counterAxisSizingMode = "AUTO";
      frame.itemSpacing = 0;
      frame.x = source.x;
      frame.y = source.y;
      const pieces = [];
      let start = 0;
      for (const run of runs) {
        const token = run.text;
        const piece = source.clone();
        frame.appendChild(piece);
        const end = start + token.length;
        if (end < text.length) piece.deleteCharacters(end, text.length);
        if (start) piece.deleteCharacters(0, start);
        if (run.fixed) piece.setPluginData("visualCenterFixed", "1");
        piece.name = token.trim() || "空格";
        pieces.push(piece);
        start = end;
      }
      const positions = pieces.map((piece) => ({ x: piece.x, y: piece.y }));
      frame.layoutMode = "NONE";
      pieces.forEach((piece, i) => {
        piece.x = positions[i].x;
        piece.y = positions[i].y;
      });
      const message = superscript ? superscriptPieces(frame, pieces) : alignPieces(frame, pieces, reference, movable);
      if (!superscript && message === alignedMessage) {
        frame.remove();
        return { frame: null, message };
      }
      frame.x = source.x + (source.width - frame.width) / 2;
      frame.setPluginData("visualCenterSource", source.id);
      source.setPluginData("visualCenterResult", frame.id);
      source.visible = false;
      return { frame, message };
    } catch (e) {
      source.visible = true;
      source.setPluginData("visualCenterResult", "");
      frame.remove();
      throw e;
    }
  }
  var alignedMessage = "字体已协调，保留原排版";
  function alignPieces(frame, pieces, reference, movable) {
    const centers = [];
    for (const piece of pieces.filter((p) => reference.test(p.characters))) {
      const index = piece.characters.search(reference);
      const sample = /[\u3400-\u9fff]/.test(piece.characters[index]) ? "中" : "H";
      const center = metricCenter(piece, frame, sample, index);
      if (center !== null) centers.push(center);
    }
    const offsets = [];
    const targets = pieces.filter((p) => !p.getPluginData("visualCenterFixed") && movable.test(p.characters));
    if (!centers.length || !targets.length) return alignedMessage;
    centers.sort((a, b) => a - b);
    const target = (centers[Math.floor((centers.length - 1) / 2)] + centers[Math.floor(centers.length / 2)]) / 2;
    const moves = [];
    for (const piece of targets) {
      const center = metricCenter(piece, frame, /^[0-9]/.test(piece.characters) ? "0" : "H");
      const delta = center === null ? 0 : target - center;
      const tolerance = Math.max(1, typeof piece.fontSize === "number" ? piece.fontSize * 0.06 : 1);
      moves.push(Math.abs(delta) > tolerance ? Math.round(delta * 100) / 100 : 0);
    }
    if (moves.every((move) => move === 0)) return alignedMessage;
    for (const [index, piece] of targets.entries()) {
      const delta = moves[index];
      piece.y += delta;
      piece.setPluginData("visualCenterLatin", "1");
      offsets.push(delta);
    }
    if (targets.length === 1) {
      const label = /^[0-9]/.test(targets[0].characters) ? "数字" : "英文";
      return label + (offsets[0] === 0 ? "已居中" : (offsets[0] > 0 ? "下移 " : "上移 ") + Math.abs(offsets[0]) + " px");
    }
    const digits = targets.filter((piece) => /^[0-9]/.test(piece.characters)).length;
    return "已对齐" + [digits && digits + " 段数字", targets.length > digits && targets.length - digits + " 段英文"].filter(Boolean).join("、");
  }
  async function visualCenter(selection, superscript = false) {
    const targets = [];
    const seen = /* @__PURE__ */ new Set();
    function visit(node) {
      if (seen.has(node.id) || !node.visible || node.locked) return;
      seen.add(node.id);
      if (node.type === "FRAME" && node.getPluginData("visualCenterSource")) targets.push(node);
      else if (node.type === "TEXT") targets.push(node);
      else if (node.type === "GROUP" || node.type === "FRAME" || node.type === "SECTION") node.children.forEach(visit);
    }
    selection.forEach(visit);
    if (!targets.length) throw Error("请选择含可编辑混排文本的图层组、画框或文本");
    const page = figma.currentPage;
    const current = () => figma.currentPage.id === page.id;
    let completed = 0;
    let skipped = 0;
    let reason = "";
    let message = "";
    const replacements = /* @__PURE__ */ new Map();
    const failedFonts = /* @__PURE__ */ new Map();
    {
      const loads = /* @__PURE__ */ new Map();
      await Promise.all(targets.map(async (node) => {
        try {
          const texts = node.type === "TEXT" ? [node] : node.children.filter((p) => p.type === "TEXT" && p.visible);
          const fonts = texts.flatMap((p) => p.getRangeAllFontNames(0, p.characters.length));
          await Promise.all(fonts.map((font) => {
            const key2 = JSON.stringify(font);
            let load = loads.get(key2);
            if (!load) {
              load = figma.loadFontAsync(font);
              loads.set(key2, load);
            }
            return load;
          }));
        } catch (error) {
          failedFonts.set(node.id, error instanceof Error ? error.message : String(error));
        }
      }));
    }
    async function processTarget(node) {
      if (!current()) return;
      try {
        if (failedFonts.has(node.id)) throw Error(failedFonts.get(node.id));
        if (node.type === "TEXT") {
          const result = await centerText(node, current, superscript);
          message = result.message;
          if (result.frame) replacements.set(node.id, result.frame);
        } else {
          const pieces = node.children.filter((p) => p.type === "TEXT" && p.visible);
          const chinese = pieces.some((p) => /[\u3400-\u9fff]/.test(p.characters));
          message = superscript ? superscriptPieces(node, pieces) : alignPieces(node, pieces.filter((p) => !p.getPluginData("symbolSuperscript")), chinese ? /[\u3400-\u9fff]/ : /^[A-Za-z]+$/, chinese ? /^[A-Za-z0-9]/ : /^[0-9]/);
        }
        completed++;
      } catch (e) {
        skipped++;
        if (!reason) reason = e instanceof Error ? e.message : String(e);
      }
    }
    await Promise.all(targets.map(processTarget));
    if (!current()) return "选区已改变，已完成 " + completed + " 个文本";
    if (!completed) throw Error(targets.length === 1 ? reason : "已跳过 " + skipped + " 个文本。" + reason);
    const live = page.selection;
    const liveIds = new Set(live.map((n) => n.id));
    const expected = new Set(selection.map((n) => n.id));
    const stillProcessingSelection = live.every((n) => expected.has(n.id)) && selection.every((n) => liveIds.has(n.id) || replacements.has(n.id));
    if (stillProcessingSelection && selection.some((n) => replacements.has(n.id))) {
      page.selection = selection.map((n) => replacements.get(n.id) || n).filter((n) => !n.removed);
    }
    if (targets.length === 1) return message;
    return (superscript ? "已处理符号上标 " : "已视觉居中 ") + completed + " 个文本" + (skipped ? "，跳过 " + skipped + " 个。" + reason : "");
  }
  async function adjustVisualCenter(frame, action) {
    if (!frame) throw Error("请先选中视觉居中的结果");
    if (action === "restore") {
      const original = await resolveBackup(frame);
      const parent = frame.parent;
      if (!parent || !("insertChild" in parent)) throw Error("无法在当前画框位置还原原文");
      const transform = frame.relativeTransform;
      parent.insertChild(parent.children.indexOf(frame), original);
      if ("layoutMode" in parent && parent.layoutMode !== "NONE") original.layoutPositioning = frame.layoutPositioning;
      original.relativeTransform = transform;
      centerAfterTextChange(original, frame.width, transform);
      original.visible = true;
      original.setPluginData("visualCenterResult", "");
      figma.currentPage.selection = [original];
      frame.remove();
      return "已还原原文";
    }
    const dy = action === "up" ? -1 : 1;
    if (frame.getPluginData("visualParagraphSource")) {
      for (const row of frame.children) if (row.type === "FRAME" && row.getPluginData("visualCenterSource")) await adjustVisualCenter(row, action);
      return dy < 0 ? "各行目标片段上移 1 px" : "各行目标片段下移 1 px";
    }
    for (const piece of frame.children) if (piece.getPluginData("visualCenterLatin")) piece.y += dy;
    return dy < 0 ? "目标片段上移 1 px" : "目标片段下移 1 px";
  }

  // src/features/reflect.ts
  var key = "reflection-v1";
  function resolve(node) {
    var _a, _b;
    const raw = node.getPluginData(key);
    if (!raw) return { source: node, old: null, options: null };
    const { id, options } = JSON.parse(raw);
    if (options.angle == null) {
      const legacy = { right: 0, bottom: 90, left: 180, top: 270 };
      options.angle = (_a = legacy[options.direction]) != null ? _a : 90;
      delete options.direction;
    }
    const source = (_b = node.parent) == null ? void 0 : _b.children.find((child) => child.id === id);
    if (!source) throw Error("找不到同级原图层，请重新选择原图生成");
    return { source, old: node, options };
  }
  function geometry(w, h, o) {
    const rad = o.angle * Math.PI / 180;
    const clean = (v) => Math.abs(v) < 1e-12 ? 0 : v;
    const x = clean(Math.cos(rad)), y = clean(Math.sin(rad));
    const span = Math.abs(x) * w + Math.abs(y) * h;
    const cross = Math.abs(y) * w + Math.abs(x) * h;
    const a = clean(1 - 2 * x * x), b = clean(-2 * x * y);
    const flip = [[a, b, ((1 - a) * w - b * h) / 2], [b, -a, ((1 + a) * h - b * w) / 2]];
    const maskTransform = [
      [x, -y, (w - x * span + y * cross) / 2],
      [y, x, (h - y * span - x * cross) / 2]
    ];
    const stop = (position, alpha) => ({ position, color: { r: 1, g: 1, b: 1, a: alpha } });
    const stops = [stop(0, 1)];
    if (o.fade < 100) stops.push(stop(o.length * (100 - o.fade) / 1e4, 1));
    stops.push(stop(o.length / 100, 0));
    return { flip, maskTransform, span, cross, stops, dx: x * (span + o.gap), dy: y * (span + o.gap) };
  }
  function create(node, o) {
    const { source, old } = resolve(node);
    const parent = source.parent;
    if (!parent || !["PAGE", "FRAME", "GROUP", "COMPONENT", "SECTION"].includes(parent.type) || !["RECTANGLE", "ELLIPSE", "POLYGON", "STAR", "VECTOR", "BOOLEAN_OPERATION", "TEXT", "FRAME", "GROUP", "INSTANCE"].includes(source.type) || source.locked || node.locked || "isMask" in source && source.isMask || !source.width || !source.height)
      throw Error("请选择未锁定的普通图层、画框或实例");
    for (let p = parent; p; p = p.parent)
      if (p.type === "INSTANCE") throw Error("请选择整个实例");
    const w = source.width, h = source.height;
    const { flip, maskTransform, span, cross, stops, dx, dy } = geometry(w, h, o);
    const frame = figma.createFrame();
    let copy;
    let mask;
    try {
      frame.name = source.name + " · 倒影";
      frame.fills = [];
      frame.clipsContent = false;
      frame.resize(w, h);
      frame.opacity = o.opacity / 100;
      frame.setPluginData(key, JSON.stringify({ id: source.id, options: o }));
      mask = figma.createRectangle();
      frame.appendChild(mask);
      mask.resize(span, cross);
      mask.relativeTransform = maskTransform;
      mask.name = "渐隐蒙版";
      mask.fills = [{ type: "GRADIENT_LINEAR", gradientTransform: [[1, 0, 0], [0, 1, 0]], gradientStops: stops }];
      mask.isMask = true;
      mask.maskType = "ALPHA";
      copy = source.clone();
      frame.appendChild(copy);
      copy.relativeTransform = flip;
      if (o.blur) frame.effects = [{ type: "LAYER_BLUR", blurType: "NORMAL", radius: o.blur, visible: true }];
      parent.insertChild(parent.children.indexOf(old || source), frame);
      if ("layoutMode" in parent && parent.layoutMode !== "NONE") frame.layoutPositioning = "ABSOLUTE";
      const [[a, b, x], [c, d, y]] = source.relativeTransform;
      frame.relativeTransform = [[a, b, x + a * dx + b * dy], [c, d, y + c * dx + d * dy]];
      old == null ? void 0 : old.remove();
      return frame;
    } catch (error) {
      copy == null ? void 0 : copy.remove();
      mask == null ? void 0 : mask.remove();
      frame.remove();
      throw error;
    }
  }
  async function reflect(o, token) {
    const selection = figma.currentPage.selection.slice();
    if (!o) {
      const reply = (data) => figma.ui.postMessage({ type: "reflect-info", token, ...data });
      if (!selection.length) return reply({ count: 0 });
      try {
        const { source, options } = resolve(selection[0]);
        const info = { count: selection.length, options, w: source.width, h: source.height };
        reply(info);
        const bytes = await source.exportAsync({
          format: "PNG",
          useAbsoluteBounds: true,
          constraint: { type: source.width >= source.height ? "WIDTH" : "HEIGHT", value: 360 }
        });
        reply({ ...info, png: figma.base64Encode(bytes) });
      } catch {
        reply({ count: selection.length, error: true });
      }
      return;
    }
    const results = [];
    let reason = "";
    for (const node of selection) {
      try {
        results.push(create(node, o));
      } catch (e) {
        reason = e instanceof Error ? e.message : String(e);
      }
    }
    if (results.length) {
      figma.currentPage.selection = results;
      figma.commitUndo();
    }
    figma.notify(!selection.length ? "请先选择图层" : "已生成 " + results.length + " 个倒影" + (reason ? "，跳过 " + (selection.length - results.length) + " 个：" + reason : ""));
  }

  // src/features/bulk-styles.ts
  function removeStyles(nodes, styles) {
    const effectTypes = {
      shadow: "DROP_SHADOW",
      innerShadow: "INNER_SHADOW",
      layerBlur: "LAYER_BLUR",
      backgroundBlur: "BACKGROUND_BLUR"
    };
    const types = new Set(styles.map((style) => effectTypes[style]).filter(Boolean));
    for (const node of nodes) {
      if (styles.includes("fill") && "fills" in node) node.fills = [];
      if (styles.includes("stroke") && "strokes" in node) node.strokes = [];
      if (styles.includes("cornerRadius") && "cornerRadius" in node) node.cornerRadius = 0;
      if (types.size && "effects" in node) node.effects = node.effects.filter((effect) => !types.has(effect.type));
    }
  }
  function clamp01(n) {
    if (!isFinite(n)) return 0;
    return n < 0 ? 0 : n > 1 ? 1 : n;
  }
  function gradientTransform(angleDeg) {
    const deg = Number(angleDeg) || 0;
    const rad = deg * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return [
      [cos, -sin, 0.5 - 0.5 * cos + 0.5 * sin],
      [sin, cos, 0.5 - 0.5 * sin - 0.5 * cos]
    ];
  }
  function angleFromTransform(t) {
    const deg = Math.atan2(t[1][0], t[0][0]) * 180 / Math.PI;
    return Math.round((deg % 360 + 360) % 360);
  }
  function normalizeStops(stops) {
    const list = (stops || []).filter((s) => s && s.color).map((s) => ({
      position: clamp01(Number(s.position) || 0),
      color: {
        r: clamp01(s.color.r),
        g: clamp01(s.color.g),
        b: clamp01(s.color.b),
        a: s.color.a == null ? 1 : clamp01(s.color.a)
      }
    })).sort((a, b) => a.position - b.position);
    if (!list.length) {
      return [
        { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
        { position: 1, color: { r: 1, g: 1, b: 1, a: 1 } }
      ];
    }
    if (list.length === 1) {
      const only = list[0];
      return [
        { position: 0, color: { ...only.color } },
        { position: 1, color: { ...only.color } }
      ];
    }
    return list;
  }
  function buildGradientPaint(g) {
    return {
      type: g.gradientType,
      gradientTransform: gradientTransform(g.angle),
      gradientStops: normalizeStops(g.stops)
    };
  }
  function paintFromConfig(cfg) {
    const properties = { opacity: cfg.opacity == null ? 1 : clamp01(cfg.opacity), blendMode: cfg.blendMode || "NORMAL" };
    if (cfg.kind === "gradient") return { ...buildGradientPaint(cfg.gradient), ...properties };
    return { type: "SOLID", color: cfg.color, ...properties };
  }
  function readPaintConfig(p) {
    if (!p) return null;
    const properties = { opacity: p.opacity == null ? 1 : p.opacity, blendMode: p.blendMode || "NORMAL" };
    if (p.type === "SOLID") return { kind: "solid", color: { ...p.color }, ...properties };
    if (p.type === "GRADIENT_LINEAR" || p.type === "GRADIENT_RADIAL" || p.type === "GRADIENT_ANGULAR" || p.type === "GRADIENT_DIAMOND") {
      return {
        kind: "gradient",
        ...properties,
        gradient: {
          gradientType: p.type,
          angle: angleFromTransform(p.gradientTransform),
          stops: p.gradientStops.map((s) => ({
            color: { ...s.color },
            position: s.position
          }))
        }
      };
    }
    return null;
  }
  function applyStyles(nodes, cfg) {
    var _a;
    if ((_a = cfg.remove) == null ? void 0 : _a.length) removeStyles(nodes, cfg.remove);
    for (const node of nodes) {
      if (cfg.fill && "fills" in node) {
        node.fills = [paintFromConfig(cfg.fill)];
      }
      if (cfg.cornerRadius != null && "cornerRadius" in node) {
        node.cornerRadius = cfg.cornerRadius;
      }
      if (cfg.stroke && cfg.strokeWeight != null && "strokes" in node) {
        node.strokes = [paintFromConfig(cfg.stroke)];
        node.strokeWeight = cfg.strokeWeight;
        if (cfg.strokeAlign && "strokeAlign" in node) {
          node.strokeAlign = cfg.strokeAlign;
        }
      }
      if ("effects" in node) {
        const replacements = [];
        for (const [type, shadow] of [["DROP_SHADOW", cfg.shadow], ["INNER_SHADOW", cfg.innerShadow]]) {
          if (shadow) replacements.push({
            type,
            color: { r: shadow.color.r, g: shadow.color.g, b: shadow.color.b, a: clamp01(shadow.color.a) },
            offset: { x: shadow.offsetX, y: shadow.offsetY },
            radius: Math.max(0, shadow.blur),
            spread: shadow.spread,
            visible: true,
            blendMode: shadow.blendMode || "NORMAL"
          });
        }
        for (const [type, blur] of [["LAYER_BLUR", cfg.layerBlur], ["BACKGROUND_BLUR", cfg.backgroundBlur]]) {
          if (blur) replacements.push({ type, radius: Math.max(0, blur.radius), visible: true, blurType: "NORMAL" });
        }
        if (replacements.length) {
          const types = new Set(replacements.map((effect) => effect.type));
          node.effects = [...node.effects.filter((effect) => !types.has(effect.type)), ...replacements];
        }
      }
    }
  }

  // node_modules/pako/dist/pako.esm.mjs
  var Z_FIXED$1 = 4;
  var Z_BINARY = 0;
  var Z_TEXT = 1;
  var Z_UNKNOWN$1 = 2;
  function zero$1(buf) {
    let len = buf.length;
    while (--len >= 0) {
      buf[len] = 0;
    }
  }
  var STORED_BLOCK = 0;
  var STATIC_TREES = 1;
  var DYN_TREES = 2;
  var MIN_MATCH$1 = 3;
  var MAX_MATCH$1 = 258;
  var LENGTH_CODES$1 = 29;
  var LITERALS$1 = 256;
  var L_CODES$1 = LITERALS$1 + 1 + LENGTH_CODES$1;
  var D_CODES$1 = 30;
  var BL_CODES$1 = 19;
  var HEAP_SIZE$1 = 2 * L_CODES$1 + 1;
  var MAX_BITS$1 = 15;
  var Buf_size = 16;
  var MAX_BL_BITS = 7;
  var END_BLOCK = 256;
  var REP_3_6 = 16;
  var REPZ_3_10 = 17;
  var REPZ_11_138 = 18;
  var extra_lbits = (
    /* extra bits for each length code */
    new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0])
  );
  var extra_dbits = (
    /* extra bits for each distance code */
    new Uint8Array([0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13])
  );
  var extra_blbits = (
    /* extra bits for each bit length code */
    new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 7])
  );
  var bl_order = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
  var DIST_CODE_LEN = 512;
  var static_ltree = new Array((L_CODES$1 + 2) * 2);
  zero$1(static_ltree);
  var static_dtree = new Array(D_CODES$1 * 2);
  zero$1(static_dtree);
  var _dist_code = new Array(DIST_CODE_LEN);
  zero$1(_dist_code);
  var _length_code = new Array(MAX_MATCH$1 - MIN_MATCH$1 + 1);
  zero$1(_length_code);
  var base_length = new Array(LENGTH_CODES$1);
  zero$1(base_length);
  var base_dist = new Array(D_CODES$1);
  zero$1(base_dist);
  function StaticTreeDesc(static_tree, extra_bits, extra_base, elems, max_length) {
    this.static_tree = static_tree;
    this.extra_bits = extra_bits;
    this.extra_base = extra_base;
    this.elems = elems;
    this.max_length = max_length;
    this.has_stree = static_tree && static_tree.length;
  }
  var static_l_desc;
  var static_d_desc;
  var static_bl_desc;
  function TreeDesc(dyn_tree, stat_desc) {
    this.dyn_tree = dyn_tree;
    this.max_code = 0;
    this.stat_desc = stat_desc;
  }
  var d_code = (dist) => {
    return dist < 256 ? _dist_code[dist] : _dist_code[256 + (dist >>> 7)];
  };
  var put_short = (s, w) => {
    s.pending_buf[s.pending++] = w & 255;
    s.pending_buf[s.pending++] = w >>> 8 & 255;
  };
  var send_bits = (s, value, length) => {
    if (s.bi_valid > Buf_size - length) {
      s.bi_buf |= value << s.bi_valid & 65535;
      put_short(s, s.bi_buf);
      s.bi_buf = value >> Buf_size - s.bi_valid;
      s.bi_valid += length - Buf_size;
    } else {
      s.bi_buf |= value << s.bi_valid & 65535;
      s.bi_valid += length;
    }
  };
  var send_code = (s, c, tree) => {
    send_bits(
      s,
      tree[c * 2],
      tree[c * 2 + 1]
      /*.Len*/
    );
  };
  var bi_reverse = (code, len) => {
    let res = 0;
    do {
      res |= code & 1;
      code >>>= 1;
      res <<= 1;
    } while (--len > 0);
    return res >>> 1;
  };
  var bi_flush = (s) => {
    if (s.bi_valid === 16) {
      put_short(s, s.bi_buf);
      s.bi_buf = 0;
      s.bi_valid = 0;
    } else if (s.bi_valid >= 8) {
      s.pending_buf[s.pending++] = s.bi_buf & 255;
      s.bi_buf >>= 8;
      s.bi_valid -= 8;
    }
  };
  var gen_bitlen = (s, desc) => {
    const tree = desc.dyn_tree;
    const max_code = desc.max_code;
    const stree = desc.stat_desc.static_tree;
    const has_stree = desc.stat_desc.has_stree;
    const extra = desc.stat_desc.extra_bits;
    const base = desc.stat_desc.extra_base;
    const max_length = desc.stat_desc.max_length;
    let h;
    let n, m;
    let bits;
    let xbits;
    let f;
    let overflow = 0;
    for (bits = 0; bits <= MAX_BITS$1; bits++) {
      s.bl_count[bits] = 0;
    }
    tree[s.heap[s.heap_max] * 2 + 1] = 0;
    for (h = s.heap_max + 1; h < HEAP_SIZE$1; h++) {
      n = s.heap[h];
      bits = tree[tree[n * 2 + 1] * 2 + 1] + 1;
      if (bits > max_length) {
        bits = max_length;
        overflow++;
      }
      tree[n * 2 + 1] = bits;
      if (n > max_code) {
        continue;
      }
      s.bl_count[bits]++;
      xbits = 0;
      if (n >= base) {
        xbits = extra[n - base];
      }
      f = tree[n * 2];
      s.opt_len += f * (bits + xbits);
      if (has_stree) {
        s.static_len += f * (stree[n * 2 + 1] + xbits);
      }
    }
    if (overflow === 0) {
      return;
    }
    do {
      bits = max_length - 1;
      while (s.bl_count[bits] === 0) {
        bits--;
      }
      s.bl_count[bits]--;
      s.bl_count[bits + 1] += 2;
      s.bl_count[max_length]--;
      overflow -= 2;
    } while (overflow > 0);
    for (bits = max_length; bits !== 0; bits--) {
      n = s.bl_count[bits];
      while (n !== 0) {
        m = s.heap[--h];
        if (m > max_code) {
          continue;
        }
        if (tree[m * 2 + 1] !== bits) {
          s.opt_len += (bits - tree[m * 2 + 1]) * tree[m * 2];
          tree[m * 2 + 1] = bits;
        }
        n--;
      }
    }
  };
  var gen_codes = (tree, max_code, bl_count) => {
    const next_code = new Array(MAX_BITS$1 + 1);
    let code = 0;
    let bits;
    let n;
    for (bits = 1; bits <= MAX_BITS$1; bits++) {
      code = code + bl_count[bits - 1] << 1;
      next_code[bits] = code;
    }
    for (n = 0; n <= max_code; n++) {
      let len = tree[n * 2 + 1];
      if (len === 0) {
        continue;
      }
      tree[n * 2] = bi_reverse(next_code[len]++, len);
    }
  };
  var tr_static_init = () => {
    let n;
    let bits;
    let length;
    let code;
    let dist;
    const bl_count = new Array(MAX_BITS$1 + 1);
    length = 0;
    for (code = 0; code < LENGTH_CODES$1 - 1; code++) {
      base_length[code] = length;
      for (n = 0; n < 1 << extra_lbits[code]; n++) {
        _length_code[length++] = code;
      }
    }
    _length_code[length - 1] = code;
    dist = 0;
    for (code = 0; code < 16; code++) {
      base_dist[code] = dist;
      for (n = 0; n < 1 << extra_dbits[code]; n++) {
        _dist_code[dist++] = code;
      }
    }
    dist >>= 7;
    for (; code < D_CODES$1; code++) {
      base_dist[code] = dist << 7;
      for (n = 0; n < 1 << extra_dbits[code] - 7; n++) {
        _dist_code[256 + dist++] = code;
      }
    }
    for (bits = 0; bits <= MAX_BITS$1; bits++) {
      bl_count[bits] = 0;
    }
    n = 0;
    while (n <= 143) {
      static_ltree[n * 2 + 1] = 8;
      n++;
      bl_count[8]++;
    }
    while (n <= 255) {
      static_ltree[n * 2 + 1] = 9;
      n++;
      bl_count[9]++;
    }
    while (n <= 279) {
      static_ltree[n * 2 + 1] = 7;
      n++;
      bl_count[7]++;
    }
    while (n <= 287) {
      static_ltree[n * 2 + 1] = 8;
      n++;
      bl_count[8]++;
    }
    gen_codes(static_ltree, L_CODES$1 + 1, bl_count);
    for (n = 0; n < D_CODES$1; n++) {
      static_dtree[n * 2 + 1] = 5;
      static_dtree[n * 2] = bi_reverse(n, 5);
    }
    static_l_desc = new StaticTreeDesc(static_ltree, extra_lbits, LITERALS$1 + 1, L_CODES$1, MAX_BITS$1);
    static_d_desc = new StaticTreeDesc(static_dtree, extra_dbits, 0, D_CODES$1, MAX_BITS$1);
    static_bl_desc = new StaticTreeDesc(new Array(0), extra_blbits, 0, BL_CODES$1, MAX_BL_BITS);
  };
  var init_block = (s) => {
    let n;
    for (n = 0; n < L_CODES$1; n++) {
      s.dyn_ltree[n * 2] = 0;
    }
    for (n = 0; n < D_CODES$1; n++) {
      s.dyn_dtree[n * 2] = 0;
    }
    for (n = 0; n < BL_CODES$1; n++) {
      s.bl_tree[n * 2] = 0;
    }
    s.dyn_ltree[END_BLOCK * 2] = 1;
    s.opt_len = s.static_len = 0;
    s.sym_next = s.matches = 0;
  };
  var bi_windup = (s) => {
    if (s.bi_valid > 8) {
      put_short(s, s.bi_buf);
    } else if (s.bi_valid > 0) {
      s.pending_buf[s.pending++] = s.bi_buf;
    }
    s.bi_buf = 0;
    s.bi_valid = 0;
  };
  var smaller = (tree, n, m, depth) => {
    const _n2 = n * 2;
    const _m2 = m * 2;
    return tree[_n2] < tree[_m2] || tree[_n2] === tree[_m2] && depth[n] <= depth[m];
  };
  var pqdownheap = (s, tree, k) => {
    const v = s.heap[k];
    let j = k << 1;
    while (j <= s.heap_len) {
      if (j < s.heap_len && smaller(tree, s.heap[j + 1], s.heap[j], s.depth)) {
        j++;
      }
      if (smaller(tree, v, s.heap[j], s.depth)) {
        break;
      }
      s.heap[k] = s.heap[j];
      k = j;
      j <<= 1;
    }
    s.heap[k] = v;
  };
  var compress_block = (s, ltree, dtree) => {
    let dist;
    let lc;
    let sx = 0;
    let code;
    let extra;
    if (s.sym_next !== 0) {
      do {
        dist = s.pending_buf[s.sym_buf + sx++] & 255;
        dist += (s.pending_buf[s.sym_buf + sx++] & 255) << 8;
        lc = s.pending_buf[s.sym_buf + sx++];
        if (dist === 0) {
          send_code(s, lc, ltree);
        } else {
          code = _length_code[lc];
          send_code(s, code + LITERALS$1 + 1, ltree);
          extra = extra_lbits[code];
          if (extra !== 0) {
            lc -= base_length[code];
            send_bits(s, lc, extra);
          }
          dist--;
          code = d_code(dist);
          send_code(s, code, dtree);
          extra = extra_dbits[code];
          if (extra !== 0) {
            dist -= base_dist[code];
            send_bits(s, dist, extra);
          }
        }
      } while (sx < s.sym_next);
    }
    send_code(s, END_BLOCK, ltree);
  };
  var build_tree = (s, desc) => {
    const tree = desc.dyn_tree;
    const stree = desc.stat_desc.static_tree;
    const has_stree = desc.stat_desc.has_stree;
    const elems = desc.stat_desc.elems;
    let n, m;
    let max_code = -1;
    let node;
    s.heap_len = 0;
    s.heap_max = HEAP_SIZE$1;
    for (n = 0; n < elems; n++) {
      if (tree[n * 2] !== 0) {
        s.heap[++s.heap_len] = max_code = n;
        s.depth[n] = 0;
      } else {
        tree[n * 2 + 1] = 0;
      }
    }
    while (s.heap_len < 2) {
      node = s.heap[++s.heap_len] = max_code < 2 ? ++max_code : 0;
      tree[node * 2] = 1;
      s.depth[node] = 0;
      s.opt_len--;
      if (has_stree) {
        s.static_len -= stree[node * 2 + 1];
      }
    }
    desc.max_code = max_code;
    for (n = s.heap_len >> 1; n >= 1; n--) {
      pqdownheap(s, tree, n);
    }
    node = elems;
    do {
      n = s.heap[
        1
        /*SMALLEST*/
      ];
      s.heap[
        1
        /*SMALLEST*/
      ] = s.heap[s.heap_len--];
      pqdownheap(
        s,
        tree,
        1
        /*SMALLEST*/
      );
      m = s.heap[
        1
        /*SMALLEST*/
      ];
      s.heap[--s.heap_max] = n;
      s.heap[--s.heap_max] = m;
      tree[node * 2] = tree[n * 2] + tree[m * 2];
      s.depth[node] = (s.depth[n] >= s.depth[m] ? s.depth[n] : s.depth[m]) + 1;
      tree[n * 2 + 1] = tree[m * 2 + 1] = node;
      s.heap[
        1
        /*SMALLEST*/
      ] = node++;
      pqdownheap(
        s,
        tree,
        1
        /*SMALLEST*/
      );
    } while (s.heap_len >= 2);
    s.heap[--s.heap_max] = s.heap[
      1
      /*SMALLEST*/
    ];
    gen_bitlen(s, desc);
    gen_codes(tree, max_code, s.bl_count);
  };
  var scan_tree = (s, tree, max_code) => {
    let n;
    let prevlen = -1;
    let curlen;
    let nextlen = tree[0 * 2 + 1];
    let count = 0;
    let max_count = 7;
    let min_count = 4;
    if (nextlen === 0) {
      max_count = 138;
      min_count = 3;
    }
    tree[(max_code + 1) * 2 + 1] = 65535;
    for (n = 0; n <= max_code; n++) {
      curlen = nextlen;
      nextlen = tree[(n + 1) * 2 + 1];
      if (++count < max_count && curlen === nextlen) {
        continue;
      } else if (count < min_count) {
        s.bl_tree[curlen * 2] += count;
      } else if (curlen !== 0) {
        if (curlen !== prevlen) {
          s.bl_tree[curlen * 2]++;
        }
        s.bl_tree[REP_3_6 * 2]++;
      } else if (count <= 10) {
        s.bl_tree[REPZ_3_10 * 2]++;
      } else {
        s.bl_tree[REPZ_11_138 * 2]++;
      }
      count = 0;
      prevlen = curlen;
      if (nextlen === 0) {
        max_count = 138;
        min_count = 3;
      } else if (curlen === nextlen) {
        max_count = 6;
        min_count = 3;
      } else {
        max_count = 7;
        min_count = 4;
      }
    }
  };
  var send_tree = (s, tree, max_code) => {
    let n;
    let prevlen = -1;
    let curlen;
    let nextlen = tree[0 * 2 + 1];
    let count = 0;
    let max_count = 7;
    let min_count = 4;
    if (nextlen === 0) {
      max_count = 138;
      min_count = 3;
    }
    for (n = 0; n <= max_code; n++) {
      curlen = nextlen;
      nextlen = tree[(n + 1) * 2 + 1];
      if (++count < max_count && curlen === nextlen) {
        continue;
      } else if (count < min_count) {
        do {
          send_code(s, curlen, s.bl_tree);
        } while (--count !== 0);
      } else if (curlen !== 0) {
        if (curlen !== prevlen) {
          send_code(s, curlen, s.bl_tree);
          count--;
        }
        send_code(s, REP_3_6, s.bl_tree);
        send_bits(s, count - 3, 2);
      } else if (count <= 10) {
        send_code(s, REPZ_3_10, s.bl_tree);
        send_bits(s, count - 3, 3);
      } else {
        send_code(s, REPZ_11_138, s.bl_tree);
        send_bits(s, count - 11, 7);
      }
      count = 0;
      prevlen = curlen;
      if (nextlen === 0) {
        max_count = 138;
        min_count = 3;
      } else if (curlen === nextlen) {
        max_count = 6;
        min_count = 3;
      } else {
        max_count = 7;
        min_count = 4;
      }
    }
  };
  var build_bl_tree = (s) => {
    let max_blindex;
    scan_tree(s, s.dyn_ltree, s.l_desc.max_code);
    scan_tree(s, s.dyn_dtree, s.d_desc.max_code);
    build_tree(s, s.bl_desc);
    for (max_blindex = BL_CODES$1 - 1; max_blindex >= 3; max_blindex--) {
      if (s.bl_tree[bl_order[max_blindex] * 2 + 1] !== 0) {
        break;
      }
    }
    s.opt_len += 3 * (max_blindex + 1) + 5 + 5 + 4;
    return max_blindex;
  };
  var send_all_trees = (s, lcodes, dcodes, blcodes) => {
    let rank2;
    send_bits(s, lcodes - 257, 5);
    send_bits(s, dcodes - 1, 5);
    send_bits(s, blcodes - 4, 4);
    for (rank2 = 0; rank2 < blcodes; rank2++) {
      send_bits(s, s.bl_tree[bl_order[rank2] * 2 + 1], 3);
    }
    send_tree(s, s.dyn_ltree, lcodes - 1);
    send_tree(s, s.dyn_dtree, dcodes - 1);
  };
  var detect_data_type = (s) => {
    let block_mask = 4093624447;
    let n;
    for (n = 0; n <= 31; n++, block_mask >>>= 1) {
      if (block_mask & 1 && s.dyn_ltree[n * 2] !== 0) {
        return Z_BINARY;
      }
    }
    if (s.dyn_ltree[9 * 2] !== 0 || s.dyn_ltree[10 * 2] !== 0 || s.dyn_ltree[13 * 2] !== 0) {
      return Z_TEXT;
    }
    for (n = 32; n < LITERALS$1; n++) {
      if (s.dyn_ltree[n * 2] !== 0) {
        return Z_TEXT;
      }
    }
    return Z_BINARY;
  };
  var static_init_done = false;
  var _tr_init$1 = (s) => {
    if (!static_init_done) {
      tr_static_init();
      static_init_done = true;
    }
    s.l_desc = new TreeDesc(s.dyn_ltree, static_l_desc);
    s.d_desc = new TreeDesc(s.dyn_dtree, static_d_desc);
    s.bl_desc = new TreeDesc(s.bl_tree, static_bl_desc);
    s.bi_buf = 0;
    s.bi_valid = 0;
    init_block(s);
  };
  var _tr_stored_block$1 = (s, buf, stored_len, last) => {
    send_bits(s, (STORED_BLOCK << 1) + (last ? 1 : 0), 3);
    bi_windup(s);
    put_short(s, stored_len);
    put_short(s, ~stored_len);
    if (stored_len) {
      s.pending_buf.set(s.window.subarray(buf, buf + stored_len), s.pending);
    }
    s.pending += stored_len;
  };
  var _tr_align$1 = (s) => {
    send_bits(s, STATIC_TREES << 1, 3);
    send_code(s, END_BLOCK, static_ltree);
    bi_flush(s);
  };
  var _tr_flush_block$1 = (s, buf, stored_len, last) => {
    let opt_lenb, static_lenb;
    let max_blindex = 0;
    if (s.level > 0) {
      if (s.strm.data_type === Z_UNKNOWN$1) {
        s.strm.data_type = detect_data_type(s);
      }
      build_tree(s, s.l_desc);
      build_tree(s, s.d_desc);
      max_blindex = build_bl_tree(s);
      opt_lenb = s.opt_len + 3 + 7 >>> 3;
      static_lenb = s.static_len + 3 + 7 >>> 3;
      if (static_lenb <= opt_lenb) {
        opt_lenb = static_lenb;
      }
    } else {
      opt_lenb = static_lenb = stored_len + 5;
    }
    if (stored_len + 4 <= opt_lenb && buf !== -1) {
      _tr_stored_block$1(s, buf, stored_len, last);
    } else if (s.strategy === Z_FIXED$1 || static_lenb === opt_lenb) {
      send_bits(s, (STATIC_TREES << 1) + (last ? 1 : 0), 3);
      compress_block(s, static_ltree, static_dtree);
    } else {
      send_bits(s, (DYN_TREES << 1) + (last ? 1 : 0), 3);
      send_all_trees(s, s.l_desc.max_code + 1, s.d_desc.max_code + 1, max_blindex + 1);
      compress_block(s, s.dyn_ltree, s.dyn_dtree);
    }
    init_block(s);
    if (last) {
      bi_windup(s);
    }
  };
  var _tr_tally$1 = (s, dist, lc) => {
    s.pending_buf[s.sym_buf + s.sym_next++] = dist;
    s.pending_buf[s.sym_buf + s.sym_next++] = dist >> 8;
    s.pending_buf[s.sym_buf + s.sym_next++] = lc;
    if (dist === 0) {
      s.dyn_ltree[lc * 2]++;
    } else {
      s.matches++;
      dist--;
      s.dyn_ltree[(_length_code[lc] + LITERALS$1 + 1) * 2]++;
      s.dyn_dtree[d_code(dist) * 2]++;
    }
    return s.sym_next === s.sym_end;
  };
  var _tr_init_1 = _tr_init$1;
  var _tr_stored_block_1 = _tr_stored_block$1;
  var _tr_flush_block_1 = _tr_flush_block$1;
  var _tr_tally_1 = _tr_tally$1;
  var _tr_align_1 = _tr_align$1;
  var trees = {
    _tr_init: _tr_init_1,
    _tr_stored_block: _tr_stored_block_1,
    _tr_flush_block: _tr_flush_block_1,
    _tr_tally: _tr_tally_1,
    _tr_align: _tr_align_1
  };
  var adler32 = (adler, buf, len, pos) => {
    let s1 = adler & 65535 | 0, s2 = adler >>> 16 & 65535 | 0, n = 0;
    while (len !== 0) {
      n = len > 2e3 ? 2e3 : len;
      len -= n;
      do {
        s1 = s1 + buf[pos++] | 0;
        s2 = s2 + s1 | 0;
      } while (--n);
      s1 %= 65521;
      s2 %= 65521;
    }
    return s1 | s2 << 16 | 0;
  };
  var adler32_1 = adler32;
  var makeTable = () => {
    let c, table = [];
    for (var n = 0; n < 256; n++) {
      c = n;
      for (var k = 0; k < 8; k++) {
        c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
      }
      table[n] = c;
    }
    return table;
  };
  var crcTable = new Uint32Array(makeTable());
  var crc32 = (crc, buf, len, pos) => {
    const t = crcTable;
    const end = pos + len;
    crc ^= -1;
    for (let i = pos; i < end; i++) {
      crc = crc >>> 8 ^ t[(crc ^ buf[i]) & 255];
    }
    return crc ^ -1;
  };
  var crc32_1 = crc32;
  var messages = {
    2: "need dictionary",
    /* Z_NEED_DICT       2  */
    1: "stream end",
    /* Z_STREAM_END      1  */
    0: "",
    /* Z_OK              0  */
    "-1": "file error",
    /* Z_ERRNO         (-1) */
    "-2": "stream error",
    /* Z_STREAM_ERROR  (-2) */
    "-3": "data error",
    /* Z_DATA_ERROR    (-3) */
    "-4": "insufficient memory",
    /* Z_MEM_ERROR     (-4) */
    "-5": "buffer error",
    /* Z_BUF_ERROR     (-5) */
    "-6": "incompatible version"
    /* Z_VERSION_ERROR (-6) */
  };
  var constants$2 = {
    /* Allowed flush values; see deflate() and inflate() below for details */
    Z_NO_FLUSH: 0,
    Z_PARTIAL_FLUSH: 1,
    Z_SYNC_FLUSH: 2,
    Z_FULL_FLUSH: 3,
    Z_FINISH: 4,
    Z_BLOCK: 5,
    Z_TREES: 6,
    /* Return codes for the compression/decompression functions. Negative values
    * are errors, positive values are used for special but normal events.
    */
    Z_OK: 0,
    Z_STREAM_END: 1,
    Z_NEED_DICT: 2,
    Z_ERRNO: -1,
    Z_STREAM_ERROR: -2,
    Z_DATA_ERROR: -3,
    Z_MEM_ERROR: -4,
    Z_BUF_ERROR: -5,
    //Z_VERSION_ERROR: -6,
    /* compression levels */
    Z_NO_COMPRESSION: 0,
    Z_BEST_SPEED: 1,
    Z_BEST_COMPRESSION: 9,
    Z_DEFAULT_COMPRESSION: -1,
    Z_FILTERED: 1,
    Z_HUFFMAN_ONLY: 2,
    Z_RLE: 3,
    Z_FIXED: 4,
    Z_DEFAULT_STRATEGY: 0,
    /* Possible values of the data_type field (though see inflate()) */
    Z_BINARY: 0,
    Z_TEXT: 1,
    //Z_ASCII:                1, // = Z_TEXT (deprecated)
    Z_UNKNOWN: 2,
    /* The deflate compression method */
    Z_DEFLATED: 8
    //Z_NULL:                 null // Use -1 or null inline, depending on var type
  };
  var { _tr_init, _tr_stored_block, _tr_flush_block, _tr_tally, _tr_align } = trees;
  var {
    Z_NO_FLUSH: Z_NO_FLUSH$2,
    Z_PARTIAL_FLUSH,
    Z_FULL_FLUSH: Z_FULL_FLUSH$1,
    Z_FINISH: Z_FINISH$3,
    Z_BLOCK: Z_BLOCK$1,
    Z_OK: Z_OK$3,
    Z_STREAM_END: Z_STREAM_END$3,
    Z_STREAM_ERROR: Z_STREAM_ERROR$2,
    Z_DATA_ERROR: Z_DATA_ERROR$2,
    Z_BUF_ERROR: Z_BUF_ERROR$1,
    Z_DEFAULT_COMPRESSION: Z_DEFAULT_COMPRESSION$1,
    Z_FILTERED,
    Z_HUFFMAN_ONLY,
    Z_RLE,
    Z_FIXED,
    Z_DEFAULT_STRATEGY: Z_DEFAULT_STRATEGY$1,
    Z_UNKNOWN,
    Z_DEFLATED: Z_DEFLATED$2
  } = constants$2;
  var MAX_MEM_LEVEL = 9;
  var MAX_WBITS$1 = 15;
  var DEF_MEM_LEVEL = 8;
  var LENGTH_CODES = 29;
  var LITERALS = 256;
  var L_CODES = LITERALS + 1 + LENGTH_CODES;
  var D_CODES = 30;
  var BL_CODES = 19;
  var HEAP_SIZE = 2 * L_CODES + 1;
  var MAX_BITS = 15;
  var MIN_MATCH = 3;
  var MAX_MATCH = 258;
  var MIN_LOOKAHEAD = MAX_MATCH + MIN_MATCH + 1;
  var PRESET_DICT = 32;
  var INIT_STATE = 42;
  var GZIP_STATE = 57;
  var EXTRA_STATE = 69;
  var NAME_STATE = 73;
  var COMMENT_STATE = 91;
  var HCRC_STATE = 103;
  var BUSY_STATE = 113;
  var FINISH_STATE = 666;
  var BS_NEED_MORE = 1;
  var BS_BLOCK_DONE = 2;
  var BS_FINISH_STARTED = 3;
  var BS_FINISH_DONE = 4;
  var OS_CODE = 3;
  var err = (strm, errorCode) => {
    strm.msg = messages[errorCode];
    return errorCode;
  };
  var rank = (f) => {
    return f * 2 - (f > 4 ? 9 : 0);
  };
  var zero = (buf) => {
    let len = buf.length;
    while (--len >= 0) {
      buf[len] = 0;
    }
  };
  var slide_hash = (s) => {
    let n, m;
    let p;
    let wsize = s.w_size;
    n = s.hash_size;
    p = n;
    do {
      m = s.head[--p];
      s.head[p] = m >= wsize ? m - wsize : 0;
    } while (--n);
    n = wsize;
    p = n;
    do {
      m = s.prev[--p];
      s.prev[p] = m >= wsize ? m - wsize : 0;
    } while (--n);
  };
  var HASH_ZLIB = (s, prev, data) => (prev << s.hash_shift ^ data) & s.hash_mask;
  var HASH = HASH_ZLIB;
  var flush_pending = (strm) => {
    const s = strm.state;
    let len = s.pending;
    if (len > strm.avail_out) {
      len = strm.avail_out;
    }
    if (len === 0) {
      return;
    }
    strm.output.set(s.pending_buf.subarray(s.pending_out, s.pending_out + len), strm.next_out);
    strm.next_out += len;
    s.pending_out += len;
    strm.total_out += len;
    strm.avail_out -= len;
    s.pending -= len;
    if (s.pending === 0) {
      s.pending_out = 0;
    }
  };
  var flush_block_only = (s, last) => {
    _tr_flush_block(s, s.block_start >= 0 ? s.block_start : -1, s.strstart - s.block_start, last);
    s.block_start = s.strstart;
    flush_pending(s.strm);
  };
  var put_byte = (s, b) => {
    s.pending_buf[s.pending++] = b;
  };
  var putShortMSB = (s, b) => {
    s.pending_buf[s.pending++] = b >>> 8 & 255;
    s.pending_buf[s.pending++] = b & 255;
  };
  var read_buf = (strm, buf, start, size) => {
    let len = strm.avail_in;
    if (len > size) {
      len = size;
    }
    if (len === 0) {
      return 0;
    }
    strm.avail_in -= len;
    buf.set(strm.input.subarray(strm.next_in, strm.next_in + len), start);
    if (strm.state.wrap === 1) {
      strm.adler = adler32_1(strm.adler, buf, len, start);
    } else if (strm.state.wrap === 2) {
      strm.adler = crc32_1(strm.adler, buf, len, start);
    }
    strm.next_in += len;
    strm.total_in += len;
    return len;
  };
  var longest_match = (s, cur_match) => {
    let chain_length = s.max_chain_length;
    let scan = s.strstart;
    let match;
    let len;
    let best_len = s.prev_length;
    let nice_match = s.nice_match;
    const limit = s.strstart > s.w_size - MIN_LOOKAHEAD ? s.strstart - (s.w_size - MIN_LOOKAHEAD) : 0;
    const _win = s.window;
    const wmask = s.w_mask;
    const prev = s.prev;
    const strend = s.strstart + MAX_MATCH;
    let scan_end1 = _win[scan + best_len - 1];
    let scan_end = _win[scan + best_len];
    if (s.prev_length >= s.good_match) {
      chain_length >>= 2;
    }
    if (nice_match > s.lookahead) {
      nice_match = s.lookahead;
    }
    do {
      match = cur_match;
      if (_win[match + best_len] !== scan_end || _win[match + best_len - 1] !== scan_end1 || _win[match] !== _win[scan] || _win[++match] !== _win[scan + 1]) {
        continue;
      }
      scan += 2;
      match++;
      do {
      } while (_win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && scan < strend);
      len = MAX_MATCH - (strend - scan);
      scan = strend - MAX_MATCH;
      if (len > best_len) {
        s.match_start = cur_match;
        best_len = len;
        if (len >= nice_match) {
          break;
        }
        scan_end1 = _win[scan + best_len - 1];
        scan_end = _win[scan + best_len];
      }
    } while ((cur_match = prev[cur_match & wmask]) > limit && --chain_length !== 0);
    if (best_len <= s.lookahead) {
      return best_len;
    }
    return s.lookahead;
  };
  var fill_window = (s) => {
    const _w_size = s.w_size;
    let n, more, str;
    do {
      more = s.window_size - s.lookahead - s.strstart;
      if (s.strstart >= _w_size + (_w_size - MIN_LOOKAHEAD)) {
        s.window.set(s.window.subarray(_w_size, _w_size + _w_size - more), 0);
        s.match_start -= _w_size;
        s.strstart -= _w_size;
        s.block_start -= _w_size;
        if (s.insert > s.strstart) {
          s.insert = s.strstart;
        }
        slide_hash(s);
        more += _w_size;
      }
      if (s.strm.avail_in === 0) {
        break;
      }
      n = read_buf(s.strm, s.window, s.strstart + s.lookahead, more);
      s.lookahead += n;
      if (s.lookahead + s.insert >= MIN_MATCH) {
        str = s.strstart - s.insert;
        s.ins_h = s.window[str];
        s.ins_h = HASH(s, s.ins_h, s.window[str + 1]);
        while (s.insert) {
          s.ins_h = HASH(s, s.ins_h, s.window[str + MIN_MATCH - 1]);
          s.prev[str & s.w_mask] = s.head[s.ins_h];
          s.head[s.ins_h] = str;
          str++;
          s.insert--;
          if (s.lookahead + s.insert < MIN_MATCH) {
            break;
          }
        }
      }
    } while (s.lookahead < MIN_LOOKAHEAD && s.strm.avail_in !== 0);
  };
  var deflate_stored = (s, flush) => {
    let min_block = s.pending_buf_size - 5 > s.w_size ? s.w_size : s.pending_buf_size - 5;
    let len, left, have, last = 0;
    let used = s.strm.avail_in;
    do {
      len = 65535;
      have = s.bi_valid + 42 >> 3;
      if (s.strm.avail_out < have) {
        break;
      }
      have = s.strm.avail_out - have;
      left = s.strstart - s.block_start;
      if (len > left + s.strm.avail_in) {
        len = left + s.strm.avail_in;
      }
      if (len > have) {
        len = have;
      }
      if (len < min_block && (len === 0 && flush !== Z_FINISH$3 || flush === Z_NO_FLUSH$2 || len !== left + s.strm.avail_in)) {
        break;
      }
      last = flush === Z_FINISH$3 && len === left + s.strm.avail_in ? 1 : 0;
      _tr_stored_block(s, 0, 0, last);
      s.pending_buf[s.pending - 4] = len;
      s.pending_buf[s.pending - 3] = len >> 8;
      s.pending_buf[s.pending - 2] = ~len;
      s.pending_buf[s.pending - 1] = ~len >> 8;
      flush_pending(s.strm);
      if (left) {
        if (left > len) {
          left = len;
        }
        s.strm.output.set(s.window.subarray(s.block_start, s.block_start + left), s.strm.next_out);
        s.strm.next_out += left;
        s.strm.avail_out -= left;
        s.strm.total_out += left;
        s.block_start += left;
        len -= left;
      }
      if (len) {
        read_buf(s.strm, s.strm.output, s.strm.next_out, len);
        s.strm.next_out += len;
        s.strm.avail_out -= len;
        s.strm.total_out += len;
      }
    } while (last === 0);
    used -= s.strm.avail_in;
    if (used) {
      if (used >= s.w_size) {
        s.matches = 2;
        s.window.set(s.strm.input.subarray(s.strm.next_in - s.w_size, s.strm.next_in), 0);
        s.strstart = s.w_size;
        s.insert = s.strstart;
      } else {
        if (s.window_size - s.strstart <= used) {
          s.strstart -= s.w_size;
          s.window.set(s.window.subarray(s.w_size, s.w_size + s.strstart), 0);
          if (s.matches < 2) {
            s.matches++;
          }
          if (s.insert > s.strstart) {
            s.insert = s.strstart;
          }
        }
        s.window.set(s.strm.input.subarray(s.strm.next_in - used, s.strm.next_in), s.strstart);
        s.strstart += used;
        s.insert += used > s.w_size - s.insert ? s.w_size - s.insert : used;
      }
      s.block_start = s.strstart;
    }
    if (s.high_water < s.strstart) {
      s.high_water = s.strstart;
    }
    if (last) {
      return BS_FINISH_DONE;
    }
    if (flush !== Z_NO_FLUSH$2 && flush !== Z_FINISH$3 && s.strm.avail_in === 0 && s.strstart === s.block_start) {
      return BS_BLOCK_DONE;
    }
    have = s.window_size - s.strstart;
    if (s.strm.avail_in > have && s.block_start >= s.w_size) {
      s.block_start -= s.w_size;
      s.strstart -= s.w_size;
      s.window.set(s.window.subarray(s.w_size, s.w_size + s.strstart), 0);
      if (s.matches < 2) {
        s.matches++;
      }
      have += s.w_size;
      if (s.insert > s.strstart) {
        s.insert = s.strstart;
      }
    }
    if (have > s.strm.avail_in) {
      have = s.strm.avail_in;
    }
    if (have) {
      read_buf(s.strm, s.window, s.strstart, have);
      s.strstart += have;
      s.insert += have > s.w_size - s.insert ? s.w_size - s.insert : have;
    }
    if (s.high_water < s.strstart) {
      s.high_water = s.strstart;
    }
    have = s.bi_valid + 42 >> 3;
    have = s.pending_buf_size - have > 65535 ? 65535 : s.pending_buf_size - have;
    min_block = have > s.w_size ? s.w_size : have;
    left = s.strstart - s.block_start;
    if (left >= min_block || (left || flush === Z_FINISH$3) && flush !== Z_NO_FLUSH$2 && s.strm.avail_in === 0 && left <= have) {
      len = left > have ? have : left;
      last = flush === Z_FINISH$3 && s.strm.avail_in === 0 && len === left ? 1 : 0;
      _tr_stored_block(s, s.block_start, len, last);
      s.block_start += len;
      flush_pending(s.strm);
    }
    return last ? BS_FINISH_STARTED : BS_NEED_MORE;
  };
  var deflate_fast = (s, flush) => {
    let hash_head;
    let bflush;
    for (; ; ) {
      if (s.lookahead < MIN_LOOKAHEAD) {
        fill_window(s);
        if (s.lookahead < MIN_LOOKAHEAD && flush === Z_NO_FLUSH$2) {
          return BS_NEED_MORE;
        }
        if (s.lookahead === 0) {
          break;
        }
      }
      hash_head = 0;
      if (s.lookahead >= MIN_MATCH) {
        s.ins_h = HASH(s, s.ins_h, s.window[s.strstart + MIN_MATCH - 1]);
        hash_head = s.prev[s.strstart & s.w_mask] = s.head[s.ins_h];
        s.head[s.ins_h] = s.strstart;
      }
      if (hash_head !== 0 && s.strstart - hash_head <= s.w_size - MIN_LOOKAHEAD) {
        s.match_length = longest_match(s, hash_head);
      }
      if (s.match_length >= MIN_MATCH) {
        bflush = _tr_tally(s, s.strstart - s.match_start, s.match_length - MIN_MATCH);
        s.lookahead -= s.match_length;
        if (s.match_length <= s.max_lazy_match && s.lookahead >= MIN_MATCH) {
          s.match_length--;
          do {
            s.strstart++;
            s.ins_h = HASH(s, s.ins_h, s.window[s.strstart + MIN_MATCH - 1]);
            hash_head = s.prev[s.strstart & s.w_mask] = s.head[s.ins_h];
            s.head[s.ins_h] = s.strstart;
          } while (--s.match_length !== 0);
          s.strstart++;
        } else {
          s.strstart += s.match_length;
          s.match_length = 0;
          s.ins_h = s.window[s.strstart];
          s.ins_h = HASH(s, s.ins_h, s.window[s.strstart + 1]);
        }
      } else {
        bflush = _tr_tally(s, 0, s.window[s.strstart]);
        s.lookahead--;
        s.strstart++;
      }
      if (bflush) {
        flush_block_only(s, false);
        if (s.strm.avail_out === 0) {
          return BS_NEED_MORE;
        }
      }
    }
    s.insert = s.strstart < MIN_MATCH - 1 ? s.strstart : MIN_MATCH - 1;
    if (flush === Z_FINISH$3) {
      flush_block_only(s, true);
      if (s.strm.avail_out === 0) {
        return BS_FINISH_STARTED;
      }
      return BS_FINISH_DONE;
    }
    if (s.sym_next) {
      flush_block_only(s, false);
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    }
    return BS_BLOCK_DONE;
  };
  var deflate_slow = (s, flush) => {
    let hash_head;
    let bflush;
    let max_insert;
    for (; ; ) {
      if (s.lookahead < MIN_LOOKAHEAD) {
        fill_window(s);
        if (s.lookahead < MIN_LOOKAHEAD && flush === Z_NO_FLUSH$2) {
          return BS_NEED_MORE;
        }
        if (s.lookahead === 0) {
          break;
        }
      }
      hash_head = 0;
      if (s.lookahead >= MIN_MATCH) {
        s.ins_h = HASH(s, s.ins_h, s.window[s.strstart + MIN_MATCH - 1]);
        hash_head = s.prev[s.strstart & s.w_mask] = s.head[s.ins_h];
        s.head[s.ins_h] = s.strstart;
      }
      s.prev_length = s.match_length;
      s.prev_match = s.match_start;
      s.match_length = MIN_MATCH - 1;
      if (hash_head !== 0 && s.prev_length < s.max_lazy_match && s.strstart - hash_head <= s.w_size - MIN_LOOKAHEAD) {
        s.match_length = longest_match(s, hash_head);
        if (s.match_length <= 5 && (s.strategy === Z_FILTERED || s.match_length === MIN_MATCH && s.strstart - s.match_start > 4096)) {
          s.match_length = MIN_MATCH - 1;
        }
      }
      if (s.prev_length >= MIN_MATCH && s.match_length <= s.prev_length) {
        max_insert = s.strstart + s.lookahead - MIN_MATCH;
        bflush = _tr_tally(s, s.strstart - 1 - s.prev_match, s.prev_length - MIN_MATCH);
        s.lookahead -= s.prev_length - 1;
        s.prev_length -= 2;
        do {
          if (++s.strstart <= max_insert) {
            s.ins_h = HASH(s, s.ins_h, s.window[s.strstart + MIN_MATCH - 1]);
            hash_head = s.prev[s.strstart & s.w_mask] = s.head[s.ins_h];
            s.head[s.ins_h] = s.strstart;
          }
        } while (--s.prev_length !== 0);
        s.match_available = 0;
        s.match_length = MIN_MATCH - 1;
        s.strstart++;
        if (bflush) {
          flush_block_only(s, false);
          if (s.strm.avail_out === 0) {
            return BS_NEED_MORE;
          }
        }
      } else if (s.match_available) {
        bflush = _tr_tally(s, 0, s.window[s.strstart - 1]);
        if (bflush) {
          flush_block_only(s, false);
        }
        s.strstart++;
        s.lookahead--;
        if (s.strm.avail_out === 0) {
          return BS_NEED_MORE;
        }
      } else {
        s.match_available = 1;
        s.strstart++;
        s.lookahead--;
      }
    }
    if (s.match_available) {
      bflush = _tr_tally(s, 0, s.window[s.strstart - 1]);
      s.match_available = 0;
    }
    s.insert = s.strstart < MIN_MATCH - 1 ? s.strstart : MIN_MATCH - 1;
    if (flush === Z_FINISH$3) {
      flush_block_only(s, true);
      if (s.strm.avail_out === 0) {
        return BS_FINISH_STARTED;
      }
      return BS_FINISH_DONE;
    }
    if (s.sym_next) {
      flush_block_only(s, false);
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    }
    return BS_BLOCK_DONE;
  };
  var deflate_rle = (s, flush) => {
    let bflush;
    let prev;
    let scan, strend;
    const _win = s.window;
    for (; ; ) {
      if (s.lookahead <= MAX_MATCH) {
        fill_window(s);
        if (s.lookahead <= MAX_MATCH && flush === Z_NO_FLUSH$2) {
          return BS_NEED_MORE;
        }
        if (s.lookahead === 0) {
          break;
        }
      }
      s.match_length = 0;
      if (s.lookahead >= MIN_MATCH && s.strstart > 0) {
        scan = s.strstart - 1;
        prev = _win[scan];
        if (prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan]) {
          strend = s.strstart + MAX_MATCH;
          do {
          } while (prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && scan < strend);
          s.match_length = MAX_MATCH - (strend - scan);
          if (s.match_length > s.lookahead) {
            s.match_length = s.lookahead;
          }
        }
      }
      if (s.match_length >= MIN_MATCH) {
        bflush = _tr_tally(s, 1, s.match_length - MIN_MATCH);
        s.lookahead -= s.match_length;
        s.strstart += s.match_length;
        s.match_length = 0;
      } else {
        bflush = _tr_tally(s, 0, s.window[s.strstart]);
        s.lookahead--;
        s.strstart++;
      }
      if (bflush) {
        flush_block_only(s, false);
        if (s.strm.avail_out === 0) {
          return BS_NEED_MORE;
        }
      }
    }
    s.insert = 0;
    if (flush === Z_FINISH$3) {
      flush_block_only(s, true);
      if (s.strm.avail_out === 0) {
        return BS_FINISH_STARTED;
      }
      return BS_FINISH_DONE;
    }
    if (s.sym_next) {
      flush_block_only(s, false);
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    }
    return BS_BLOCK_DONE;
  };
  var deflate_huff = (s, flush) => {
    let bflush;
    for (; ; ) {
      if (s.lookahead === 0) {
        fill_window(s);
        if (s.lookahead === 0) {
          if (flush === Z_NO_FLUSH$2) {
            return BS_NEED_MORE;
          }
          break;
        }
      }
      s.match_length = 0;
      bflush = _tr_tally(s, 0, s.window[s.strstart]);
      s.lookahead--;
      s.strstart++;
      if (bflush) {
        flush_block_only(s, false);
        if (s.strm.avail_out === 0) {
          return BS_NEED_MORE;
        }
      }
    }
    s.insert = 0;
    if (flush === Z_FINISH$3) {
      flush_block_only(s, true);
      if (s.strm.avail_out === 0) {
        return BS_FINISH_STARTED;
      }
      return BS_FINISH_DONE;
    }
    if (s.sym_next) {
      flush_block_only(s, false);
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    }
    return BS_BLOCK_DONE;
  };
  function Config(good_length, max_lazy, nice_length, max_chain, func) {
    this.good_length = good_length;
    this.max_lazy = max_lazy;
    this.nice_length = nice_length;
    this.max_chain = max_chain;
    this.func = func;
  }
  var configuration_table = [
    /*      good lazy nice chain */
    new Config(0, 0, 0, 0, deflate_stored),
    /* 0 store only */
    new Config(4, 4, 8, 4, deflate_fast),
    /* 1 max speed, no lazy matches */
    new Config(4, 5, 16, 8, deflate_fast),
    /* 2 */
    new Config(4, 6, 32, 32, deflate_fast),
    /* 3 */
    new Config(4, 4, 16, 16, deflate_slow),
    /* 4 lazy matches */
    new Config(8, 16, 32, 32, deflate_slow),
    /* 5 */
    new Config(8, 16, 128, 128, deflate_slow),
    /* 6 */
    new Config(8, 32, 128, 256, deflate_slow),
    /* 7 */
    new Config(32, 128, 258, 1024, deflate_slow),
    /* 8 */
    new Config(32, 258, 258, 4096, deflate_slow)
    /* 9 max compression */
  ];
  var lm_init = (s) => {
    s.window_size = 2 * s.w_size;
    zero(s.head);
    s.max_lazy_match = configuration_table[s.level].max_lazy;
    s.good_match = configuration_table[s.level].good_length;
    s.nice_match = configuration_table[s.level].nice_length;
    s.max_chain_length = configuration_table[s.level].max_chain;
    s.strstart = 0;
    s.block_start = 0;
    s.lookahead = 0;
    s.insert = 0;
    s.match_length = s.prev_length = MIN_MATCH - 1;
    s.match_available = 0;
    s.ins_h = 0;
  };
  function DeflateState() {
    this.strm = null;
    this.status = 0;
    this.pending_buf = null;
    this.pending_buf_size = 0;
    this.pending_out = 0;
    this.pending = 0;
    this.wrap = 0;
    this.gzhead = null;
    this.gzindex = 0;
    this.method = Z_DEFLATED$2;
    this.last_flush = -1;
    this.w_size = 0;
    this.w_bits = 0;
    this.w_mask = 0;
    this.window = null;
    this.window_size = 0;
    this.prev = null;
    this.head = null;
    this.ins_h = 0;
    this.hash_size = 0;
    this.hash_bits = 0;
    this.hash_mask = 0;
    this.hash_shift = 0;
    this.block_start = 0;
    this.match_length = 0;
    this.prev_match = 0;
    this.match_available = 0;
    this.strstart = 0;
    this.match_start = 0;
    this.lookahead = 0;
    this.prev_length = 0;
    this.max_chain_length = 0;
    this.max_lazy_match = 0;
    this.level = 0;
    this.strategy = 0;
    this.good_match = 0;
    this.nice_match = 0;
    this.dyn_ltree = new Uint16Array(HEAP_SIZE * 2);
    this.dyn_dtree = new Uint16Array((2 * D_CODES + 1) * 2);
    this.bl_tree = new Uint16Array((2 * BL_CODES + 1) * 2);
    zero(this.dyn_ltree);
    zero(this.dyn_dtree);
    zero(this.bl_tree);
    this.l_desc = null;
    this.d_desc = null;
    this.bl_desc = null;
    this.bl_count = new Uint16Array(MAX_BITS + 1);
    this.heap = new Uint16Array(2 * L_CODES + 1);
    zero(this.heap);
    this.heap_len = 0;
    this.heap_max = 0;
    this.depth = new Uint16Array(2 * L_CODES + 1);
    zero(this.depth);
    this.sym_buf = 0;
    this.lit_bufsize = 0;
    this.sym_next = 0;
    this.sym_end = 0;
    this.opt_len = 0;
    this.static_len = 0;
    this.matches = 0;
    this.insert = 0;
    this.bi_buf = 0;
    this.bi_valid = 0;
  }
  var deflateStateCheck = (strm) => {
    if (!strm) {
      return 1;
    }
    const s = strm.state;
    if (!s || s.strm !== strm || s.status !== INIT_STATE && //#ifdef GZIP
    s.status !== GZIP_STATE && //#endif
    s.status !== EXTRA_STATE && s.status !== NAME_STATE && s.status !== COMMENT_STATE && s.status !== HCRC_STATE && s.status !== BUSY_STATE && s.status !== FINISH_STATE) {
      return 1;
    }
    return 0;
  };
  var deflateResetKeep = (strm) => {
    if (deflateStateCheck(strm)) {
      return err(strm, Z_STREAM_ERROR$2);
    }
    strm.total_in = strm.total_out = 0;
    strm.data_type = Z_UNKNOWN;
    const s = strm.state;
    s.pending = 0;
    s.pending_out = 0;
    if (s.wrap < 0) {
      s.wrap = -s.wrap;
    }
    s.status = //#ifdef GZIP
    s.wrap === 2 ? GZIP_STATE : (
      //#endif
      s.wrap ? INIT_STATE : BUSY_STATE
    );
    strm.adler = s.wrap === 2 ? 0 : 1;
    s.last_flush = -2;
    _tr_init(s);
    return Z_OK$3;
  };
  var deflateReset = (strm) => {
    const ret = deflateResetKeep(strm);
    if (ret === Z_OK$3) {
      lm_init(strm.state);
    }
    return ret;
  };
  var deflateSetHeader = (strm, head) => {
    if (deflateStateCheck(strm) || strm.state.wrap !== 2) {
      return Z_STREAM_ERROR$2;
    }
    strm.state.gzhead = head;
    return Z_OK$3;
  };
  var deflateInit2 = (strm, level, method, windowBits, memLevel, strategy) => {
    if (!strm) {
      return Z_STREAM_ERROR$2;
    }
    let wrap = 1;
    if (level === Z_DEFAULT_COMPRESSION$1) {
      level = 6;
    }
    if (windowBits < 0) {
      wrap = 0;
      windowBits = -windowBits;
    } else if (windowBits > 15) {
      wrap = 2;
      windowBits -= 16;
    }
    if (memLevel < 1 || memLevel > MAX_MEM_LEVEL || method !== Z_DEFLATED$2 || windowBits < 8 || windowBits > 15 || level < 0 || level > 9 || strategy < 0 || strategy > Z_FIXED || windowBits === 8 && wrap !== 1) {
      return err(strm, Z_STREAM_ERROR$2);
    }
    if (windowBits === 8) {
      windowBits = 9;
    }
    const s = new DeflateState();
    strm.state = s;
    s.strm = strm;
    s.status = INIT_STATE;
    s.wrap = wrap;
    s.gzhead = null;
    s.w_bits = windowBits;
    s.w_size = 1 << s.w_bits;
    s.w_mask = s.w_size - 1;
    s.hash_bits = memLevel + 7;
    s.hash_size = 1 << s.hash_bits;
    s.hash_mask = s.hash_size - 1;
    s.hash_shift = ~~((s.hash_bits + MIN_MATCH - 1) / MIN_MATCH);
    s.window = new Uint8Array(s.w_size * 2);
    s.head = new Uint16Array(s.hash_size);
    s.prev = new Uint16Array(s.w_size);
    s.lit_bufsize = 1 << memLevel + 6;
    s.pending_buf_size = s.lit_bufsize * 4;
    s.pending_buf = new Uint8Array(s.pending_buf_size);
    s.sym_buf = s.lit_bufsize;
    s.sym_end = (s.lit_bufsize - 1) * 3;
    s.level = level;
    s.strategy = strategy;
    s.method = method;
    return deflateReset(strm);
  };
  var deflateInit = (strm, level) => {
    return deflateInit2(strm, level, Z_DEFLATED$2, MAX_WBITS$1, DEF_MEM_LEVEL, Z_DEFAULT_STRATEGY$1);
  };
  var deflate$2 = (strm, flush) => {
    if (deflateStateCheck(strm) || flush > Z_BLOCK$1 || flush < 0) {
      return strm ? err(strm, Z_STREAM_ERROR$2) : Z_STREAM_ERROR$2;
    }
    const s = strm.state;
    if (!strm.output || strm.avail_in !== 0 && !strm.input || s.status === FINISH_STATE && flush !== Z_FINISH$3) {
      return err(strm, strm.avail_out === 0 ? Z_BUF_ERROR$1 : Z_STREAM_ERROR$2);
    }
    const old_flush = s.last_flush;
    s.last_flush = flush;
    if (s.pending !== 0) {
      flush_pending(strm);
      if (strm.avail_out === 0) {
        s.last_flush = -1;
        return Z_OK$3;
      }
    } else if (strm.avail_in === 0 && rank(flush) <= rank(old_flush) && flush !== Z_FINISH$3) {
      return err(strm, Z_BUF_ERROR$1);
    }
    if (s.status === FINISH_STATE && strm.avail_in !== 0) {
      return err(strm, Z_BUF_ERROR$1);
    }
    if (s.status === INIT_STATE && s.wrap === 0) {
      s.status = BUSY_STATE;
    }
    if (s.status === INIT_STATE) {
      let header = Z_DEFLATED$2 + (s.w_bits - 8 << 4) << 8;
      let level_flags = -1;
      if (s.strategy >= Z_HUFFMAN_ONLY || s.level < 2) {
        level_flags = 0;
      } else if (s.level < 6) {
        level_flags = 1;
      } else if (s.level === 6) {
        level_flags = 2;
      } else {
        level_flags = 3;
      }
      header |= level_flags << 6;
      if (s.strstart !== 0) {
        header |= PRESET_DICT;
      }
      header += 31 - header % 31;
      putShortMSB(s, header);
      if (s.strstart !== 0) {
        putShortMSB(s, strm.adler >>> 16);
        putShortMSB(s, strm.adler & 65535);
      }
      strm.adler = 1;
      s.status = BUSY_STATE;
      flush_pending(strm);
      if (s.pending !== 0) {
        s.last_flush = -1;
        return Z_OK$3;
      }
    }
    if (s.status === GZIP_STATE) {
      strm.adler = 0;
      put_byte(s, 31);
      put_byte(s, 139);
      put_byte(s, 8);
      if (!s.gzhead) {
        put_byte(s, 0);
        put_byte(s, 0);
        put_byte(s, 0);
        put_byte(s, 0);
        put_byte(s, 0);
        put_byte(s, s.level === 9 ? 2 : s.strategy >= Z_HUFFMAN_ONLY || s.level < 2 ? 4 : 0);
        put_byte(s, OS_CODE);
        s.status = BUSY_STATE;
        flush_pending(strm);
        if (s.pending !== 0) {
          s.last_flush = -1;
          return Z_OK$3;
        }
      } else {
        put_byte(
          s,
          (s.gzhead.text ? 1 : 0) + (s.gzhead.hcrc ? 2 : 0) + (!s.gzhead.extra ? 0 : 4) + (!s.gzhead.name ? 0 : 8) + (!s.gzhead.comment ? 0 : 16)
        );
        put_byte(s, s.gzhead.time & 255);
        put_byte(s, s.gzhead.time >> 8 & 255);
        put_byte(s, s.gzhead.time >> 16 & 255);
        put_byte(s, s.gzhead.time >> 24 & 255);
        put_byte(s, s.level === 9 ? 2 : s.strategy >= Z_HUFFMAN_ONLY || s.level < 2 ? 4 : 0);
        put_byte(s, s.gzhead.os & 255);
        if (s.gzhead.extra && s.gzhead.extra.length) {
          put_byte(s, s.gzhead.extra.length & 255);
          put_byte(s, s.gzhead.extra.length >> 8 & 255);
        }
        if (s.gzhead.hcrc) {
          strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending, 0);
        }
        s.gzindex = 0;
        s.status = EXTRA_STATE;
      }
    }
    if (s.status === EXTRA_STATE) {
      if (s.gzhead.extra) {
        let beg = s.pending;
        let left = (s.gzhead.extra.length & 65535) - s.gzindex;
        while (s.pending + left > s.pending_buf_size) {
          let copy = s.pending_buf_size - s.pending;
          s.pending_buf.set(s.gzhead.extra.subarray(s.gzindex, s.gzindex + copy), s.pending);
          s.pending = s.pending_buf_size;
          if (s.gzhead.hcrc && s.pending > beg) {
            strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
          }
          s.gzindex += copy;
          flush_pending(strm);
          if (s.pending !== 0) {
            s.last_flush = -1;
            return Z_OK$3;
          }
          beg = 0;
          left -= copy;
        }
        let gzhead_extra = new Uint8Array(s.gzhead.extra);
        s.pending_buf.set(gzhead_extra.subarray(s.gzindex, s.gzindex + left), s.pending);
        s.pending += left;
        if (s.gzhead.hcrc && s.pending > beg) {
          strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
        }
        s.gzindex = 0;
      }
      s.status = NAME_STATE;
    }
    if (s.status === NAME_STATE) {
      if (s.gzhead.name) {
        let beg = s.pending;
        let val;
        do {
          if (s.pending === s.pending_buf_size) {
            if (s.gzhead.hcrc && s.pending > beg) {
              strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
            }
            flush_pending(strm);
            if (s.pending !== 0) {
              s.last_flush = -1;
              return Z_OK$3;
            }
            beg = 0;
          }
          if (s.gzindex < s.gzhead.name.length) {
            val = s.gzhead.name.charCodeAt(s.gzindex++) & 255;
          } else {
            val = 0;
          }
          put_byte(s, val);
        } while (val !== 0);
        if (s.gzhead.hcrc && s.pending > beg) {
          strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
        }
        s.gzindex = 0;
      }
      s.status = COMMENT_STATE;
    }
    if (s.status === COMMENT_STATE) {
      if (s.gzhead.comment) {
        let beg = s.pending;
        let val;
        do {
          if (s.pending === s.pending_buf_size) {
            if (s.gzhead.hcrc && s.pending > beg) {
              strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
            }
            flush_pending(strm);
            if (s.pending !== 0) {
              s.last_flush = -1;
              return Z_OK$3;
            }
            beg = 0;
          }
          if (s.gzindex < s.gzhead.comment.length) {
            val = s.gzhead.comment.charCodeAt(s.gzindex++) & 255;
          } else {
            val = 0;
          }
          put_byte(s, val);
        } while (val !== 0);
        if (s.gzhead.hcrc && s.pending > beg) {
          strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
        }
      }
      s.status = HCRC_STATE;
    }
    if (s.status === HCRC_STATE) {
      if (s.gzhead.hcrc) {
        if (s.pending + 2 > s.pending_buf_size) {
          flush_pending(strm);
          if (s.pending !== 0) {
            s.last_flush = -1;
            return Z_OK$3;
          }
        }
        put_byte(s, strm.adler & 255);
        put_byte(s, strm.adler >> 8 & 255);
        strm.adler = 0;
      }
      s.status = BUSY_STATE;
      flush_pending(strm);
      if (s.pending !== 0) {
        s.last_flush = -1;
        return Z_OK$3;
      }
    }
    if (strm.avail_in !== 0 || s.lookahead !== 0 || flush !== Z_NO_FLUSH$2 && s.status !== FINISH_STATE) {
      let bstate = s.level === 0 ? deflate_stored(s, flush) : s.strategy === Z_HUFFMAN_ONLY ? deflate_huff(s, flush) : s.strategy === Z_RLE ? deflate_rle(s, flush) : configuration_table[s.level].func(s, flush);
      if (bstate === BS_FINISH_STARTED || bstate === BS_FINISH_DONE) {
        s.status = FINISH_STATE;
      }
      if (bstate === BS_NEED_MORE || bstate === BS_FINISH_STARTED) {
        if (strm.avail_out === 0) {
          s.last_flush = -1;
        }
        return Z_OK$3;
      }
      if (bstate === BS_BLOCK_DONE) {
        if (flush === Z_PARTIAL_FLUSH) {
          _tr_align(s);
        } else if (flush !== Z_BLOCK$1) {
          _tr_stored_block(s, 0, 0, false);
          if (flush === Z_FULL_FLUSH$1) {
            zero(s.head);
            if (s.lookahead === 0) {
              s.strstart = 0;
              s.block_start = 0;
              s.insert = 0;
            }
          }
        }
        flush_pending(strm);
        if (strm.avail_out === 0) {
          s.last_flush = -1;
          return Z_OK$3;
        }
      }
    }
    if (flush !== Z_FINISH$3) {
      return Z_OK$3;
    }
    if (s.wrap <= 0) {
      return Z_STREAM_END$3;
    }
    if (s.wrap === 2) {
      put_byte(s, strm.adler & 255);
      put_byte(s, strm.adler >> 8 & 255);
      put_byte(s, strm.adler >> 16 & 255);
      put_byte(s, strm.adler >> 24 & 255);
      put_byte(s, strm.total_in & 255);
      put_byte(s, strm.total_in >> 8 & 255);
      put_byte(s, strm.total_in >> 16 & 255);
      put_byte(s, strm.total_in >> 24 & 255);
    } else {
      putShortMSB(s, strm.adler >>> 16);
      putShortMSB(s, strm.adler & 65535);
    }
    flush_pending(strm);
    if (s.wrap > 0) {
      s.wrap = -s.wrap;
    }
    return s.pending !== 0 ? Z_OK$3 : Z_STREAM_END$3;
  };
  var deflateEnd = (strm) => {
    if (deflateStateCheck(strm)) {
      return Z_STREAM_ERROR$2;
    }
    const status = strm.state.status;
    strm.state = null;
    return status === BUSY_STATE ? err(strm, Z_DATA_ERROR$2) : Z_OK$3;
  };
  var deflateSetDictionary = (strm, dictionary) => {
    let dictLength = dictionary.length;
    if (deflateStateCheck(strm)) {
      return Z_STREAM_ERROR$2;
    }
    const s = strm.state;
    const wrap = s.wrap;
    if (wrap === 2 || wrap === 1 && s.status !== INIT_STATE || s.lookahead) {
      return Z_STREAM_ERROR$2;
    }
    if (wrap === 1) {
      strm.adler = adler32_1(strm.adler, dictionary, dictLength, 0);
    }
    s.wrap = 0;
    if (dictLength >= s.w_size) {
      if (wrap === 0) {
        zero(s.head);
        s.strstart = 0;
        s.block_start = 0;
        s.insert = 0;
      }
      let tmpDict = new Uint8Array(s.w_size);
      tmpDict.set(dictionary.subarray(dictLength - s.w_size, dictLength), 0);
      dictionary = tmpDict;
      dictLength = s.w_size;
    }
    const avail = strm.avail_in;
    const next = strm.next_in;
    const input = strm.input;
    strm.avail_in = dictLength;
    strm.next_in = 0;
    strm.input = dictionary;
    fill_window(s);
    while (s.lookahead >= MIN_MATCH) {
      let str = s.strstart;
      let n = s.lookahead - (MIN_MATCH - 1);
      do {
        s.ins_h = HASH(s, s.ins_h, s.window[str + MIN_MATCH - 1]);
        s.prev[str & s.w_mask] = s.head[s.ins_h];
        s.head[s.ins_h] = str;
        str++;
      } while (--n);
      s.strstart = str;
      s.lookahead = MIN_MATCH - 1;
      fill_window(s);
    }
    s.strstart += s.lookahead;
    s.block_start = s.strstart;
    s.insert = s.lookahead;
    s.lookahead = 0;
    s.match_length = s.prev_length = MIN_MATCH - 1;
    s.match_available = 0;
    strm.next_in = next;
    strm.input = input;
    strm.avail_in = avail;
    s.wrap = wrap;
    return Z_OK$3;
  };
  var deflateInit_1 = deflateInit;
  var deflateInit2_1 = deflateInit2;
  var deflateReset_1 = deflateReset;
  var deflateResetKeep_1 = deflateResetKeep;
  var deflateSetHeader_1 = deflateSetHeader;
  var deflate_2$1 = deflate$2;
  var deflateEnd_1 = deflateEnd;
  var deflateSetDictionary_1 = deflateSetDictionary;
  var deflateInfo = "pako deflate (from Nodeca project)";
  var deflate_1$2 = {
    deflateInit: deflateInit_1,
    deflateInit2: deflateInit2_1,
    deflateReset: deflateReset_1,
    deflateResetKeep: deflateResetKeep_1,
    deflateSetHeader: deflateSetHeader_1,
    deflate: deflate_2$1,
    deflateEnd: deflateEnd_1,
    deflateSetDictionary: deflateSetDictionary_1,
    deflateInfo
  };
  var _has = (obj, key2) => {
    return Object.prototype.hasOwnProperty.call(obj, key2);
  };
  var assign = function(obj) {
    const sources = Array.prototype.slice.call(arguments, 1);
    while (sources.length) {
      const source = sources.shift();
      if (!source) {
        continue;
      }
      if (typeof source !== "object") {
        throw new TypeError(source + "must be non-object");
      }
      for (const p in source) {
        if (_has(source, p)) {
          obj[p] = source[p];
        }
      }
    }
    return obj;
  };
  var flattenChunks = (chunks) => {
    let len = 0;
    for (let i = 0, l = chunks.length; i < l; i++) {
      len += chunks[i].length;
    }
    const result = new Uint8Array(len);
    for (let i = 0, pos = 0, l = chunks.length; i < l; i++) {
      let chunk = chunks[i];
      result.set(chunk, pos);
      pos += chunk.length;
    }
    return result;
  };
  var common = {
    assign,
    flattenChunks
  };
  var STR_APPLY_UIA_OK = true;
  try {
    String.fromCharCode.apply(null, new Uint8Array(1));
  } catch (__) {
    STR_APPLY_UIA_OK = false;
  }
  var _utf8len = new Uint8Array(256);
  for (let q = 0; q < 256; q++) {
    _utf8len[q] = q >= 252 ? 6 : q >= 248 ? 5 : q >= 240 ? 4 : q >= 224 ? 3 : q >= 192 ? 2 : 1;
  }
  _utf8len[254] = _utf8len[254] = 1;
  var string2buf = (str) => {
    if (typeof TextEncoder === "function" && TextEncoder.prototype.encode) {
      return new TextEncoder().encode(str);
    }
    let buf, c, c2, m_pos, i, str_len = str.length, buf_len = 0;
    for (m_pos = 0; m_pos < str_len; m_pos++) {
      c = str.charCodeAt(m_pos);
      if ((c & 64512) === 55296 && m_pos + 1 < str_len) {
        c2 = str.charCodeAt(m_pos + 1);
        if ((c2 & 64512) === 56320) {
          c = 65536 + (c - 55296 << 10) + (c2 - 56320);
          m_pos++;
        }
      }
      buf_len += c < 128 ? 1 : c < 2048 ? 2 : c < 65536 ? 3 : 4;
    }
    buf = new Uint8Array(buf_len);
    for (i = 0, m_pos = 0; i < buf_len; m_pos++) {
      c = str.charCodeAt(m_pos);
      if ((c & 64512) === 55296 && m_pos + 1 < str_len) {
        c2 = str.charCodeAt(m_pos + 1);
        if ((c2 & 64512) === 56320) {
          c = 65536 + (c - 55296 << 10) + (c2 - 56320);
          m_pos++;
        }
      }
      if (c < 128) {
        buf[i++] = c;
      } else if (c < 2048) {
        buf[i++] = 192 | c >>> 6;
        buf[i++] = 128 | c & 63;
      } else if (c < 65536) {
        buf[i++] = 224 | c >>> 12;
        buf[i++] = 128 | c >>> 6 & 63;
        buf[i++] = 128 | c & 63;
      } else {
        buf[i++] = 240 | c >>> 18;
        buf[i++] = 128 | c >>> 12 & 63;
        buf[i++] = 128 | c >>> 6 & 63;
        buf[i++] = 128 | c & 63;
      }
    }
    return buf;
  };
  var buf2binstring = (buf, len) => {
    if (len < 65534) {
      if (buf.subarray && STR_APPLY_UIA_OK) {
        return String.fromCharCode.apply(null, buf.length === len ? buf : buf.subarray(0, len));
      }
    }
    let result = "";
    for (let i = 0; i < len; i++) {
      result += String.fromCharCode(buf[i]);
    }
    return result;
  };
  var buf2string = (buf, max) => {
    const len = max || buf.length;
    if (typeof TextDecoder === "function" && TextDecoder.prototype.decode) {
      return new TextDecoder().decode(buf.subarray(0, max));
    }
    let i, out;
    const utf16buf = new Array(len * 2);
    for (out = 0, i = 0; i < len; ) {
      let c = buf[i++];
      if (c < 128) {
        utf16buf[out++] = c;
        continue;
      }
      let c_len = _utf8len[c];
      if (c_len > 4) {
        utf16buf[out++] = 65533;
        i += c_len - 1;
        continue;
      }
      c &= c_len === 2 ? 31 : c_len === 3 ? 15 : 7;
      while (c_len > 1 && i < len) {
        c = c << 6 | buf[i++] & 63;
        c_len--;
      }
      if (c_len > 1) {
        utf16buf[out++] = 65533;
        continue;
      }
      if (c < 65536) {
        utf16buf[out++] = c;
      } else {
        c -= 65536;
        utf16buf[out++] = 55296 | c >> 10 & 1023;
        utf16buf[out++] = 56320 | c & 1023;
      }
    }
    return buf2binstring(utf16buf, out);
  };
  var utf8border = (buf, max) => {
    max = max || buf.length;
    if (max > buf.length) {
      max = buf.length;
    }
    let pos = max - 1;
    while (pos >= 0 && (buf[pos] & 192) === 128) {
      pos--;
    }
    if (pos < 0) {
      return max;
    }
    if (pos === 0) {
      return max;
    }
    return pos + _utf8len[buf[pos]] > max ? pos : max;
  };
  var strings = {
    string2buf,
    buf2string,
    utf8border
  };
  function ZStream() {
    this.input = null;
    this.next_in = 0;
    this.avail_in = 0;
    this.total_in = 0;
    this.output = null;
    this.next_out = 0;
    this.avail_out = 0;
    this.total_out = 0;
    this.msg = "";
    this.state = null;
    this.data_type = 2;
    this.adler = 0;
  }
  var zstream = ZStream;
  var toString$1 = Object.prototype.toString;
  var {
    Z_NO_FLUSH: Z_NO_FLUSH$1,
    Z_SYNC_FLUSH,
    Z_FULL_FLUSH,
    Z_FINISH: Z_FINISH$2,
    Z_OK: Z_OK$2,
    Z_STREAM_END: Z_STREAM_END$2,
    Z_DEFAULT_COMPRESSION,
    Z_DEFAULT_STRATEGY,
    Z_DEFLATED: Z_DEFLATED$1
  } = constants$2;
  function Deflate$1(options) {
    this.options = common.assign({
      level: Z_DEFAULT_COMPRESSION,
      method: Z_DEFLATED$1,
      chunkSize: 16384,
      windowBits: 15,
      memLevel: 8,
      strategy: Z_DEFAULT_STRATEGY
    }, options || {});
    let opt = this.options;
    if (opt.raw && opt.windowBits > 0) {
      opt.windowBits = -opt.windowBits;
    } else if (opt.gzip && opt.windowBits > 0 && opt.windowBits < 16) {
      opt.windowBits += 16;
    }
    this.err = 0;
    this.msg = "";
    this.ended = false;
    this.chunks = [];
    this.strm = new zstream();
    this.strm.avail_out = 0;
    let status = deflate_1$2.deflateInit2(
      this.strm,
      opt.level,
      opt.method,
      opt.windowBits,
      opt.memLevel,
      opt.strategy
    );
    if (status !== Z_OK$2) {
      throw new Error(messages[status]);
    }
    if (opt.header) {
      deflate_1$2.deflateSetHeader(this.strm, opt.header);
    }
    if (opt.dictionary) {
      let dict;
      if (typeof opt.dictionary === "string") {
        dict = strings.string2buf(opt.dictionary);
      } else if (toString$1.call(opt.dictionary) === "[object ArrayBuffer]") {
        dict = new Uint8Array(opt.dictionary);
      } else {
        dict = opt.dictionary;
      }
      status = deflate_1$2.deflateSetDictionary(this.strm, dict);
      if (status !== Z_OK$2) {
        throw new Error(messages[status]);
      }
      this._dict_set = true;
    }
  }
  Deflate$1.prototype.push = function(data, flush_mode) {
    const strm = this.strm;
    const chunkSize = this.options.chunkSize;
    let status, _flush_mode;
    if (this.ended) {
      return false;
    }
    if (flush_mode === ~~flush_mode) _flush_mode = flush_mode;
    else _flush_mode = flush_mode === true ? Z_FINISH$2 : Z_NO_FLUSH$1;
    if (typeof data === "string") {
      strm.input = strings.string2buf(data);
    } else if (toString$1.call(data) === "[object ArrayBuffer]") {
      strm.input = new Uint8Array(data);
    } else {
      strm.input = data;
    }
    strm.next_in = 0;
    strm.avail_in = strm.input.length;
    for (; ; ) {
      if (strm.avail_out === 0) {
        strm.output = new Uint8Array(chunkSize);
        strm.next_out = 0;
        strm.avail_out = chunkSize;
      }
      if ((_flush_mode === Z_SYNC_FLUSH || _flush_mode === Z_FULL_FLUSH) && strm.avail_out <= 6) {
        this.onData(strm.output.subarray(0, strm.next_out));
        strm.avail_out = 0;
        continue;
      }
      status = deflate_1$2.deflate(strm, _flush_mode);
      if (status === Z_STREAM_END$2) {
        if (strm.next_out > 0) {
          this.onData(strm.output.subarray(0, strm.next_out));
        }
        status = deflate_1$2.deflateEnd(this.strm);
        this.onEnd(status);
        this.ended = true;
        return status === Z_OK$2;
      }
      if (strm.avail_out === 0) {
        this.onData(strm.output);
        continue;
      }
      if (_flush_mode > 0 && strm.next_out > 0) {
        this.onData(strm.output.subarray(0, strm.next_out));
        strm.avail_out = 0;
        continue;
      }
      if (strm.avail_in === 0) break;
    }
    return true;
  };
  Deflate$1.prototype.onData = function(chunk) {
    this.chunks.push(chunk);
  };
  Deflate$1.prototype.onEnd = function(status) {
    if (status === Z_OK$2) {
      this.result = common.flattenChunks(this.chunks);
    }
    this.chunks = [];
    this.err = status;
    this.msg = this.strm.msg;
  };
  function deflate$1(input, options) {
    const deflator = new Deflate$1(options);
    deflator.push(input, true);
    if (deflator.err) {
      throw deflator.msg || messages[deflator.err];
    }
    return deflator.result;
  }
  function deflateRaw$1(input, options) {
    options = options || {};
    options.raw = true;
    return deflate$1(input, options);
  }
  function gzip$1(input, options) {
    options = options || {};
    options.gzip = true;
    return deflate$1(input, options);
  }
  var Deflate_1$1 = Deflate$1;
  var deflate_2 = deflate$1;
  var deflateRaw_1$1 = deflateRaw$1;
  var gzip_1$1 = gzip$1;
  var constants$1 = constants$2;
  var deflate_1$1 = {
    Deflate: Deflate_1$1,
    deflate: deflate_2,
    deflateRaw: deflateRaw_1$1,
    gzip: gzip_1$1,
    constants: constants$1
  };
  var BAD$1 = 16209;
  var TYPE$1 = 16191;
  var inffast = function inflate_fast(strm, start) {
    let _in;
    let last;
    let _out;
    let beg;
    let end;
    let dmax;
    let wsize;
    let whave;
    let wnext;
    let s_window;
    let hold;
    let bits;
    let lcode;
    let dcode;
    let lmask;
    let dmask;
    let here;
    let op;
    let len;
    let dist;
    let from;
    let from_source;
    let input, output;
    const state = strm.state;
    _in = strm.next_in;
    input = strm.input;
    last = _in + (strm.avail_in - 5);
    _out = strm.next_out;
    output = strm.output;
    beg = _out - (start - strm.avail_out);
    end = _out + (strm.avail_out - 257);
    dmax = state.dmax;
    wsize = state.wsize;
    whave = state.whave;
    wnext = state.wnext;
    s_window = state.window;
    hold = state.hold;
    bits = state.bits;
    lcode = state.lencode;
    dcode = state.distcode;
    lmask = (1 << state.lenbits) - 1;
    dmask = (1 << state.distbits) - 1;
    top:
      do {
        if (bits < 15) {
          hold += input[_in++] << bits;
          bits += 8;
          hold += input[_in++] << bits;
          bits += 8;
        }
        here = lcode[hold & lmask];
        dolen:
          for (; ; ) {
            op = here >>> 24;
            hold >>>= op;
            bits -= op;
            op = here >>> 16 & 255;
            if (op === 0) {
              output[_out++] = here & 65535;
            } else if (op & 16) {
              len = here & 65535;
              op &= 15;
              if (op) {
                if (bits < op) {
                  hold += input[_in++] << bits;
                  bits += 8;
                }
                len += hold & (1 << op) - 1;
                hold >>>= op;
                bits -= op;
              }
              if (bits < 15) {
                hold += input[_in++] << bits;
                bits += 8;
                hold += input[_in++] << bits;
                bits += 8;
              }
              here = dcode[hold & dmask];
              dodist:
                for (; ; ) {
                  op = here >>> 24;
                  hold >>>= op;
                  bits -= op;
                  op = here >>> 16 & 255;
                  if (op & 16) {
                    dist = here & 65535;
                    op &= 15;
                    if (bits < op) {
                      hold += input[_in++] << bits;
                      bits += 8;
                      if (bits < op) {
                        hold += input[_in++] << bits;
                        bits += 8;
                      }
                    }
                    dist += hold & (1 << op) - 1;
                    if (dist > dmax) {
                      strm.msg = "invalid distance too far back";
                      state.mode = BAD$1;
                      break top;
                    }
                    hold >>>= op;
                    bits -= op;
                    op = _out - beg;
                    if (dist > op) {
                      op = dist - op;
                      if (op > whave) {
                        if (state.sane) {
                          strm.msg = "invalid distance too far back";
                          state.mode = BAD$1;
                          break top;
                        }
                      }
                      from = 0;
                      from_source = s_window;
                      if (wnext === 0) {
                        from += wsize - op;
                        if (op < len) {
                          len -= op;
                          do {
                            output[_out++] = s_window[from++];
                          } while (--op);
                          from = _out - dist;
                          from_source = output;
                        }
                      } else if (wnext < op) {
                        from += wsize + wnext - op;
                        op -= wnext;
                        if (op < len) {
                          len -= op;
                          do {
                            output[_out++] = s_window[from++];
                          } while (--op);
                          from = 0;
                          if (wnext < len) {
                            op = wnext;
                            len -= op;
                            do {
                              output[_out++] = s_window[from++];
                            } while (--op);
                            from = _out - dist;
                            from_source = output;
                          }
                        }
                      } else {
                        from += wnext - op;
                        if (op < len) {
                          len -= op;
                          do {
                            output[_out++] = s_window[from++];
                          } while (--op);
                          from = _out - dist;
                          from_source = output;
                        }
                      }
                      while (len > 2) {
                        output[_out++] = from_source[from++];
                        output[_out++] = from_source[from++];
                        output[_out++] = from_source[from++];
                        len -= 3;
                      }
                      if (len) {
                        output[_out++] = from_source[from++];
                        if (len > 1) {
                          output[_out++] = from_source[from++];
                        }
                      }
                    } else {
                      from = _out - dist;
                      do {
                        output[_out++] = output[from++];
                        output[_out++] = output[from++];
                        output[_out++] = output[from++];
                        len -= 3;
                      } while (len > 2);
                      if (len) {
                        output[_out++] = output[from++];
                        if (len > 1) {
                          output[_out++] = output[from++];
                        }
                      }
                    }
                  } else if ((op & 64) === 0) {
                    here = dcode[(here & 65535) + (hold & (1 << op) - 1)];
                    continue dodist;
                  } else {
                    strm.msg = "invalid distance code";
                    state.mode = BAD$1;
                    break top;
                  }
                  break;
                }
            } else if ((op & 64) === 0) {
              here = lcode[(here & 65535) + (hold & (1 << op) - 1)];
              continue dolen;
            } else if (op & 32) {
              state.mode = TYPE$1;
              break top;
            } else {
              strm.msg = "invalid literal/length code";
              state.mode = BAD$1;
              break top;
            }
            break;
          }
      } while (_in < last && _out < end);
    len = bits >> 3;
    _in -= len;
    bits -= len << 3;
    hold &= (1 << bits) - 1;
    strm.next_in = _in;
    strm.next_out = _out;
    strm.avail_in = _in < last ? 5 + (last - _in) : 5 - (_in - last);
    strm.avail_out = _out < end ? 257 + (end - _out) : 257 - (_out - end);
    state.hold = hold;
    state.bits = bits;
    return;
  };
  var MAXBITS = 15;
  var ENOUGH_LENS$1 = 852;
  var ENOUGH_DISTS$1 = 592;
  var CODES$1 = 0;
  var LENS$1 = 1;
  var DISTS$1 = 2;
  var lbase = new Uint16Array([
    /* Length codes 257..285 base */
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    13,
    15,
    17,
    19,
    23,
    27,
    31,
    35,
    43,
    51,
    59,
    67,
    83,
    99,
    115,
    131,
    163,
    195,
    227,
    258,
    0,
    0
  ]);
  var lext = new Uint8Array([
    /* Length codes 257..285 extra */
    16,
    16,
    16,
    16,
    16,
    16,
    16,
    16,
    17,
    17,
    17,
    17,
    18,
    18,
    18,
    18,
    19,
    19,
    19,
    19,
    20,
    20,
    20,
    20,
    21,
    21,
    21,
    21,
    16,
    72,
    78
  ]);
  var dbase = new Uint16Array([
    /* Distance codes 0..29 base */
    1,
    2,
    3,
    4,
    5,
    7,
    9,
    13,
    17,
    25,
    33,
    49,
    65,
    97,
    129,
    193,
    257,
    385,
    513,
    769,
    1025,
    1537,
    2049,
    3073,
    4097,
    6145,
    8193,
    12289,
    16385,
    24577,
    0,
    0
  ]);
  var dext = new Uint8Array([
    /* Distance codes 0..29 extra */
    16,
    16,
    16,
    16,
    17,
    17,
    18,
    18,
    19,
    19,
    20,
    20,
    21,
    21,
    22,
    22,
    23,
    23,
    24,
    24,
    25,
    25,
    26,
    26,
    27,
    27,
    28,
    28,
    29,
    29,
    64,
    64
  ]);
  var inflate_table = (type, lens, lens_index, codes, table, table_index, work, opts) => {
    const bits = opts.bits;
    let len = 0;
    let sym = 0;
    let min = 0, max = 0;
    let root = 0;
    let curr = 0;
    let drop = 0;
    let left = 0;
    let used = 0;
    let huff = 0;
    let incr;
    let fill;
    let low;
    let mask;
    let next;
    let base = null;
    let match;
    const count = new Uint16Array(MAXBITS + 1);
    const offs = new Uint16Array(MAXBITS + 1);
    let extra = null;
    let here_bits, here_op, here_val;
    for (len = 0; len <= MAXBITS; len++) {
      count[len] = 0;
    }
    for (sym = 0; sym < codes; sym++) {
      count[lens[lens_index + sym]]++;
    }
    root = bits;
    for (max = MAXBITS; max >= 1; max--) {
      if (count[max] !== 0) {
        break;
      }
    }
    if (root > max) {
      root = max;
    }
    if (max === 0) {
      table[table_index++] = 1 << 24 | 64 << 16 | 0;
      table[table_index++] = 1 << 24 | 64 << 16 | 0;
      opts.bits = 1;
      return 0;
    }
    for (min = 1; min < max; min++) {
      if (count[min] !== 0) {
        break;
      }
    }
    if (root < min) {
      root = min;
    }
    left = 1;
    for (len = 1; len <= MAXBITS; len++) {
      left <<= 1;
      left -= count[len];
      if (left < 0) {
        return -1;
      }
    }
    if (left > 0 && (type === CODES$1 || max !== 1)) {
      return -1;
    }
    offs[1] = 0;
    for (len = 1; len < MAXBITS; len++) {
      offs[len + 1] = offs[len] + count[len];
    }
    for (sym = 0; sym < codes; sym++) {
      if (lens[lens_index + sym] !== 0) {
        work[offs[lens[lens_index + sym]]++] = sym;
      }
    }
    if (type === CODES$1) {
      base = extra = work;
      match = 20;
    } else if (type === LENS$1) {
      base = lbase;
      extra = lext;
      match = 257;
    } else {
      base = dbase;
      extra = dext;
      match = 0;
    }
    huff = 0;
    sym = 0;
    len = min;
    next = table_index;
    curr = root;
    drop = 0;
    low = -1;
    used = 1 << root;
    mask = used - 1;
    if (type === LENS$1 && used > ENOUGH_LENS$1 || type === DISTS$1 && used > ENOUGH_DISTS$1) {
      return 1;
    }
    for (; ; ) {
      here_bits = len - drop;
      if (work[sym] + 1 < match) {
        here_op = 0;
        here_val = work[sym];
      } else if (work[sym] >= match) {
        here_op = extra[work[sym] - match];
        here_val = base[work[sym] - match];
      } else {
        here_op = 32 + 64;
        here_val = 0;
      }
      incr = 1 << len - drop;
      fill = 1 << curr;
      min = fill;
      do {
        fill -= incr;
        table[next + (huff >> drop) + fill] = here_bits << 24 | here_op << 16 | here_val | 0;
      } while (fill !== 0);
      incr = 1 << len - 1;
      while (huff & incr) {
        incr >>= 1;
      }
      if (incr !== 0) {
        huff &= incr - 1;
        huff += incr;
      } else {
        huff = 0;
      }
      sym++;
      if (--count[len] === 0) {
        if (len === max) {
          break;
        }
        len = lens[lens_index + work[sym]];
      }
      if (len > root && (huff & mask) !== low) {
        if (drop === 0) {
          drop = root;
        }
        next += min;
        curr = len - drop;
        left = 1 << curr;
        while (curr + drop < max) {
          left -= count[curr + drop];
          if (left <= 0) {
            break;
          }
          curr++;
          left <<= 1;
        }
        used += 1 << curr;
        if (type === LENS$1 && used > ENOUGH_LENS$1 || type === DISTS$1 && used > ENOUGH_DISTS$1) {
          return 1;
        }
        low = huff & mask;
        table[low] = root << 24 | curr << 16 | next - table_index | 0;
      }
    }
    if (huff !== 0) {
      table[next + huff] = len - drop << 24 | 64 << 16 | 0;
    }
    opts.bits = root;
    return 0;
  };
  var inftrees = inflate_table;
  var CODES = 0;
  var LENS = 1;
  var DISTS = 2;
  var {
    Z_FINISH: Z_FINISH$1,
    Z_BLOCK,
    Z_TREES,
    Z_OK: Z_OK$1,
    Z_STREAM_END: Z_STREAM_END$1,
    Z_NEED_DICT: Z_NEED_DICT$1,
    Z_STREAM_ERROR: Z_STREAM_ERROR$1,
    Z_DATA_ERROR: Z_DATA_ERROR$1,
    Z_MEM_ERROR: Z_MEM_ERROR$1,
    Z_BUF_ERROR,
    Z_DEFLATED
  } = constants$2;
  var HEAD = 16180;
  var FLAGS = 16181;
  var TIME = 16182;
  var OS = 16183;
  var EXLEN = 16184;
  var EXTRA = 16185;
  var NAME = 16186;
  var COMMENT = 16187;
  var HCRC = 16188;
  var DICTID = 16189;
  var DICT = 16190;
  var TYPE = 16191;
  var TYPEDO = 16192;
  var STORED = 16193;
  var COPY_ = 16194;
  var COPY = 16195;
  var TABLE = 16196;
  var LENLENS = 16197;
  var CODELENS = 16198;
  var LEN_ = 16199;
  var LEN = 16200;
  var LENEXT = 16201;
  var DIST = 16202;
  var DISTEXT = 16203;
  var MATCH = 16204;
  var LIT = 16205;
  var CHECK = 16206;
  var LENGTH = 16207;
  var DONE = 16208;
  var BAD = 16209;
  var MEM = 16210;
  var SYNC = 16211;
  var ENOUGH_LENS = 852;
  var ENOUGH_DISTS = 592;
  var MAX_WBITS = 15;
  var DEF_WBITS = MAX_WBITS;
  var zswap32 = (q) => {
    return (q >>> 24 & 255) + (q >>> 8 & 65280) + ((q & 65280) << 8) + ((q & 255) << 24);
  };
  function InflateState() {
    this.strm = null;
    this.mode = 0;
    this.last = false;
    this.wrap = 0;
    this.havedict = false;
    this.flags = 0;
    this.dmax = 0;
    this.check = 0;
    this.total = 0;
    this.head = null;
    this.wbits = 0;
    this.wsize = 0;
    this.whave = 0;
    this.wnext = 0;
    this.window = null;
    this.hold = 0;
    this.bits = 0;
    this.length = 0;
    this.offset = 0;
    this.extra = 0;
    this.lencode = null;
    this.distcode = null;
    this.lenbits = 0;
    this.distbits = 0;
    this.ncode = 0;
    this.nlen = 0;
    this.ndist = 0;
    this.have = 0;
    this.next = null;
    this.lens = new Uint16Array(320);
    this.work = new Uint16Array(288);
    this.lendyn = null;
    this.distdyn = null;
    this.sane = 0;
    this.back = 0;
    this.was = 0;
  }
  var inflateStateCheck = (strm) => {
    if (!strm) {
      return 1;
    }
    const state = strm.state;
    if (!state || state.strm !== strm || state.mode < HEAD || state.mode > SYNC) {
      return 1;
    }
    return 0;
  };
  var inflateResetKeep = (strm) => {
    if (inflateStateCheck(strm)) {
      return Z_STREAM_ERROR$1;
    }
    const state = strm.state;
    strm.total_in = strm.total_out = state.total = 0;
    strm.msg = "";
    if (state.wrap) {
      strm.adler = state.wrap & 1;
    }
    state.mode = HEAD;
    state.last = 0;
    state.havedict = 0;
    state.flags = -1;
    state.dmax = 32768;
    state.head = null;
    state.hold = 0;
    state.bits = 0;
    state.lencode = state.lendyn = new Int32Array(ENOUGH_LENS);
    state.distcode = state.distdyn = new Int32Array(ENOUGH_DISTS);
    state.sane = 1;
    state.back = -1;
    return Z_OK$1;
  };
  var inflateReset = (strm) => {
    if (inflateStateCheck(strm)) {
      return Z_STREAM_ERROR$1;
    }
    const state = strm.state;
    state.wsize = 0;
    state.whave = 0;
    state.wnext = 0;
    return inflateResetKeep(strm);
  };
  var inflateReset2 = (strm, windowBits) => {
    let wrap;
    if (inflateStateCheck(strm)) {
      return Z_STREAM_ERROR$1;
    }
    const state = strm.state;
    if (windowBits < 0) {
      wrap = 0;
      windowBits = -windowBits;
    } else {
      wrap = (windowBits >> 4) + 5;
      if (windowBits < 48) {
        windowBits &= 15;
      }
    }
    if (windowBits && (windowBits < 8 || windowBits > 15)) {
      return Z_STREAM_ERROR$1;
    }
    if (state.window !== null && state.wbits !== windowBits) {
      state.window = null;
    }
    state.wrap = wrap;
    state.wbits = windowBits;
    return inflateReset(strm);
  };
  var inflateInit2 = (strm, windowBits) => {
    if (!strm) {
      return Z_STREAM_ERROR$1;
    }
    const state = new InflateState();
    strm.state = state;
    state.strm = strm;
    state.window = null;
    state.mode = HEAD;
    const ret = inflateReset2(strm, windowBits);
    if (ret !== Z_OK$1) {
      strm.state = null;
    }
    return ret;
  };
  var inflateInit = (strm) => {
    return inflateInit2(strm, DEF_WBITS);
  };
  var virgin = true;
  var lenfix;
  var distfix;
  var fixedtables = (state) => {
    if (virgin) {
      lenfix = new Int32Array(512);
      distfix = new Int32Array(32);
      let sym = 0;
      while (sym < 144) {
        state.lens[sym++] = 8;
      }
      while (sym < 256) {
        state.lens[sym++] = 9;
      }
      while (sym < 280) {
        state.lens[sym++] = 7;
      }
      while (sym < 288) {
        state.lens[sym++] = 8;
      }
      inftrees(LENS, state.lens, 0, 288, lenfix, 0, state.work, { bits: 9 });
      sym = 0;
      while (sym < 32) {
        state.lens[sym++] = 5;
      }
      inftrees(DISTS, state.lens, 0, 32, distfix, 0, state.work, { bits: 5 });
      virgin = false;
    }
    state.lencode = lenfix;
    state.lenbits = 9;
    state.distcode = distfix;
    state.distbits = 5;
  };
  var updatewindow = (strm, src, end, copy) => {
    let dist;
    const state = strm.state;
    if (state.window === null) {
      state.wsize = 1 << state.wbits;
      state.wnext = 0;
      state.whave = 0;
      state.window = new Uint8Array(state.wsize);
    }
    if (copy >= state.wsize) {
      state.window.set(src.subarray(end - state.wsize, end), 0);
      state.wnext = 0;
      state.whave = state.wsize;
    } else {
      dist = state.wsize - state.wnext;
      if (dist > copy) {
        dist = copy;
      }
      state.window.set(src.subarray(end - copy, end - copy + dist), state.wnext);
      copy -= dist;
      if (copy) {
        state.window.set(src.subarray(end - copy, end), 0);
        state.wnext = copy;
        state.whave = state.wsize;
      } else {
        state.wnext += dist;
        if (state.wnext === state.wsize) {
          state.wnext = 0;
        }
        if (state.whave < state.wsize) {
          state.whave += dist;
        }
      }
    }
    return 0;
  };
  var inflate$2 = (strm, flush) => {
    let state;
    let input, output;
    let next;
    let put;
    let have, left;
    let hold;
    let bits;
    let _in, _out;
    let copy;
    let from;
    let from_source;
    let here = 0;
    let here_bits, here_op, here_val;
    let last_bits, last_op, last_val;
    let len;
    let ret;
    const hbuf = new Uint8Array(4);
    let opts;
    let n;
    const order = (
      /* permutation of code lengths */
      new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15])
    );
    if (inflateStateCheck(strm) || !strm.output || !strm.input && strm.avail_in !== 0) {
      return Z_STREAM_ERROR$1;
    }
    state = strm.state;
    if (state.mode === TYPE) {
      state.mode = TYPEDO;
    }
    put = strm.next_out;
    output = strm.output;
    left = strm.avail_out;
    next = strm.next_in;
    input = strm.input;
    have = strm.avail_in;
    hold = state.hold;
    bits = state.bits;
    _in = have;
    _out = left;
    ret = Z_OK$1;
    inf_leave:
      for (; ; ) {
        switch (state.mode) {
          case HEAD:
            if (state.wrap === 0) {
              state.mode = TYPEDO;
              break;
            }
            while (bits < 16) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if (state.wrap & 2 && hold === 35615) {
              if (state.wbits === 0) {
                state.wbits = 15;
              }
              state.check = 0;
              hbuf[0] = hold & 255;
              hbuf[1] = hold >>> 8 & 255;
              state.check = crc32_1(state.check, hbuf, 2, 0);
              hold = 0;
              bits = 0;
              state.mode = FLAGS;
              break;
            }
            if (state.head) {
              state.head.done = false;
            }
            if (!(state.wrap & 1) || /* check if zlib header allowed */
            (((hold & 255) << 8) + (hold >> 8)) % 31) {
              strm.msg = "incorrect header check";
              state.mode = BAD;
              break;
            }
            if ((hold & 15) !== Z_DEFLATED) {
              strm.msg = "unknown compression method";
              state.mode = BAD;
              break;
            }
            hold >>>= 4;
            bits -= 4;
            len = (hold & 15) + 8;
            if (state.wbits === 0) {
              state.wbits = len;
            }
            if (len > 15 || len > state.wbits) {
              strm.msg = "invalid window size";
              state.mode = BAD;
              break;
            }
            state.dmax = 1 << state.wbits;
            state.flags = 0;
            strm.adler = state.check = 1;
            state.mode = hold & 512 ? DICTID : TYPE;
            hold = 0;
            bits = 0;
            break;
          case FLAGS:
            while (bits < 16) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            state.flags = hold;
            if ((state.flags & 255) !== Z_DEFLATED) {
              strm.msg = "unknown compression method";
              state.mode = BAD;
              break;
            }
            if (state.flags & 57344) {
              strm.msg = "unknown header flags set";
              state.mode = BAD;
              break;
            }
            if (state.head) {
              state.head.text = hold >> 8 & 1;
            }
            if (state.flags & 512 && state.wrap & 4) {
              hbuf[0] = hold & 255;
              hbuf[1] = hold >>> 8 & 255;
              state.check = crc32_1(state.check, hbuf, 2, 0);
            }
            hold = 0;
            bits = 0;
            state.mode = TIME;
          case TIME:
            while (bits < 32) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if (state.head) {
              state.head.time = hold;
            }
            if (state.flags & 512 && state.wrap & 4) {
              hbuf[0] = hold & 255;
              hbuf[1] = hold >>> 8 & 255;
              hbuf[2] = hold >>> 16 & 255;
              hbuf[3] = hold >>> 24 & 255;
              state.check = crc32_1(state.check, hbuf, 4, 0);
            }
            hold = 0;
            bits = 0;
            state.mode = OS;
          case OS:
            while (bits < 16) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if (state.head) {
              state.head.xflags = hold & 255;
              state.head.os = hold >> 8;
            }
            if (state.flags & 512 && state.wrap & 4) {
              hbuf[0] = hold & 255;
              hbuf[1] = hold >>> 8 & 255;
              state.check = crc32_1(state.check, hbuf, 2, 0);
            }
            hold = 0;
            bits = 0;
            state.mode = EXLEN;
          case EXLEN:
            if (state.flags & 1024) {
              while (bits < 16) {
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              state.length = hold;
              if (state.head) {
                state.head.extra_len = hold;
              }
              if (state.flags & 512 && state.wrap & 4) {
                hbuf[0] = hold & 255;
                hbuf[1] = hold >>> 8 & 255;
                state.check = crc32_1(state.check, hbuf, 2, 0);
              }
              hold = 0;
              bits = 0;
            } else if (state.head) {
              state.head.extra = null;
            }
            state.mode = EXTRA;
          case EXTRA:
            if (state.flags & 1024) {
              copy = state.length;
              if (copy > have) {
                copy = have;
              }
              if (copy) {
                if (state.head) {
                  len = state.head.extra_len - state.length;
                  if (!state.head.extra) {
                    state.head.extra = new Uint8Array(state.head.extra_len);
                  }
                  state.head.extra.set(
                    input.subarray(
                      next,
                      // extra field is limited to 65536 bytes
                      // - no need for additional size check
                      next + copy
                    ),
                    /*len + copy > state.head.extra_max - len ? state.head.extra_max : copy,*/
                    len
                  );
                }
                if (state.flags & 512 && state.wrap & 4) {
                  state.check = crc32_1(state.check, input, copy, next);
                }
                have -= copy;
                next += copy;
                state.length -= copy;
              }
              if (state.length) {
                break inf_leave;
              }
            }
            state.length = 0;
            state.mode = NAME;
          case NAME:
            if (state.flags & 2048) {
              if (have === 0) {
                break inf_leave;
              }
              copy = 0;
              do {
                len = input[next + copy++];
                if (state.head && len && state.length < 65536) {
                  state.head.name += String.fromCharCode(len);
                }
              } while (len && copy < have);
              if (state.flags & 512 && state.wrap & 4) {
                state.check = crc32_1(state.check, input, copy, next);
              }
              have -= copy;
              next += copy;
              if (len) {
                break inf_leave;
              }
            } else if (state.head) {
              state.head.name = null;
            }
            state.length = 0;
            state.mode = COMMENT;
          case COMMENT:
            if (state.flags & 4096) {
              if (have === 0) {
                break inf_leave;
              }
              copy = 0;
              do {
                len = input[next + copy++];
                if (state.head && len && state.length < 65536) {
                  state.head.comment += String.fromCharCode(len);
                }
              } while (len && copy < have);
              if (state.flags & 512 && state.wrap & 4) {
                state.check = crc32_1(state.check, input, copy, next);
              }
              have -= copy;
              next += copy;
              if (len) {
                break inf_leave;
              }
            } else if (state.head) {
              state.head.comment = null;
            }
            state.mode = HCRC;
          case HCRC:
            if (state.flags & 512) {
              while (bits < 16) {
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              if (state.wrap & 4 && hold !== (state.check & 65535)) {
                strm.msg = "header crc mismatch";
                state.mode = BAD;
                break;
              }
              hold = 0;
              bits = 0;
            }
            if (state.head) {
              state.head.hcrc = state.flags >> 9 & 1;
              state.head.done = true;
            }
            strm.adler = state.check = 0;
            state.mode = TYPE;
            break;
          case DICTID:
            while (bits < 32) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            strm.adler = state.check = zswap32(hold);
            hold = 0;
            bits = 0;
            state.mode = DICT;
          case DICT:
            if (state.havedict === 0) {
              strm.next_out = put;
              strm.avail_out = left;
              strm.next_in = next;
              strm.avail_in = have;
              state.hold = hold;
              state.bits = bits;
              return Z_NEED_DICT$1;
            }
            strm.adler = state.check = 1;
            state.mode = TYPE;
          case TYPE:
            if (flush === Z_BLOCK || flush === Z_TREES) {
              break inf_leave;
            }
          case TYPEDO:
            if (state.last) {
              hold >>>= bits & 7;
              bits -= bits & 7;
              state.mode = CHECK;
              break;
            }
            while (bits < 3) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            state.last = hold & 1;
            hold >>>= 1;
            bits -= 1;
            switch (hold & 3) {
              case 0:
                state.mode = STORED;
                break;
              case 1:
                fixedtables(state);
                state.mode = LEN_;
                if (flush === Z_TREES) {
                  hold >>>= 2;
                  bits -= 2;
                  break inf_leave;
                }
                break;
              case 2:
                state.mode = TABLE;
                break;
              case 3:
                strm.msg = "invalid block type";
                state.mode = BAD;
            }
            hold >>>= 2;
            bits -= 2;
            break;
          case STORED:
            hold >>>= bits & 7;
            bits -= bits & 7;
            while (bits < 32) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if ((hold & 65535) !== (hold >>> 16 ^ 65535)) {
              strm.msg = "invalid stored block lengths";
              state.mode = BAD;
              break;
            }
            state.length = hold & 65535;
            hold = 0;
            bits = 0;
            state.mode = COPY_;
            if (flush === Z_TREES) {
              break inf_leave;
            }
          case COPY_:
            state.mode = COPY;
          case COPY:
            copy = state.length;
            if (copy) {
              if (copy > have) {
                copy = have;
              }
              if (copy > left) {
                copy = left;
              }
              if (copy === 0) {
                break inf_leave;
              }
              output.set(input.subarray(next, next + copy), put);
              have -= copy;
              next += copy;
              left -= copy;
              put += copy;
              state.length -= copy;
              break;
            }
            state.mode = TYPE;
            break;
          case TABLE:
            while (bits < 14) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            state.nlen = (hold & 31) + 257;
            hold >>>= 5;
            bits -= 5;
            state.ndist = (hold & 31) + 1;
            hold >>>= 5;
            bits -= 5;
            state.ncode = (hold & 15) + 4;
            hold >>>= 4;
            bits -= 4;
            if (state.nlen > 286 || state.ndist > 30) {
              strm.msg = "too many length or distance symbols";
              state.mode = BAD;
              break;
            }
            state.have = 0;
            state.mode = LENLENS;
          case LENLENS:
            while (state.have < state.ncode) {
              while (bits < 3) {
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              state.lens[order[state.have++]] = hold & 7;
              hold >>>= 3;
              bits -= 3;
            }
            while (state.have < 19) {
              state.lens[order[state.have++]] = 0;
            }
            state.lencode = state.lendyn;
            state.lenbits = 7;
            opts = { bits: state.lenbits };
            ret = inftrees(CODES, state.lens, 0, 19, state.lencode, 0, state.work, opts);
            state.lenbits = opts.bits;
            if (ret) {
              strm.msg = "invalid code lengths set";
              state.mode = BAD;
              break;
            }
            state.have = 0;
            state.mode = CODELENS;
          case CODELENS:
            while (state.have < state.nlen + state.ndist) {
              for (; ; ) {
                here = state.lencode[hold & (1 << state.lenbits) - 1];
                here_bits = here >>> 24;
                here_op = here >>> 16 & 255;
                here_val = here & 65535;
                if (here_bits <= bits) {
                  break;
                }
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              if (here_val < 16) {
                hold >>>= here_bits;
                bits -= here_bits;
                state.lens[state.have++] = here_val;
              } else {
                if (here_val === 16) {
                  n = here_bits + 2;
                  while (bits < n) {
                    if (have === 0) {
                      break inf_leave;
                    }
                    have--;
                    hold += input[next++] << bits;
                    bits += 8;
                  }
                  hold >>>= here_bits;
                  bits -= here_bits;
                  if (state.have === 0) {
                    strm.msg = "invalid bit length repeat";
                    state.mode = BAD;
                    break;
                  }
                  len = state.lens[state.have - 1];
                  copy = 3 + (hold & 3);
                  hold >>>= 2;
                  bits -= 2;
                } else if (here_val === 17) {
                  n = here_bits + 3;
                  while (bits < n) {
                    if (have === 0) {
                      break inf_leave;
                    }
                    have--;
                    hold += input[next++] << bits;
                    bits += 8;
                  }
                  hold >>>= here_bits;
                  bits -= here_bits;
                  len = 0;
                  copy = 3 + (hold & 7);
                  hold >>>= 3;
                  bits -= 3;
                } else {
                  n = here_bits + 7;
                  while (bits < n) {
                    if (have === 0) {
                      break inf_leave;
                    }
                    have--;
                    hold += input[next++] << bits;
                    bits += 8;
                  }
                  hold >>>= here_bits;
                  bits -= here_bits;
                  len = 0;
                  copy = 11 + (hold & 127);
                  hold >>>= 7;
                  bits -= 7;
                }
                if (state.have + copy > state.nlen + state.ndist) {
                  strm.msg = "invalid bit length repeat";
                  state.mode = BAD;
                  break;
                }
                while (copy--) {
                  state.lens[state.have++] = len;
                }
              }
            }
            if (state.mode === BAD) {
              break;
            }
            if (state.lens[256] === 0) {
              strm.msg = "invalid code -- missing end-of-block";
              state.mode = BAD;
              break;
            }
            state.lenbits = 9;
            opts = { bits: state.lenbits };
            ret = inftrees(LENS, state.lens, 0, state.nlen, state.lencode, 0, state.work, opts);
            state.lenbits = opts.bits;
            if (ret) {
              strm.msg = "invalid literal/lengths set";
              state.mode = BAD;
              break;
            }
            state.distbits = 6;
            state.distcode = state.distdyn;
            opts = { bits: state.distbits };
            ret = inftrees(DISTS, state.lens, state.nlen, state.ndist, state.distcode, 0, state.work, opts);
            state.distbits = opts.bits;
            if (ret) {
              strm.msg = "invalid distances set";
              state.mode = BAD;
              break;
            }
            state.mode = LEN_;
            if (flush === Z_TREES) {
              break inf_leave;
            }
          case LEN_:
            state.mode = LEN;
          case LEN:
            if (have >= 6 && left >= 258) {
              strm.next_out = put;
              strm.avail_out = left;
              strm.next_in = next;
              strm.avail_in = have;
              state.hold = hold;
              state.bits = bits;
              inffast(strm, _out);
              put = strm.next_out;
              output = strm.output;
              left = strm.avail_out;
              next = strm.next_in;
              input = strm.input;
              have = strm.avail_in;
              hold = state.hold;
              bits = state.bits;
              if (state.mode === TYPE) {
                state.back = -1;
              }
              break;
            }
            state.back = 0;
            for (; ; ) {
              here = state.lencode[hold & (1 << state.lenbits) - 1];
              here_bits = here >>> 24;
              here_op = here >>> 16 & 255;
              here_val = here & 65535;
              if (here_bits <= bits) {
                break;
              }
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if (here_op && (here_op & 240) === 0) {
              last_bits = here_bits;
              last_op = here_op;
              last_val = here_val;
              for (; ; ) {
                here = state.lencode[last_val + ((hold & (1 << last_bits + last_op) - 1) >> last_bits)];
                here_bits = here >>> 24;
                here_op = here >>> 16 & 255;
                here_val = here & 65535;
                if (last_bits + here_bits <= bits) {
                  break;
                }
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              hold >>>= last_bits;
              bits -= last_bits;
              state.back += last_bits;
            }
            hold >>>= here_bits;
            bits -= here_bits;
            state.back += here_bits;
            state.length = here_val;
            if (here_op === 0) {
              state.mode = LIT;
              break;
            }
            if (here_op & 32) {
              state.back = -1;
              state.mode = TYPE;
              break;
            }
            if (here_op & 64) {
              strm.msg = "invalid literal/length code";
              state.mode = BAD;
              break;
            }
            state.extra = here_op & 15;
            state.mode = LENEXT;
          case LENEXT:
            if (state.extra) {
              n = state.extra;
              while (bits < n) {
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              state.length += hold & (1 << state.extra) - 1;
              hold >>>= state.extra;
              bits -= state.extra;
              state.back += state.extra;
            }
            state.was = state.length;
            state.mode = DIST;
          case DIST:
            for (; ; ) {
              here = state.distcode[hold & (1 << state.distbits) - 1];
              here_bits = here >>> 24;
              here_op = here >>> 16 & 255;
              here_val = here & 65535;
              if (here_bits <= bits) {
                break;
              }
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if ((here_op & 240) === 0) {
              last_bits = here_bits;
              last_op = here_op;
              last_val = here_val;
              for (; ; ) {
                here = state.distcode[last_val + ((hold & (1 << last_bits + last_op) - 1) >> last_bits)];
                here_bits = here >>> 24;
                here_op = here >>> 16 & 255;
                here_val = here & 65535;
                if (last_bits + here_bits <= bits) {
                  break;
                }
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              hold >>>= last_bits;
              bits -= last_bits;
              state.back += last_bits;
            }
            hold >>>= here_bits;
            bits -= here_bits;
            state.back += here_bits;
            if (here_op & 64) {
              strm.msg = "invalid distance code";
              state.mode = BAD;
              break;
            }
            state.offset = here_val;
            state.extra = here_op & 15;
            state.mode = DISTEXT;
          case DISTEXT:
            if (state.extra) {
              n = state.extra;
              while (bits < n) {
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              state.offset += hold & (1 << state.extra) - 1;
              hold >>>= state.extra;
              bits -= state.extra;
              state.back += state.extra;
            }
            if (state.offset > state.dmax) {
              strm.msg = "invalid distance too far back";
              state.mode = BAD;
              break;
            }
            state.mode = MATCH;
          case MATCH:
            if (left === 0) {
              break inf_leave;
            }
            copy = _out - left;
            if (state.offset > copy) {
              copy = state.offset - copy;
              if (copy > state.whave) {
                if (state.sane) {
                  strm.msg = "invalid distance too far back";
                  state.mode = BAD;
                  break;
                }
              }
              if (copy > state.wnext) {
                copy -= state.wnext;
                from = state.wsize - copy;
              } else {
                from = state.wnext - copy;
              }
              if (copy > state.length) {
                copy = state.length;
              }
              from_source = state.window;
            } else {
              from_source = output;
              from = put - state.offset;
              copy = state.length;
            }
            if (copy > left) {
              copy = left;
            }
            left -= copy;
            state.length -= copy;
            do {
              output[put++] = from_source[from++];
            } while (--copy);
            if (state.length === 0) {
              state.mode = LEN;
            }
            break;
          case LIT:
            if (left === 0) {
              break inf_leave;
            }
            output[put++] = state.length;
            left--;
            state.mode = LEN;
            break;
          case CHECK:
            if (state.wrap) {
              while (bits < 32) {
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold |= input[next++] << bits;
                bits += 8;
              }
              _out -= left;
              strm.total_out += _out;
              state.total += _out;
              if (state.wrap & 4 && _out) {
                strm.adler = state.check = /*UPDATE_CHECK(state.check, put - _out, _out);*/
                state.flags ? crc32_1(state.check, output, _out, put - _out) : adler32_1(state.check, output, _out, put - _out);
              }
              _out = left;
              if (state.wrap & 4 && (state.flags ? hold : zswap32(hold)) !== state.check) {
                strm.msg = "incorrect data check";
                state.mode = BAD;
                break;
              }
              hold = 0;
              bits = 0;
            }
            state.mode = LENGTH;
          case LENGTH:
            if (state.wrap && state.flags) {
              while (bits < 32) {
                if (have === 0) {
                  break inf_leave;
                }
                have--;
                hold += input[next++] << bits;
                bits += 8;
              }
              if (state.wrap & 4 && hold !== (state.total & 4294967295)) {
                strm.msg = "incorrect length check";
                state.mode = BAD;
                break;
              }
              hold = 0;
              bits = 0;
            }
            state.mode = DONE;
          case DONE:
            ret = Z_STREAM_END$1;
            break inf_leave;
          case BAD:
            ret = Z_DATA_ERROR$1;
            break inf_leave;
          case MEM:
            return Z_MEM_ERROR$1;
          case SYNC:
          default:
            return Z_STREAM_ERROR$1;
        }
      }
    strm.next_out = put;
    strm.avail_out = left;
    strm.next_in = next;
    strm.avail_in = have;
    state.hold = hold;
    state.bits = bits;
    if (state.wsize || _out !== strm.avail_out && state.mode < BAD && (state.mode < CHECK || flush !== Z_FINISH$1)) {
      if (updatewindow(strm, strm.output, strm.next_out, _out - strm.avail_out)) ;
    }
    _in -= strm.avail_in;
    _out -= strm.avail_out;
    strm.total_in += _in;
    strm.total_out += _out;
    state.total += _out;
    if (state.wrap & 4 && _out) {
      strm.adler = state.check = /*UPDATE_CHECK(state.check, strm.next_out - _out, _out);*/
      state.flags ? crc32_1(state.check, output, _out, strm.next_out - _out) : adler32_1(state.check, output, _out, strm.next_out - _out);
    }
    strm.data_type = state.bits + (state.last ? 64 : 0) + (state.mode === TYPE ? 128 : 0) + (state.mode === LEN_ || state.mode === COPY_ ? 256 : 0);
    if ((_in === 0 && _out === 0 || flush === Z_FINISH$1) && ret === Z_OK$1) {
      ret = Z_BUF_ERROR;
    }
    return ret;
  };
  var inflateEnd = (strm) => {
    if (inflateStateCheck(strm)) {
      return Z_STREAM_ERROR$1;
    }
    let state = strm.state;
    if (state.window) {
      state.window = null;
    }
    strm.state = null;
    return Z_OK$1;
  };
  var inflateGetHeader = (strm, head) => {
    if (inflateStateCheck(strm)) {
      return Z_STREAM_ERROR$1;
    }
    const state = strm.state;
    if ((state.wrap & 2) === 0) {
      return Z_STREAM_ERROR$1;
    }
    state.head = head;
    head.done = false;
    return Z_OK$1;
  };
  var inflateSetDictionary = (strm, dictionary) => {
    const dictLength = dictionary.length;
    let state;
    let dictid;
    let ret;
    if (inflateStateCheck(strm)) {
      return Z_STREAM_ERROR$1;
    }
    state = strm.state;
    if (state.wrap !== 0 && state.mode !== DICT) {
      return Z_STREAM_ERROR$1;
    }
    if (state.mode === DICT) {
      dictid = 1;
      dictid = adler32_1(dictid, dictionary, dictLength, 0);
      if (dictid !== state.check) {
        return Z_DATA_ERROR$1;
      }
    }
    ret = updatewindow(strm, dictionary, dictLength, dictLength);
    if (ret) {
      state.mode = MEM;
      return Z_MEM_ERROR$1;
    }
    state.havedict = 1;
    return Z_OK$1;
  };
  var inflateReset_1 = inflateReset;
  var inflateReset2_1 = inflateReset2;
  var inflateResetKeep_1 = inflateResetKeep;
  var inflateInit_1 = inflateInit;
  var inflateInit2_1 = inflateInit2;
  var inflate_2$1 = inflate$2;
  var inflateEnd_1 = inflateEnd;
  var inflateGetHeader_1 = inflateGetHeader;
  var inflateSetDictionary_1 = inflateSetDictionary;
  var inflateInfo = "pako inflate (from Nodeca project)";
  var inflate_1$2 = {
    inflateReset: inflateReset_1,
    inflateReset2: inflateReset2_1,
    inflateResetKeep: inflateResetKeep_1,
    inflateInit: inflateInit_1,
    inflateInit2: inflateInit2_1,
    inflate: inflate_2$1,
    inflateEnd: inflateEnd_1,
    inflateGetHeader: inflateGetHeader_1,
    inflateSetDictionary: inflateSetDictionary_1,
    inflateInfo
  };
  function GZheader() {
    this.text = 0;
    this.time = 0;
    this.xflags = 0;
    this.os = 0;
    this.extra = null;
    this.extra_len = 0;
    this.name = "";
    this.comment = "";
    this.hcrc = 0;
    this.done = false;
  }
  var gzheader = GZheader;
  var toString = Object.prototype.toString;
  var {
    Z_NO_FLUSH,
    Z_FINISH,
    Z_OK,
    Z_STREAM_END,
    Z_NEED_DICT,
    Z_STREAM_ERROR,
    Z_DATA_ERROR,
    Z_MEM_ERROR
  } = constants$2;
  function Inflate$1(options) {
    this.options = common.assign({
      chunkSize: 1024 * 64,
      windowBits: 15,
      to: ""
    }, options || {});
    const opt = this.options;
    if (opt.raw && opt.windowBits >= 0 && opt.windowBits < 16) {
      opt.windowBits = -opt.windowBits;
      if (opt.windowBits === 0) {
        opt.windowBits = -15;
      }
    }
    if (opt.windowBits >= 0 && opt.windowBits < 16 && !(options && options.windowBits)) {
      opt.windowBits += 32;
    }
    if (opt.windowBits > 15 && opt.windowBits < 48) {
      if ((opt.windowBits & 15) === 0) {
        opt.windowBits |= 15;
      }
    }
    this.err = 0;
    this.msg = "";
    this.ended = false;
    this.chunks = [];
    this.strm = new zstream();
    this.strm.avail_out = 0;
    let status = inflate_1$2.inflateInit2(
      this.strm,
      opt.windowBits
    );
    if (status !== Z_OK) {
      throw new Error(messages[status]);
    }
    this.header = new gzheader();
    inflate_1$2.inflateGetHeader(this.strm, this.header);
    if (opt.dictionary) {
      if (typeof opt.dictionary === "string") {
        opt.dictionary = strings.string2buf(opt.dictionary);
      } else if (toString.call(opt.dictionary) === "[object ArrayBuffer]") {
        opt.dictionary = new Uint8Array(opt.dictionary);
      }
      if (opt.raw) {
        status = inflate_1$2.inflateSetDictionary(this.strm, opt.dictionary);
        if (status !== Z_OK) {
          throw new Error(messages[status]);
        }
      }
    }
  }
  Inflate$1.prototype.push = function(data, flush_mode) {
    const strm = this.strm;
    const chunkSize = this.options.chunkSize;
    const dictionary = this.options.dictionary;
    let status, _flush_mode, last_avail_out;
    if (this.ended) return false;
    if (flush_mode === ~~flush_mode) _flush_mode = flush_mode;
    else _flush_mode = flush_mode === true ? Z_FINISH : Z_NO_FLUSH;
    if (toString.call(data) === "[object ArrayBuffer]") {
      strm.input = new Uint8Array(data);
    } else {
      strm.input = data;
    }
    strm.next_in = 0;
    strm.avail_in = strm.input.length;
    for (; ; ) {
      if (strm.avail_out === 0) {
        strm.output = new Uint8Array(chunkSize);
        strm.next_out = 0;
        strm.avail_out = chunkSize;
      }
      status = inflate_1$2.inflate(strm, _flush_mode);
      if (status === Z_NEED_DICT && dictionary) {
        status = inflate_1$2.inflateSetDictionary(strm, dictionary);
        if (status === Z_OK) {
          status = inflate_1$2.inflate(strm, _flush_mode);
        } else if (status === Z_DATA_ERROR) {
          status = Z_NEED_DICT;
        }
      }
      while (strm.avail_in > 0 && status === Z_STREAM_END && strm.state.wrap > 0 && data[strm.next_in] !== 0) {
        inflate_1$2.inflateReset(strm);
        status = inflate_1$2.inflate(strm, _flush_mode);
      }
      switch (status) {
        case Z_STREAM_ERROR:
        case Z_DATA_ERROR:
        case Z_NEED_DICT:
        case Z_MEM_ERROR:
          this.onEnd(status);
          this.ended = true;
          return false;
      }
      last_avail_out = strm.avail_out;
      if (strm.next_out) {
        if (strm.avail_out === 0 || status === Z_STREAM_END) {
          if (this.options.to === "string") {
            let next_out_utf8 = strings.utf8border(strm.output, strm.next_out);
            let tail = strm.next_out - next_out_utf8;
            let utf8str = strings.buf2string(strm.output, next_out_utf8);
            strm.next_out = tail;
            strm.avail_out = chunkSize - tail;
            if (tail) strm.output.set(strm.output.subarray(next_out_utf8, next_out_utf8 + tail), 0);
            this.onData(utf8str);
          } else {
            this.onData(strm.output.length === strm.next_out ? strm.output : strm.output.subarray(0, strm.next_out));
          }
        }
      }
      if (status === Z_OK && last_avail_out === 0) continue;
      if (status === Z_STREAM_END) {
        status = inflate_1$2.inflateEnd(this.strm);
        this.onEnd(status);
        this.ended = true;
        return true;
      }
      if (strm.avail_in === 0) break;
    }
    return true;
  };
  Inflate$1.prototype.onData = function(chunk) {
    this.chunks.push(chunk);
  };
  Inflate$1.prototype.onEnd = function(status) {
    if (status === Z_OK) {
      if (this.options.to === "string") {
        this.result = this.chunks.join("");
      } else {
        this.result = common.flattenChunks(this.chunks);
      }
    }
    this.chunks = [];
    this.err = status;
    this.msg = this.strm.msg;
  };
  function inflate$1(input, options) {
    const inflator = new Inflate$1(options);
    inflator.push(input);
    if (inflator.err) throw inflator.msg || messages[inflator.err];
    return inflator.result;
  }
  function inflateRaw$1(input, options) {
    options = options || {};
    options.raw = true;
    return inflate$1(input, options);
  }
  var Inflate_1$1 = Inflate$1;
  var inflate_2 = inflate$1;
  var inflateRaw_1$1 = inflateRaw$1;
  var ungzip$1 = inflate$1;
  var constants = constants$2;
  var inflate_1$1 = {
    Inflate: Inflate_1$1,
    inflate: inflate_2,
    inflateRaw: inflateRaw_1$1,
    ungzip: ungzip$1,
    constants
  };
  var { Deflate, deflate, deflateRaw, gzip } = deflate_1$1;
  var { Inflate, inflate, inflateRaw, ungzip } = inflate_1$1;
  var deflate_1 = deflate;
  var inflate_1 = inflate;

  // src/features/png-compression.ts
  function compressPng(bytes, level) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunks = [];
    let first = -1;
    let end = 0;
    let length = 0;
    for (let pos = 8; pos < bytes.length; ) {
      const size = view.getUint32(pos);
      const next = pos + size + 12;
      if (next > bytes.length) throw new Error("PNG 数据不完整");
      if (view.getUint32(pos + 4) === 1229209940) {
        if (first < 0) first = pos;
        chunks.push(bytes.subarray(pos + 8, next - 4));
        length += size;
        end = next;
      }
      pos = next;
    }
    if (first < 0) throw new Error("PNG 缺少 IDAT");
    const stream = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      stream.set(chunk, offset);
      offset += chunk.length;
    }
    const data = deflate_1(inflate_1(stream), { level });
    const out = new Uint8Array(first + 12 + data.length + bytes.length - end);
    out.set(bytes.subarray(0, first));
    const header = new DataView(out.buffer);
    header.setUint32(first, data.length);
    header.setUint32(first + 4, 1229209940);
    out.set(data, first + 8);
    let crc = -1;
    for (const value of out.subarray(first + 4, first + 8 + data.length)) {
      crc ^= value;
      for (let bit = 0; bit < 8; bit++) crc = crc >>> 1 ^ (crc & 1 ? 3988292384 : 0);
    }
    header.setUint32(first + 8 + data.length, ~crc);
    out.set(bytes.subarray(end), first + 12 + data.length);
    return out;
  }

  // src/features/export-compress.ts
  var ILLEGAL_CHARS = /[\\:*?"<>|\x00-\x1f]/g;
  function cleanSegment(raw) {
    return raw.replace(ILLEGAL_CHARS, "").replace(/^[\s.]+|[\s.]+$/g, "").trim();
  }
  function splitName(name) {
    return String(name == null ? "" : name).replace(/／/g, "/").split("/").map(cleanSegment).filter(Boolean);
  }
  function buildExportPath(node) {
    const segs = [];
    const chain = [];
    let p = node.parent;
    while (p && p.type !== "PAGE" && p.type !== "DOCUMENT") {
      chain.unshift(p);
      p = p.parent;
    }
    for (const a of chain) segs.push(...splitName(a.name));
    segs.push(...splitName(node.name));
    if (!segs.length) segs.push("export");
    return segs;
  }
  async function exportNodes(nodes, settings, onEach) {
    const used = /* @__PURE__ */ new Set();
    const configs = Array.isArray(settings) ? settings : [settings];
    const failed = [];
    let ok = 0;
    for (const node of nodes) {
      const nodePath = buildExportPath(node).join("/");
      for (const cfg of configs) {
        let bytes;
        try {
          bytes = await node.exportAsync({
            // Figma exportAsync does not support WEBP; export PNG first and let the
            // UI canvas perform the requested WebP encoding.
            format: cfg.format === "WEBP" ? "PNG" : cfg.format,
            constraint: { type: "SCALE", value: cfg.scale }
          });
          if (cfg.format === "PNG" && cfg.pngLevel != null) bytes = compressPng(bytes, cfg.pngLevel);
        } catch (e) {
          console.warn("export failed:", node.name, e);
          failed.push(node.name + " (" + cfg.scale + "× " + cfg.format + ")");
          continue;
        }
        const base = nodePath + (configs.length > 1 && cfg.scale !== 1 ? "@" + cfg.scale + "x" : "");
        let path = base;
        let index = 2;
        while (used.has(path.toLowerCase() + "." + cfg.format)) path = base + "-" + index++;
        used.add(path.toLowerCase() + "." + cfg.format);
        onEach({ path, bytes }, cfg);
        ok++;
      }
    }
    return { ok, failed };
  }

  // src/features/skew.ts
  var RAD = Math.PI / 180;
  var DEG = 180 / Math.PI;
  var MAX_ANGLE = 60;
  var asSkewNode = (n) => n;
  var clampAngle = (v) => Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, v));
  function shearLinear(skewX, skewY) {
    const ta = Math.tan(skewX * RAD);
    const tb = Math.tan(skewY * RAD);
    const k0 = Math.hypot(1, tb) || 1;
    const k1 = Math.hypot(ta, 1) || 1;
    return [
      [1 / k0, ta / k1],
      [tb / k0, 1 / k1]
    ];
  }
  function rotLinear(rho) {
    const c = Math.cos(rho * RAD);
    const s = Math.sin(rho * RAD);
    return [
      [c, s],
      [-s, c]
    ];
  }
  function mul(a, b) {
    return [
      [a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1]],
      [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1]]
    ];
  }
  function analyseSkew(t) {
    const T1 = Math.atan2(t[0][1], t[1][1]) * DEG;
    const T0 = Math.atan2(t[1][0], t[0][0]) * DEG;
    if (Math.abs(T1) <= Math.abs(T0)) {
      return { skewX: 0, skewY: clampAngle(T1 + T0), rotation: T1 };
    }
    return { skewX: clampAngle(T1 + T0), skewY: 0, rotation: -T0 };
  }
  function collectLeaves(node, out) {
    const kids = node.children;
    if (node.type !== "GROUP" || !kids || !kids.length) {
      out.push(node);
      return;
    }
    for (const c of kids) collectLeaves(asSkewNode(c), out);
  }
  function refParent(node) {
    var _a;
    let p = node.parent;
    while (p && (p.type === "GROUP" || p.type === "BOOLEAN_OPERATION")) p = (_a = p.parent) != null ? _a : null;
    return p != null ? p : null;
  }
  function pickSkewTarget(node) {
    if (!node) return null;
    const leaves = [];
    collectLeaves(asSkewNode(node), leaves);
    for (const l of leaves) {
      if (l.relativeTransform) return l;
    }
    return null;
  }
  function applySkew(nodes, cfg) {
    const S = shearLinear(cfg.skewX, cfg.skewY);
    let applied = 0;
    let total = 0;
    if (!nodes.length) return { applied, total };
    const buckets = /* @__PURE__ */ new Map();
    for (const n of nodes) {
      const node = asSkewNode(n);
      const key2 = refParent(node);
      const arr = buckets.get(key2);
      if (arr) collectLeaves(node, arr);
      else {
        const fresh = [];
        collectLeaves(node, fresh);
        buckets.set(key2, fresh);
      }
    }
    for (const leaves of buckets.values()) {
      const items = leaves.map((node) => {
        const t = node.relativeTransform;
        const cx = node.width / 2;
        const cy = node.height / 2;
        const q = {
          x: t[0][0] * cx + t[0][1] * cy + t[0][2],
          y: t[1][0] * cx + t[1][1] * cy + t[1][2]
        };
        const rho = analyseSkew(t).rotation;
        return { node, L: mul(rotLinear(rho), S), q, cx, cy };
      });
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const it of items) {
        minX = Math.min(minX, it.q.x);
        maxX = Math.max(maxX, it.q.x);
        minY = Math.min(minY, it.q.y);
        maxY = Math.max(maxY, it.q.y);
      }
      const ax = (minX + maxX) / 2;
      const ay = (minY + maxY) / 2;
      for (const it of items) {
        total++;
        const dx = it.q.x - ax;
        const dy = it.q.y - ay;
        const nx = ax + S[0][0] * dx + S[0][1] * dy;
        const ny = ay + S[1][0] * dx + S[1][1] * dy;
        const tx = nx - (it.L[0][0] * it.cx + it.L[0][1] * it.cy);
        const ty = ny - (it.L[1][0] * it.cx + it.L[1][1] * it.cy);
        try {
          it.node.relativeTransform = [
            [it.L[0][0], it.L[0][1], tx],
            [it.L[1][0], it.L[1][1], ty]
          ];
          applied++;
        } catch {
        }
      }
    }
    return { applied, total };
  }

  // src/features/auto-kerning.ts
  function applyAutoKerning(node, pairedOuterValue = -45) {
    return applySpacingRules(node.characters, pairedOuterValue, (start, end, value) => {
      node.setRangeLetterSpacing(start, end, { unit: "PERCENT", value });
    });
  }
  function applySpacingRules(text, pairedOuterValue, set) {
    if (!text || text.length < 2) return { applied: 0, skipped: 0 };
    let applied = 0;
    let skipped = 0;
    const pairs = {
      "(": ")",
      "[": "]",
      "{": "}",
      "（": "）",
      "［": "］",
      "｛": "｝",
      "＜": "＞",
      "【": "】",
      "〔": "〕",
      "〖": "〗",
      "〘": "〙",
      "〚": "〛",
      "《": "》",
      "〈": "〉",
      "“": "”",
      "‘": "’",
      "「": "」",
      "『": "』",
      "﹁": "﹂",
      "﹃": "﹄",
      "﹙": "﹚",
      "﹛": "﹜",
      "﹝": "﹞"
    };
    const stack = [];
    const matched = [];
    for (let i = 0; i < text.length; i++) {
      if (pairs[text[i]]) stack.push({ ch: text[i], index: i });
      else {
        const at = stack.length - 1;
        if (at >= 0 && pairs[stack[at].ch] === text[i]) matched.push([stack.pop().index, i]);
      }
    }
    const pairedIndexes = /* @__PURE__ */ new Set();
    const excludedStandalone = /* @__PURE__ */ new Set(["#", "*", "¥", "·", "~", "%", "&", ".", "/", "\\", "-", "+"]);
    for (const [open, close] of matched) {
      pairedIndexes.add(open);
      pairedIndexes.add(close);
    }
    for (let i = 0; i < text.length; ) {
      const ch = String.fromCodePoint(text.codePointAt(i));
      const end = i + ch.length;
      if (end >= text.length) {
        skipped++;
        i = end;
        continue;
      }
      if (/\s/.test(ch)) {
        skipped++;
        i = end;
        continue;
      }
      const isSymbol2 = /[\p{P}\p{S}]/u.test(ch);
      if (!isSymbol2 || pairedIndexes.has(i) || excludedStandalone.has(ch)) {
        skipped++;
        i = end;
        continue;
      }
      set(i, end, -30);
      applied++;
      i = end;
    }
    for (const [open, close] of matched) {
      const value = /[\u3000-\u303F\uFF00-\uFFEF]/u.test(text[open]) && /[\u3000-\u303F\uFF00-\uFFEF]/u.test(text[close]) ? pairedOuterValue : 0;
      if (open > 0) {
        const prevStart = open > 1 && /[\uD800-\uDBFF]/.test(text[open - 2]) ? open - 2 : open - 1;
        set(prevStart, open, value);
        applied++;
      }
      const closeEnd = close + 1;
      if (closeEnd < text.length) {
        set(close, closeEnd, value);
        applied++;
      }
    }
    return { applied, skipped };
  }
  async function kernCenteredLine(frame, value) {
    const pieces = frame.children.filter((piece) => piece.type === "TEXT" && piece.visible);
    await Promise.all(pieces.flatMap((piece) => piece.getRangeAllFontNames(0, piece.characters.length)).map((font) => figma.loadFontAsync(font)));
    if (!pieces.length) return 0;
    const fitCentered = captureLineCenter(frame);
    const edits = /* @__PURE__ */ new Map();
    applySpacingRules(pieces.map((piece) => piece.characters).join(""), value, (start, end, value2) => {
      edits.set(start, { end, value: value2 });
    });
    let offset = 0;
    let shift = 0;
    for (const piece of pieces) {
      const width = piece.width;
      const previousGap = Number(piece.getPluginData("kerningBoundaryPx")) || 0;
      let gap = 0;
      for (let i = 0; i < piece.characters.length; i++) {
        const edit = edits.get(offset + i);
        if (!edit) continue;
        const end = edit.end - offset;
        if (end === piece.characters.length) {
          const size = piece.getRangeFontSize(i, end);
          if (typeof size === "number") gap = size * edit.value / 100;
          piece.setRangeLetterSpacing(i, end, { unit: "PIXELS", value: 0 });
        } else {
          piece.setRangeLetterSpacing(i, end, { unit: "PERCENT", value: edit.value });
        }
      }
      piece.x += shift;
      shift += piece.width - width + gap - previousGap;
      piece.setPluginData("kerningBoundaryPx", String(gap));
      offset += piece.characters.length;
    }
    fitCentered();
    return edits.size;
  }

  // src/shared/selection.ts
  function getSelectedNodes() {
    return Array.from(figma.currentPage.selection);
  }
  function getTextNodes(nodes) {
    const out = [];
    for (const n of nodes) {
      if (n.type === "TEXT") {
        out.push(n);
        continue;
      }
      if ("findAllWithCriteria" in n) {
        try {
          const inner = n.findAllWithCriteria({ types: ["TEXT"] });
          out.push(...inner);
        } catch {
        }
      }
    }
    return out.filter((node) => !(node.visible === false && node.getPluginData("visualCenterResult")));
  }
  function getStyleableNodes(nodes) {
    return nodes.filter((n) => "fills" in n);
  }

  // src/main.ts
  function collectColorSamples(nodes) {
    const out = [];
    const addPaints = (paints, label) => {
      var _a;
      for (const paint of paints || []) {
        if (paint.type === "SOLID") out.push({ ...paint.color, a: (_a = paint.opacity) != null ? _a : 1, blendMode: paint.blendMode, label });
        else if ("gradientStops" in paint) {
          paint.gradientStops.forEach((stop, index) => {
            var _a2;
            return out.push({ ...stop.color, a: (_a2 = stop.color.a) != null ? _a2 : 1, blendMode: paint.blendMode, label: `${label} 色标 ${index + 1}` });
          });
        }
      }
    };
    const visit = (node) => {
      var _a;
      const fills = "fills" in node ? node.fills : void 0;
      const strokes = "strokes" in node ? node.strokes : void 0;
      addPaints(fills !== figma.mixed ? fills : void 0, `${node.name} 填充`);
      addPaints(strokes !== figma.mixed ? strokes : void 0, `${node.name} 描边`);
      if ("effects" in node) for (const effect of node.effects) {
        if ("color" in effect) out.push({ ...effect.color, a: (_a = effect.color.a) != null ? _a : 1, blendMode: effect.blendMode, label: `${node.name} ${effect.type === "INNER_SHADOW" ? "内阴影" : "投影"}` });
      }
      if ("children" in node) for (const child of node.children) visit(child);
    };
    nodes.forEach(visit);
    const seen = /* @__PURE__ */ new Set();
    return out.filter((sample) => {
      const key2 = `${sample.r},${sample.g},${sample.b},${sample.a},${sample.blendMode || "NORMAL"}`;
      if (seen.has(key2)) return false;
      seen.add(key2);
      return true;
    }).slice(0, 32);
  }
  var PANEL_WIDTH = 400;
  figma.showUI(`<!DOCTYPE html>\r
<html lang="zh-CN" data-page-node-id="TgilifIuroSppXD6NQREbl">\r
<head data-page-node-id="i5mUrUQ5NNcpBhHuM8JRHn">\r
  <meta charset="utf-8" data-page-node-id="cpL4OxieSJBpsJFpymIODv" />\r
  <style>\r
    /* ============================================================\r
       设计语言：暖橙渐变 + 大圆角白卡 + 柔和橙调阴影\r
       参考：iPhone 风格信息卡片（橙红 CTA / 黑色胶囊选中 / 浅灰网格底）\r
       ============================================================ */\r
    :root {\r
      --o-1: #FF9161;          /* 橙 · 浅 */\r
      --o-2: #FF5A2B;          /* 橙 · 深（主色） */\r
      --o-soft: rgba(255, 90, 43, .16);\r
      --ink: #1A1A1A;\r
      --ink-2: #3D3A38;\r
      --ink-3: #8E8A87;\r
      --ink-4: #A8A29E;\r
      --bg: #F7F5F3;\r
      --fill: #F5F2F0;\r
      --line: #F0EAE6;\r
      --card: #FFFFFF;\r
      --r-card: 20px;\r
      --r-input: 12px;\r
    }\r
\r
    * { box-sizing: border-box; }\r
\r
    html, body { height: 100%; }\r
\r
    body {\r
      margin: 0;\r
      padding: 0 0 22px;\r
      width: 100%;\r
      min-height: 100%;\r
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;\r
      font-size: 13px;\r
      color: var(--ink);\r
      -webkit-font-smoothing: antialiased;\r
      background-color: var(--bg);\r
      background-image:\r
        linear-gradient(rgba(0, 0, 0, .035) 1px, transparent 1px),\r
        linear-gradient(90deg, rgba(0, 0, 0, .035) 1px, transparent 1px);\r
      background-size: 26px 26px;\r
      overflow-x: hidden;\r
    }\r
\r
    /* 顶部暖橙光晕 */\r
    body::before {\r
      content: "";\r
      position: fixed;\r
      top: -110px; left: 50%;\r
      transform: translateX(-50%);\r
      width: 360px; height: 210px;\r
      border-radius: 50%;\r
      background: radial-gradient(closest-side, rgba(255, 138, 91, .40), rgba(255, 138, 91, 0) 100%);\r
      pointer-events: none;\r
      z-index: 0;\r
    }\r
\r
    ::-webkit-scrollbar { width: 8px; }\r
    ::-webkit-scrollbar-track { background: transparent; }\r
    ::-webkit-scrollbar-thumb { background: #E3DDD8; border-radius: 4px; }\r
    ::-webkit-scrollbar-thumb:hover { background: #D6CFC9; }\r
\r
    /* ---------- 顶部品牌栏 ---------- */\r
    .topbar {\r
      position: relative; z-index: 1;\r
      display: flex; align-items: center; justify-content: space-between;\r
      padding: 16px 16px 12px;\r
    }\r
    .brand { display: flex; align-items: center; gap: 9px; }\r
    .logo {\r
      width: 30px; height: 30px;\r
      border-radius: 10px;\r
      background: linear-gradient(135deg, var(--o-1), var(--o-2));\r
      box-shadow: 0 7px 15px -6px rgba(255, 90, 43, .70);\r
      display: grid; place-items: center;\r
      flex: none;\r
    }\r
    .brand-name { font-size: 14.5px; font-weight: 700; letter-spacing: .2px; }\r
    .chip-tag {\r
      font-size: 10.5px; font-weight: 700; letter-spacing: .4px;\r
      color: var(--o-2);\r
      background: rgba(255, 90, 43, .10);\r
      border: 1px solid rgba(255, 90, 43, .18);\r
      padding: 4px 9px; border-radius: 999px;\r
    }\r
\r
    /* ---------- 分段标签（黑色胶囊选中） ---------- */\r
    .seg {\r
      position: relative; z-index: 1;\r
      display: flex; gap: 4px;\r
      margin: 0 14px 12px;\r
      padding: 4px;\r
      background: var(--card);\r
      border: 1px solid var(--line);\r
      border-radius: 16px;\r
      box-shadow: 0 8px 20px -14px rgba(80, 45, 30, .55);\r
    }\r
    .tab-btn {\r
      flex: 1;\r
      padding: 9px 2px;\r
      border: none; border-radius: 12px;\r
      background: transparent;\r
      font-family: inherit; font-size: 12.5px; font-weight: 600;\r
      color: var(--ink-3);\r
      cursor: pointer;\r
      transition: all .2s ease;\r
    }\r
    .tab-btn.active {\r
      background: #1A1A1A;\r
      color: #fff;\r
      box-shadow: 0 7px 14px -8px rgba(0, 0, 0, .75);\r
    }\r
\r
    /* ---------- 方案选择器（仅字体混排页 · 顶部） ---------- */\r
    .preset-bar { position: relative; z-index: 5; margin: 0 0 12px; }\r
    .preset-bar.open { z-index: 60; }   /* 展开时抬高，避免被下方卡片内的下拉遮挡 */\r
    .preset-trigger {\r
      display: flex; align-items: center; gap: 9px;\r
      width: 100%;\r
      padding: 10px 13px;\r
      background: #fff;\r
      border: 1px solid var(--line);\r
      border-radius: 15px;\r
      cursor: pointer;\r
      box-shadow: 0 8px 22px -14px rgba(90, 55, 38, .45);\r
      transition: border-color .18s, box-shadow .18s;\r
    }\r
    .preset-trigger:hover { border-color: #F0D9CE; }\r
    .preset-bar.open .preset-trigger { border-color: var(--o-1); box-shadow: 0 0 0 3px var(--o-soft); }\r
\r
    .preset-ico {\r
      width: 20px; height: 20px; border-radius: 7px; flex: none;\r
      background: linear-gradient(135deg, var(--o-1), var(--o-2));\r
      display: grid; place-items: center;\r
      font-size: 11px; color: #fff;\r
      box-shadow: 0 4px 9px -4px rgba(255, 90, 43, .70);\r
    }\r
    .preset-current {\r
      flex: 1; min-width: 0; text-align: left;\r
      font-size: 13px; font-weight: 600; color: var(--ink-2);\r
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;\r
    }\r
    .preset-current.empty { color: var(--ink-4); font-weight: 500; }\r
    .preset-caret { color: var(--ink-3); font-size: 13px; flex: none; transition: transform .2s ease; }\r
    .preset-bar.open .preset-caret { transform: rotate(180deg); }\r
\r
    .preset-pop {\r
      display: none;\r
      position: absolute; top: calc(100% + 7px); left: 0; right: 0;\r
      background: #fff;\r
      border: 1px solid var(--line);\r
      border-radius: 18px;\r
      box-shadow: 0 22px 50px -24px rgba(80, 45, 30, .55), 0 0 0 1px rgba(0, 0, 0, .02);\r
      padding: 8px;\r
      z-index: 20;\r
      max-height: 300px;\r
      overflow-y: auto;\r
    }\r
    .preset-pop.open { display: block; animation: pop .16s ease; }\r
    @keyframes pop {\r
      from { opacity: 0; transform: translateY(-6px) scale(.98); }\r
      to   { opacity: 1; transform: none; }\r
    }\r
    .preset-pop-head {\r
      font-size: 10.5px; font-weight: 700; letter-spacing: .4px;\r
      color: var(--ink-4); text-transform: uppercase;\r
      padding: 3px 8px 8px;\r
    }\r
    .preset-search { padding: 0 4px 8px; }\r
    .preset-search input { font-size: 12.5px; padding: 8px 10px; }\r
    .preset-row {\r
      display: flex; align-items: center; justify-content: space-between; gap: 8px;\r
      width: 100%;\r
      padding: 10px;\r
      border: none; background: transparent; border-radius: 11px;\r
      font-family: inherit; font-size: 13px; color: var(--ink-2);\r
      text-align: left; cursor: pointer;\r
      transition: background .15s;\r
    }\r
    .preset-row:hover { background: #FFF6F2; }\r
    .preset-row.on { background: #FFF1EA; }\r
    .preset-row-name {\r
      flex: 1; min-width: 0;\r
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;\r
    }\r
    .preset-row-tip { font-size: 10.5px; color: var(--o-2); font-weight: 700; flex: none; }\r
    .preset-row-del {\r
      flex: none; width: 20px; height: 20px;\r
      display: grid; place-items: center;\r
      border-radius: 50%;\r
      font-size: 15px; line-height: 1; color: var(--ink-4);\r
      cursor: pointer; opacity: 0; transition: all .15s;\r
    }\r
    .preset-row:hover .preset-row-del { opacity: 1; }\r
    .preset-row-del:hover { background: var(--o-2); color: #fff; }\r
    .preset-pop-empty {\r
      font-size: 12px; color: var(--ink-4); text-align: center;\r
      padding: 12px 8px;\r
    }\r
\r
    /* ============================================================\r
       通用下拉组件（.dd）：与「方案预设」弹层完全同款\r
       用于字体选择 / 导出格式 / 描边对齐 —— 所有下拉统一视觉\r
       ============================================================ */\r
    .dd { position: relative; z-index: 6; }\r
    .dd.open { z-index: 60; }   /* 展开时抬高，避免被下方同级下拉的触发条遮挡 */\r
    .dd-trigger {\r
      display: flex; align-items: center; gap: 9px;\r
      width: 100%;\r
      padding: 9px 11px;\r
      background: #fff;\r
      border: 1px solid var(--line);\r
      border-radius: var(--r-input);\r
      cursor: pointer;\r
      font-family: inherit; font-size: 13px; color: var(--ink-2);\r
      text-align: left;\r
      transition: border-color .18s, box-shadow .18s;\r
    }\r
    .dd-trigger:hover { border-color: #F0D9CE; }\r
    .dd.open .dd-trigger { border-color: var(--o-1); box-shadow: 0 0 0 3px var(--o-soft); }\r
    .dd-current {\r
      flex: 1; min-width: 0;\r
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;\r
    }\r
    .dd-current.empty { color: var(--ink-4); }\r
    .dd-caret { color: var(--ink-3); font-size: 13px; flex: none; transition: transform .2s ease; }\r
    .dd.open .dd-caret { transform: rotate(180deg); }\r
\r
    .dd-pop {\r
      display: none;\r
      position: absolute; top: calc(100% + 7px); left: 0; right: 0;\r
      background: #fff;\r
      border: 1px solid var(--line);\r
      border-radius: 18px;\r
      box-shadow: 0 22px 50px -24px rgba(80, 45, 30, .55), 0 0 0 1px rgba(0, 0, 0, .02);\r
      padding: 8px;\r
      z-index: 30;\r
      max-height: 280px;\r
      overflow-y: auto;\r
    }\r
    .dd-pop.open { display: block; animation: pop .16s ease; }\r
    .dd-pop, .preset-pop {\r
      background: rgba(255, 255, 255, .78);\r
      backdrop-filter: blur(20px) saturate(150%);\r
      -webkit-backdrop-filter: blur(20px) saturate(150%);\r
      border-color: rgba(255, 255, 255, .72);\r
    }\r
    .dd.blend-dd { margin-top:8px; }\r
    .paint-properties .dd.blend-dd { margin-top:0; }\r
    .blend-dd .dd-trigger { padding:8px; background:var(--fill); border-radius:8px; font-size:12px; }\r
    .blend-dd .dd-pop { z-index:10010; }\r
    .blend-dd .dd-row { padding:8px 10px; font-size:12px; }\r
    .blend-dd[hidden] { display:none; }\r
    /* 窄字段（如描边对齐）右侧对齐展开，并给最小宽度 */\r
    .dd-pop.align-right { left: auto; right: 0; min-width: 134px; }\r
    .dd-head {\r
      font-size: 10.5px; font-weight: 700; letter-spacing: .4px;\r
      color: var(--ink-4); text-transform: uppercase;\r
      padding: 3px 8px 8px;\r
    }\r
    .dd-search { padding: 0 4px 8px; }\r
    .dd-search input { font-size: 12.5px; padding: 8px 10px; }\r
    .dd-list { display: flex; flex-direction: column; gap: 2px; }\r
    .dd-row {\r
      display: flex; align-items: center; gap: 8px;\r
      width: 100%;\r
      padding: 9px 10px;\r
      border: none; background: transparent; border-radius: 11px;\r
      font-family: inherit; font-size: 13px; color: var(--ink-2);\r
      text-align: left; cursor: pointer;\r
      transition: background .15s;\r
    }\r
    .dd-row:hover { background: #FFF6F2; }\r
    .dd-row.on { background: #FFF1EA; color: var(--ink); font-weight: 600; }\r
    .dd-row-check { margin-left: auto; color: var(--o-2); font-size: 13px; font-weight: 700; flex: none; opacity: 0; }\r
    .dd-row.on .dd-row-check { opacity: 1; }\r
    .dd-empty { font-size: 12px; color: var(--ink-4); text-align: center; padding: 12px 8px; }\r
    /* 字体库条目多，只渲染前若干条；这里提示还有更多，引导用搜索缩小范围 */\r
    .dd-more { font-size: 11px; color: var(--ink-4); text-align: center; padding: 8px 6px 4px; border-top: 1px solid #F2ECE7; margin-top: 4px; }\r
\r
    /* ---------- 内容区 ---------- */\r
    .content { position: relative; z-index: 1; padding: 0 14px; }\r
    .panel { display: none; }\r
    .panel.active { display: block; animation: fade .22s ease; }\r
    @keyframes fade {\r
      from { opacity: 0; transform: translateY(4px); }\r
      to   { opacity: 1; transform: none; }\r
    }\r
\r
    /* ---------- 卡片 ---------- */\r
    .card {\r
      background: var(--card);\r
      border: 1px solid var(--line);\r
      border-radius: var(--r-card);\r
      padding: 14px;\r
      margin-bottom: 10px;\r
      box-shadow: 0 8px 22px -14px rgba(90, 55, 38, .45);\r
    }\r
    .card-head {\r
      display: flex; align-items: center; gap: 8px;\r
      font-size: 12px; font-weight: 700; color: var(--ink-2);\r
      letter-spacing: .3px;\r
      margin-bottom: 11px;\r
    }\r
    .symbol-actions { margin-left: auto; display: flex; gap: 5px; }\r
    .symbol-btn {\r
      min-height: 28px; padding: 4px 8px;\r
      border: 1px solid #F5E2D8; border-radius: 9px;\r
      background: #fff; color: var(--ink-3);\r
      font-family: inherit; font-size: 10.5px; line-height: 1.1; font-weight: 600; cursor: pointer;\r
      transition: all .18s ease;\r
    }\r
    .symbol-btn:hover { color: var(--o-2); border-color: #FFCDB8; background: #FFF7F3; }\r
    .symbol-btn[aria-pressed="true"] { color: #fff; border-color: var(--o-2); background: var(--o-2); box-shadow: 0 4px 10px -6px rgba(255, 90, 43, .9); }\r
    .lang-title { display:flex; align-items:center; gap:8px; }\r
    .dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }\r
    .dot.cn { background: var(--o-2); box-shadow: 0 0 0 3px var(--o-soft); }\r
    .dot.en { background: var(--o-2); box-shadow: 0 0 0 3px var(--o-soft); }\r
\r
    /* ---------- 表单 ---------- */\r
    .field { margin-bottom: 10px; }\r
    .field:last-child { margin-bottom: 0; }\r
    .field.grow { flex: 1; min-width: 0; }\r
    .field > label {\r
      display: block;\r
      margin-bottom: 5px;\r
      font-size: 11px; font-weight: 600; color: var(--ink-4);\r
      letter-spacing: .3px;\r
    }\r
    .row { display: flex; gap: 8px; align-items: flex-end; }\r
\r
    select,\r
    input[type="text"],\r
    input[type="number"] {\r
      width: 100%;\r
      padding: 9px 11px;\r
      border: none;\r
      border-radius: var(--r-input);\r
      background-color: var(--fill);\r
      font-family: inherit;\r
      font-size: 13px;\r
      color: var(--ink);\r
      outline: none;\r
      transition: background .18s, box-shadow .18s;\r
      -moz-appearance: textfield;\r
    }\r
    input[type="number"]::-webkit-outer-spin-button,\r
    input[type="number"]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }\r
    select {\r
      padding-right: 28px; cursor: pointer;\r
      appearance: none; -webkit-appearance: none;\r
      background-image: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238E8A87' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");\r
      background-repeat: no-repeat;\r
      background-position: right 10px center;\r
    }\r
    select:focus,\r
    input[type="text"]:focus,\r
    input[type="number"]:focus {\r
      background-color: #FFF6F2;\r
      box-shadow: inset 0 0 0 1.5px var(--o-1);\r
    }\r
    ::placeholder { color: #BDB8B4; }\r
\r
    /* ---------- 纯色 / 渐变 分段控件（iOS segmented 同款） ---------- */\r
    .seg { display: flex; gap: 3px; background: var(--fill); border-radius: 11px; padding: 3px; }\r
    .seg-btn {\r
      flex: 1; border: 0; padding: 7px 0;\r
      background: transparent; border-radius: 9px;\r
      font-family: inherit; font-size: 12.5px; color: var(--ink-3);\r
      cursor: pointer; transition: background .15s, color .15s;\r
    }\r
    .seg-btn.on { background: #fff; color: var(--ink); font-weight: 700; box-shadow: 0 1px 3px rgba(26, 26, 26, .10); }\r
\r
    /* ---------- 渐变编辑器 ---------- */\r
    /* 预览条给足高度：径向/菱形/角度的形状差异才看得出来 */\r
    .gp-preview {\r
      display: block; width: 100%; height: 54px;\r
      border-radius: 10px; border: 1px solid #EDE7E2; background: var(--fill);\r
    }\r
    /* Only expanded gradient cards span the full plugin width. */\r
    .style-grid .gradient-mode:not(.is-collapsed) { grid-column:1/-1 }\r
    .gradient-mode .style-card-body:not([hidden]) {\r
      display:grid; grid-template-columns:128px minmax(0,1fr); align-items:center; column-gap:10px; margin-top:7px;\r
    }\r
    .gradient-mode .style-card-body > * { grid-column:1/-1; min-width:0 }\r
    .gradient-mode .style-card-body > .seg { grid-column:1; margin:0 !important; box-shadow:none; border:0 }\r
    .gradient-mode .style-card-body > .paint-properties { grid-column:2; margin:0; gap:8px }\r
    .gradient-mode .paint-properties .dd-trigger, .gradient-mode .paint-properties .alpha-value input { font-size:12px; height:30px }\r
    .gradient-mode .gp-preview { display:block; height:32px; margin-top:7px !important }\r
    .gradient-mode .gp-preview + .row { display:grid; grid-template-columns:130px minmax(0,1fr); gap:10px; margin-top:5px !important }\r
    .gradient-mode .angle-control { grid-template-columns:minmax(0,1fr) 46px; margin:0; position:relative }\r
    .gradient-mode .angle-control label { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }\r
    .gradient-mode .angle-control::after { content:"°"; position:absolute; right:66px; pointer-events:none; color:var(--ink-3) }\r
    .gradient-mode .angle-control input[type=number] { padding-right:22px }\r
    .style-grid .gradient-mode .stop-row { flex-wrap:nowrap; gap:6px; margin-top:4px }\r
    .gradient-mode .stop-row .native-color-controls { flex:1; flex-wrap:nowrap; gap:6px }\r
    .gradient-mode .stop-row .hex-value { flex:1; width:auto; font-size:12px; height:28px; padding:4px 7px }\r
    .gradient-mode .stop-row .alpha-value input, .gradient-mode .stop-row input.stop-pos { font-size:12px; width:46px; height:28px; padding:4px }\r
    .gradient-mode .stop-row .alpha-value::before { content:"透明度"; white-space:nowrap; font-size:10px; color:var(--ink-3) }\r
    .gradient-mode .stop-row .native-color-controls::after { content:"位置"; margin-left:auto; white-space:nowrap; font-size:10px; color:var(--ink-3) }\r
    .angle-control { display:grid; grid-template-columns:minmax(0,1fr) 46px; align-items:center; gap:4px 10px; margin:6px 0 12px; width:100% }\r
    .angle-control label { grid-column:1/-1; font-size:12px; font-weight:600; color:var(--ink-2); margin:0 }\r
    .angle-control input[type=number] { width:100%; min-width:0; height:36px; padding:0 10px }\r
    .angle-dial { position:relative; width:46px; height:46px; background:#f6f2ef; border:1px solid var(--line); border-radius:50%; cursor:crosshair; touch-action:none; user-select:none }\r
    .angle-dial:hover,.angle-dial:active { border-color:var(--o-2); background:#fff3eb }\r
    .angle-dial::before,.angle-dial::after { content:""; position:absolute; left:50%; top:50%; background:var(--o-2); border-radius:9px }\r
    .angle-dial::before { width:18px; height:3px; margin-top:-1.5px; transform-origin:left center; transform:rotate(var(--deg)) }\r
    .angle-dial::after { width:6px; height:6px; margin:-3px; transform:rotate(var(--deg)); box-shadow:18px 0 0 1px var(--o-2) }\r
\r
    .stop-row { display: flex; align-items: center; gap: 6px; margin-top: 6px; }\r
    .stop-pos {\r
      width: 54px; height: 30px; text-align: center;\r
      border: 1.5px solid transparent; border-radius: 9px;\r
      background: var(--fill); color: var(--ink); font-family: inherit; font-size: 12.5px;\r
    }\r
    .stop-pos:focus { outline: none; border-color: var(--o-1); background: #FFF6F2; }\r
    .stop-pct { font-size: 11px; color: var(--ink-3); flex: none; }\r
    .stop-del {\r
      flex: none; width: 26px; height: 26px; padding: 0;\r
      border: 0; border-radius: 8px; background: var(--fill);\r
      color: var(--ink-3); font-size: 15px; line-height: 1; cursor: pointer;\r
    }\r
    .stop-del:hover { background: #FFE8E0; color: var(--o-2); }\r
    .btn-mini {\r
      width: 100%; margin-top: 7px; padding: 7px 0;\r
      border: 1px dashed #DCD5CF; background: #fff; border-radius: 10px;\r
      font-family: inherit; font-size: 12.5px; color: var(--ink-3); cursor: pointer;\r
    }\r
    .btn-mini:hover { background: #FFF6F2; border-color: var(--o-1); color: var(--o-2); }\r
\r
    /* ---------- iOS 式开关（保留原生 checkbox 供 JS 读取 .checked） ---------- */\r
    .switch-row {\r
      display: flex; align-items: center; gap: 9px;\r
      cursor: pointer; user-select: none;\r
    }\r
    .switch-row input[type="checkbox"] {\r
      position: absolute;\r
      opacity: 0; width: 0; height: 0; margin: 0;\r
    }\r
    .sw {\r
      position: relative;\r
      width: 38px; height: 22px; flex: none;\r
      border-radius: 999px;\r
      background: #E6E1DD;\r
      transition: background .22s ease;\r
    }\r
    .sw::after {\r
      content: "";\r
      position: absolute;\r
      top: 2.5px; left: 2.5px;\r
      width: 17px; height: 17px;\r
      border-radius: 50%;\r
      background: #fff;\r
      box-shadow: 0 1px 3px rgba(0, 0, 0, .22);\r
      transition: transform .22s cubic-bezier(.4, .1, .3, 1.3);\r
    }\r
    .switch-row input:checked + .sw { background: linear-gradient(135deg, var(--o-1), var(--o-2)); }\r
    .switch-row input:checked + .sw::after { transform: translateX(16px); }\r
    .switch-row input:focus-visible + .sw { box-shadow: 0 0 0 3px var(--o-soft); }\r
    .sw-txt { font-size: 12.5px; font-weight: 600; color: var(--ink-2); }\r
\r
    /* ---------- 滑块 ---------- */\r
    input[type="range"] {\r
      -webkit-appearance: none; appearance: none;\r
      width: 100%; height: 6px;\r
      margin: 8px 0;\r
      border-radius: 999px;\r
      background: #ECE7E3;\r
      outline: none;\r
    }\r
    input[type="range"]::-webkit-slider-thumb {\r
      -webkit-appearance: none;\r
      width: 19px; height: 19px;\r
      border-radius: 50%;\r
      background: linear-gradient(135deg, var(--o-1), var(--o-2));\r
      border: 2.5px solid #fff;\r
      box-shadow: 0 3px 8px -2px rgba(255, 90, 43, .70);\r
      cursor: pointer;\r
      transition: transform .15s;\r
    }\r
    input[type="range"]::-webkit-slider-thumb:hover { transform: scale(1.10); }\r
    input[type="range"]:disabled { opacity: .45; }\r
\r
    /* ---------- 按钮 ---------- */\r
    .btn {\r
      width: 100%;\r
      padding: 11px 14px;\r
      border: none; border-radius: 14px;\r
      font-family: inherit; font-size: 13px; font-weight: 600;\r
      cursor: pointer;\r
      transition: all .18s ease;\r
    }\r
    .btn-primary {\r
      background: linear-gradient(135deg, var(--o-1), var(--o-2));\r
      color: #fff;\r
      box-shadow: 0 10px 20px -10px rgba(255, 90, 43, .85);\r
      margin-bottom: 10px;\r
    }\r
    .btn-primary:hover { filter: brightness(1.05); box-shadow: 0 12px 22px -10px rgba(255, 90, 43, .95); }\r
    .btn-primary:active { transform: translateY(1px) scale(.995); }\r
    .font-apply-group { display: flex; margin-bottom: 10px; }\r
    .font-apply-group .btn-primary { flex: 1; margin-bottom: 0; border-radius: 12px 0 0 12px; }\r
    .font-apply-group .btn-primary + .btn-primary { border-left: 1px solid rgba(255,255,255,.55); border-radius: 0 12px 12px 0; }\r
\r
    .btn-ghost {\r
      width: auto;\r
      padding: 5px 11px;\r
      border: 1px solid #F5E2D8;\r
      border-radius: 10px;\r
      background: #fff;\r
      color: var(--o-2);\r
      font-family: inherit; font-size: 11.5px; font-weight: 600;\r
      cursor: pointer;\r
      box-shadow: 0 3px 8px -5px rgba(80, 45, 30, .55);\r
      transition: all .18s ease;\r
    }\r
    .btn-ghost:hover { background: #FFF7F3; border-color: #FFCDB8; }\r
    .btn-ghost:active { transform: translateY(1px); }\r
\r
    /* ---------- 文本 ---------- */\r
    .hint { margin-top: 6px; font-size: 11px; line-height: 1.55; color: var(--ink-4); }\r
    .status { min-height: 16px; margin-top: 2px; font-size: 12px; font-weight: 600; color: var(--o-2); text-align: center; }\r
\r
    /* ---------- 斜切页：实时预览 + 快捷角度 ---------- */\r
    .skew-preview {\r
      margin: 2px 0 11px;\r
      padding: 7px 9px 5px;\r
      border-radius: 14px;\r
      background: var(--bg);\r
      border: 1px solid var(--line);\r
    }\r
    .skew-preview svg { display: block; width: 100%; height: 72px; }\r
    .sp-ref { fill: none; stroke: #D9D1CB; stroke-width: 1; stroke-dasharray: 4 4; }\r
    .sp-box { fill: rgba(255, 145, 97, .18); stroke: var(--o-2); stroke-width: 1.5; }\r
    .sp-x { stroke: rgba(255, 90, 43, .5); stroke-width: 1.1; fill: none; }\r
    .sp-a { font: 700 19px/1 -apple-system, "PingFang SC", system-ui, sans-serif; fill: #2A211C; }\r
    .sp-note { min-height: 15px; margin-top: 1px; font-size: 11px; color: var(--ink-4); text-align: center; }\r
    .sp-note.warn { color: #C2410C; font-weight: 600; }\r
    .skew-quick { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 0 0 12px; }\r
    .chip-btn {\r
      height: 29px; padding: 0; border-radius: 9px; cursor: pointer;\r
      border: 1px solid var(--line); background: #fff;\r
      font-size: 11.5px; font-weight: 600; color: var(--ink-3);\r
      font-family: inherit; transition: .15s;\r
    }\r
    .chip-btn:hover { border-color: #FFCDB8; color: var(--o-2); background: #FFF7F3; }\r
    .chip-btn:active { transform: translateY(1px); }\r
\r
    .style-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; align-items:stretch; margin-bottom:12px; }\r
    .style-grid .card { display:flex; flex-direction:column; margin:0; padding:12px; min-width:0; min-height:50px; border-radius:14px; }\r
    .style-grid .card.is-collapsed { align-self:start; height:50px; }\r
    .style-grid .switch-row { min-height:24px; margin:0; }\r
    .style-card-body[hidden] { display:none; }\r
    .style-grid .row { flex-wrap:wrap; gap:6px; }\r
    .style-grid .hint { display:none; }\r
    .style-grid input { min-width:0; }\r
    .style-grid .grow { flex-basis:45%; }\r
    .style-grid .sw-txt { font-size:12px; }\r
    .style-grid .stop-row { flex-wrap:wrap; gap:4px; }\r
    .style-grid .stop-pos { width:44px; }\r
    .paint-properties { display:grid; grid-template-columns:1fr; gap:6px; margin-top:8px; }\r
    .paint-properties label, .effect-field { display:flex; align-items:center; gap:5px; font-size:11px; color:var(--ink-3); }\r
    .paint-properties input { width:58px; padding:6px; }\r
    .paint-properties select { width:100%; padding:6px; border:1px solid var(--line); border-radius:8px; background:var(--fill); font:inherit; color:var(--ink); }\r
    .effect-field { white-space:nowrap; flex-direction:column; align-items:stretch; gap:3px; }\r
    .effect-field input { width:100%; min-width:0; padding:7px; }\r
    .style-grid .effect-field { display:flex; flex-basis:45%; }\r
    .color-chip { display:inline-flex; align-items:center; gap:5px; border:1px solid var(--line); background:var(--fill); border-radius:8px; padding:5px; font:inherit; cursor:pointer; min-width:0; max-width:100%; }\r
    .color-chip i { width:22px; height:22px; flex:none; border-radius:4px; border:1px solid #0002; }\r
    .color-chip span { font-size:10px; overflow:hidden; text-overflow:ellipsis; }\r
    .native-color-controls { display:flex; align-items:center; flex-wrap:wrap; gap:4px; min-width:0; max-width:100%; }\r
    .native-color-controls input[type=color] { display:block; width:26px; height:26px; flex:none; padding:2px; border:1px solid var(--line); border-radius:4px; background:var(--fill); cursor:pointer; }\r
    .native-color-controls .hex-value { width:64px; min-width:0; padding:5px 3px; font-size:10px; font-family:monospace; }\r
    .native-color-controls .alpha-value { display:flex; align-items:center; gap:1px; font-size:10px; }\r
    .native-color-controls .alpha-value input { width:43px; padding:5px 2px; font-size:10px; }\r
    .native-color-controls .blend-dd { flex:1; min-width:65px; margin:0; }\r
    .native-color-controls .blend-dd .dd-trigger { padding:5px; font-size:10px; height:26px; }\r
    .native-color-controls .dd-current { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\r
    .paint-properties { display:flex; align-items:center; gap:4px; }\r
    .paint-properties .alpha-value { display:flex; align-items:center; gap:2px; font-size:10px; }\r
    .paint-properties .alpha-value input { width:43px; padding:5px 2px; font-size:10px; }\r
    .paint-properties .blend-dd { flex:1; min-width:0; }\r
    .paint-properties .blend-dd .dd-trigger { padding:5px; font-size:10px; height:26px; }\r
    .color-dialog { position:fixed; inset:0; z-index:10000; background:#0003; display:flex; align-items:center; justify-content:center; padding:12px; }\r
    .color-dialog[hidden] { display:none; }\r
    .color-panel { width:280px; max-height:calc(100vh - 24px); overflow:auto; border-radius:14px; background:var(--card); padding:16px; box-shadow:0 16px 60px #0003; }\r
    .color-panel header { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; font-weight:600; }\r
    .color-panel header button { border:0; background:var(--fill); border-radius:6px; padding:4px 9px; cursor:pointer; }\r
    .color-samples { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0 2px; }\r
    .color-sample { width:28px; height:28px; border:2px solid rgba(255,255,255,.85); border-radius:9px; box-shadow:0 1px 4px #0002; cursor:pointer; }\r
    .color-sample:hover, .color-sample:focus-visible { outline:2px solid var(--o-2); outline-offset:1px; transform:translateY(-1px); }\r
    .color-samples-empty { width:100%; padding:7px 0; color:var(--ink-4); font-size:11px; }\r
    .native-eyedropper { display:flex; align-items:center; justify-content:center; width:32px; height:32px; padding:6px; margin:8px 0 2px; border:1px solid var(--line); border-radius:6px; background:rgba(255,255,255,.62); color:var(--ink-2); font:inherit; cursor:pointer; }\r
    .native-eyedropper[hidden] { display:none; }\r
    .native-eyedropper:hover { border-color:var(--o-1); background:#fff; }\r
    .native-eyedropper svg { width:18px; height:18px; pointer-events:none; }\r
    .color-spectrum { position:relative; height:160px; border-radius:8px; touch-action:none; cursor:crosshair; background:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent),hsl(var(--hue),100%,50%); }\r
    .color-spectrum i { position:absolute; width:12px; height:12px; border:2px solid white; box-shadow:0 0 0 1px #0006; border-radius:50%; transform:translate(-50%,-50%); pointer-events:none; }\r
    .color-panel input[type=range] { width:100%; margin:12px 0; }\r
    .color-panel .color-hue { appearance:none; height:12px; border-radius:8px; background:linear-gradient(to right,red,#ff0,#0f0,#0ff,#00f,#f0f,red); }\r
    .color-fields { display:grid; grid-template-columns:2fr 1fr; gap:8px; }\r
    .color-fields label { font-size:11px; color:var(--ink-3); }\r
    .color-fields input { width:100%; margin-top:4px; padding:8px; }\r
    .color-panel select { width:100%; padding:8px; margin-top:8px; border:1px solid var(--line); border-radius:8px; background:var(--fill); }\r
    .gp-preview { background:repeating-conic-gradient(#ddd 0% 25%,#fff 0% 50%) 0 / 12px 12px; }\r
      #rf-library { margin-left:auto }\r
    #rf-library + #rf-reset { margin-left:0 }\r
    #reflection-library { width:350px; max-height:90vh; border:1px solid var(--line); border-radius:18px; padding:16px; color:var(--ink); background:#fff; font-size:13px }\r
    #reflection-library::backdrop { background:#24150e55 }\r
    .rl-row { display:flex; gap:7px; align-items:center; justify-content:space-between }\r
    #reflection-library button, #rl-name { font:inherit; padding:8px; border-radius:9px; border:1px solid var(--line); background:var(--fill); color:inherit }\r
    #reflection-library button { cursor:pointer; flex:none }\r
    #reflection-library button:hover { border-color:var(--o-2) }\r
    #reflection-library button:disabled { opacity:.5 }\r
    #reflection-library #rl-save { background:var(--o-2); color:white }\r
    #reflection-library form { margin:12px 0 }\r
    #rl-name, #reflection-library .rl-load { flex:1; min-width:0; text-align:left }\r
    #rl-list { max-height:42vh; overflow:auto; margin-bottom:12px; font-size:12px }\r
    #rl-list .rl-row { margin-bottom:5px }\r
    #rl-list span { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600 }\r
    #rl-status, #rl-list small { display:block; font-size:11px; margin-top:5px; color:var(--ink-3) }\r
    #rf-stage { position:relative; height:158px; overflow:hidden; border-radius:12px; background:linear-gradient(#f8f5f3,#eee7e1) }\r
    #rf-stage div { position:absolute; background:center/100% 100% no-repeat; display:grid; place-items:center; font:bold 32px Arial; letter-spacing:-2px; color:#f65b27 }\r
    #rf-info, #rf-reset { margin-left:auto }\r
    #rf-info { color:var(--ink-3); font-weight:500 }\r
    #rf-edit:not([hidden]) { display:flex; align-items:center; gap:6px; margin-bottom:10px }\r
    #rf-edit input { flex:1; min-width:0; width:0; padding:7px; border:1px solid var(--line); border-radius:8px }\r
    #rf-edit button { flex:none }\r
    #rf-update { color:var(--o-2) }\r
    #rf-edit-status { font-size:11px; color:var(--ink-3) }\r
    #rf-edit-status:not(:empty) { margin-bottom:8px }\r
    #rf-presets { grid-template-columns:repeat(5,1fr) }\r
    #reflect .chip-btn[aria-pressed=true] { color:#b83e12; background:#fff0e7; border-color:#ff996b }\r
    #rf-fields > div { display:grid; grid-template-columns:54px 1fr 54px 16px; align-items:center; gap:8px; font-size:12px; min-height:41px }\r
    #rf-apply:disabled { opacity:.55; cursor:default }\r
    #rf-fields input { min-width:0; width:100% }\r
    #rf-fields input[type=number] { padding:6px 3px; text-align:center }\r
  .exp-controls { display:grid; grid-template-columns:1fr 1fr auto auto; align-items:center; gap:6px; }\r
    .exp-row + .exp-row { margin-top:8px; }\r
    .exp-controls .btn-ghost { padding:7px 10px; }\r
    .exp-details { padding:8px 2px; }\r
    .exp-details label[hidden] { display:none; }\r
      #copy-text { width:100%; resize:vertical; min-height:44px; padding:8px 10px; border:none; border-radius:var(--r-input); background:var(--fill); color:var(--ink); font:inherit; }\r
    #copy-line:not([hidden]) { margin-bottom:6px; }\r
    html, body { height:auto; min-height:0; }\r
    #font-status:empty { display:none; }\r
    </style>\r
</head>\r
<body data-page-node-id="mGtn0qUxCwcNGIXj41gxRb">\r
  <!-- ============ 品牌栏 ============ -->\r
  <header class="topbar" data-page-node-id="DmdD6WjQHUxDThya5mMPtO">\r
    <div class="brand" data-page-node-id="ZxUuwcYBVBfsIfTbez4OcM">\r
      <span class="logo" data-page-node-id="lpXbU0YSTZIkJcl0YECGTv">\r
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round" data-page-node-id="20PHeIgnFocEKXEH7R02tq">\r
          <rect x="3" y="3" width="8" height="8" rx="2.5" data-page-node-id="2npOcQPUE6aI4B7Mx4ApBa" />\r
          <rect x="13" y="3" width="8" height="8" rx="2.5" data-page-node-id="sLZOv49OKtVPwtIZXUUeLr" />\r
          <rect x="3" y="13" width="8" height="8" rx="2.5" data-page-node-id="nuu9r0jVAK1w2YTpimVuvO" />\r
          <rect x="13" y="13" width="8" height="8" rx="2.5" data-page-node-id="dQ13P0M1NTewNKJocqDGy9" />\r
        </svg>\r
      </span>\r
      <span class="brand-name" data-page-node-id="mJYtsynAzGg8yG9mqtafNX">FIGMA工具箱</span>\r
    </div>\r
    <span class="chip-tag" data-page-node-id="pVllz5BCWHrjqrGhNGDxBo">5 IN 1</span>\r
  </header>\r
\r
  <!-- ============ 标签切换 ============ -->\r
  <nav class="seg" data-page-node-id="x7Fo7E8k0SB271oQrhcP8q">\r
    <button class="tab-btn active" data-tab="font" data-page-node-id="lh3mOL8qhU6ouMRcfS1nhi">字体混排</button>\r
    <button class="tab-btn" data-tab="reflect">倒影</button>\r
    <button class="tab-btn" data-tab="style" data-page-node-id="pWFxN6OitQYmzDCvV1Fm6A">批量样式</button>\r
    <button class="tab-btn" data-tab="skew">斜切</button>\r
    <button class="tab-btn" data-tab="export" data-page-node-id="0xpIaDSumHKc2olCzEETeC">导出压缩</button>\r
  </nav>\r
\r
  <main class="content" data-page-node-id="DP0Xy7US4buvF9MEtGVkm6">\r
    <!-- ============ ① 字体混排 ============ -->\r
    <section class="panel active" id="font" data-page-node-id="T869DRNyX4vuL4PUq2OAza">\r
      <!-- 方案选择器：仅字体混排功能拥有 -->\r
      <div class="preset-bar" id="preset-bar" data-page-node-id="wBPaEjf6MuGBOqZOHoY0vQ">\r
        <div class="preset-trigger" id="preset-trigger" data-page-node-id="mqvmpDot2exreMEB6d8GGU">\r
          <span class="preset-ico" data-page-node-id="k9XDUtAHwpQ9o9GTpBJVPF">◆</span>\r
          <span class="preset-current empty" id="preset-current" data-page-node-id="eqzBdKcIAg1vifdbyAZq3w">未选择方案</span>\r
          <span class="preset-caret" data-page-node-id="2vHIGfVdZtfij9YF0LePgi">⌄</span>\r
        </div>\r
        <div class="preset-pop" id="preset-pop" data-page-node-id="83LcVZXaeTQvFgSWr7aaBX">\r
          <div class="preset-pop-head" data-page-node-id="32XStsT6uyOIXWQd7puQxx">字体混排方案</div>\r
          <div class="preset-search" data-page-node-id="IBCcM4ydfI2U1WxdBqvBLH"><input type="text" id="preset-search" placeholder="搜索方案…" data-page-node-id="OnOqAzrF8FWq3ZmQp8Jaw4" /></div>\r
          <div id="preset-pop-list" data-page-node-id="s3uFANcpLn6ZHSjz1wojYl"></div>\r
          <div class="preset-pop-empty" id="preset-pop-empty" style="display:none" data-page-node-id="4KvgKBMZpMZukwNwyzEAMF">暂无方案，在下方保存一个</div>\r
        </div>\r
      </div>\r
\r
      <div class="card field">\r
        <label for="copy-text">编辑所选对象文本</label>\r
        <select id="copy-line" aria-label="选择要编辑的文案" hidden></select>\r
        <textarea id="copy-text" rows="2" disabled placeholder="请选择文本或图层组"></textarea>\r
      </div>\r
      <div class="card lang-card" data-page-node-id="fTFDw4xiKJcAtnY7PhhPGC">\r
        <div class="card-head" data-page-node-id="SvAAbqnrdcJbydKlFuBJQT"><span class="dot cn" data-page-node-id="jDJeCWDVryzUERlZfljamX"></span><span>中文</span><span class="symbol-actions"><button type="button" class="symbol-btn" data-symbol-side="cn" aria-pressed="false" title="将所有符号使用中文字体">符号用中文</button></span><label style="display:flex;align-items:center;gap:2px;font-size:11px;color:var(--muted)"><input id="kerning-outer" type="number" value="-45" step="1" style="width:48px;padding:5px 4px;text-align:center"/><span>%</span></label><button class="btn-ghost" id="kerning-apply" style="padding:5px 10px;font-size:11px">自动微调</button></div>\r
        <div class="field" data-page-node-id="8JniWzZr2M3XijmLNCxlZX">\r
          <label data-page-node-id="3zQxF4nq2VNjcZk2BW7AyS">字体</label>\r
          <div class="dd" data-target="cn-font" data-placeholder="选择字体…">\r
            <button type="button" class="dd-trigger">\r
              <span class="dd-current empty">选择字体…</span>\r
              <span class="dd-caret">⌄</span>\r
            </button>\r
            <div class="dd-pop">\r
              <div class="dd-head">中文字体</div>\r
              <div class="dd-search"><input type="text" placeholder="搜索字体…"></div>\r
              <div class="dd-list"></div>\r
              <div class="dd-empty" style="display:none">无匹配字体</div>\r
            </div>\r
          </div>\r
          <select id="cn-font" data-page-node-id="qb30phlXOmzDTe75CRJ6dO" style="display:none"></select>\r
        </div>\r
        <div class="row" data-page-node-id="A7dDG9yloWKawGQQXXx67k">\r
          <div class="field grow" data-page-node-id="SbLDVbRP3E4WFBlDuDHNjR">\r
            <label data-page-node-id="ctEXRaYLC318MplftKFCfn">字号</label>\r
            <input type="number" id="cn-size" placeholder="如 14，留空不改" data-page-node-id="0zlqaZhVRmQVNYDrRIHiWx" />\r
          </div>\r
          <div class="field" data-page-node-id="GF37ISo8J8SEG1sndqV3l0">\r
            <label data-page-node-id="2IBcWBRLInPEpvqA5FWnzA">字色</label>\r
            <input type="hidden" id="cn-color" value="#000000" data-page-node-id="86ZKluwVulGNFq6vHsMGxd" />\r
          </div>\r
        </div>\r
      </div>\r
\r
      <div class="card lang-card" data-page-node-id="h68brhrpkutEVZpZFFAe7I">\r
        <div class="card-head" style="display:flex;align-items:center;justify-content:space-between" data-page-node-id="OHbNMT9E012hFuj2odwciv"><span class="lang-title"><span class="dot en" data-page-node-id="jIF2AF8GGfPkgYEOKG1dH7"></span>英文</span><span style="display:flex;align-items:center;gap:5px"><span class="symbol-actions"><button type="button" class="symbol-btn" data-symbol-side="en" aria-pressed="false" title="将所有符号使用英文字体">符号用英文</button></span><button class="btn-ghost" id="symbol-superscript" title="将罗马数字和星号缩至原字号的 65%，并按原字号的 12% 上移" style="padding:5px 8px;font-size:11px">符号上标</button><button class="btn-ghost" id="visual-center" style="padding:5px 10px;font-size:11px">视觉居中</button></span></div>\r
        <div id="visual-actions" hidden><button class="btn-ghost" data-visual="up">上移 1 px</button> <button class="btn-ghost" data-visual="down">下移 1 px</button> <button class="btn-ghost" data-visual="restore">还原原文</button></div>\r
        <div class="field" data-page-node-id="pix27OwA2SVYSuEgOuH2gJ">\r
          <label data-page-node-id="AaPEWEFKDmEP5rQP9ilIou">字体</label>\r
          <div class="dd" data-target="en-font" data-placeholder="选择字体…">\r
            <button type="button" class="dd-trigger">\r
              <span class="dd-current empty">选择字体…</span>\r
              <span class="dd-caret">⌄</span>\r
            </button>\r
            <div class="dd-pop">\r
              <div class="dd-head">英文字体</div>\r
              <div class="dd-search"><input type="text" placeholder="搜索字体…"></div>\r
              <div class="dd-list"></div>\r
              <div class="dd-empty" style="display:none">无匹配字体</div>\r
            </div>\r
          </div>\r
          <select id="en-font" data-page-node-id="nyKL6JgsniKsoHk72pGoVw" style="display:none"></select>\r
        </div>\r
        <div class="row" data-page-node-id="FOjFCKY7V9B4qFxx93vsyz">\r
          <div class="field grow" data-page-node-id="jQc8LhAHWWUYGV0QwOQvhH">\r
            <label data-page-node-id="JL2lAhW5hU9WVbczp58KT0">字号</label>\r
            <input type="number" id="en-size" placeholder="如 12，留空不改" data-page-node-id="RovLYRJwyLzwk5aKmFQoQp" />\r
          </div>\r
          <div class="field" data-page-node-id="l4FJjV3CvQQyAXPPeJgJhA">\r
            <label data-page-node-id="E8jgoRNeXXIVtM7h3Dse2C">字色</label>\r
            <input type="hidden" id="en-color" value="#000000" data-page-node-id="3GpxfbLsTeVXqejgeFvwEg" />\r
          </div>\r
        </div>\r
      </div>\r
\r
      <div class="font-apply-group" role="group" aria-label="应用字体混排">\r
        <button class="btn btn-primary" id="font-apply-color" type="button">应用字体混排与颜色</button>\r
        <button class="btn btn-primary" id="font-apply" type="button">应用字体混排</button>\r
      </div>\r
      <div class="status" id="font-status" role="status"></div>\r
\r
      <div class="card" data-page-node-id="ofyJgVCAT90A3HfYDY29ER">\r
        <div class="card-head" data-page-node-id="qk707xjfSulLDsR5xwFohE">方案管理</div>\r
        <div class="row" style="margin-bottom: 10px" data-page-node-id="b5ijvPKphxRPa4R3566ISi">\r
          <div class="field grow" style="margin-bottom: 0" data-page-node-id="gBHVsznLnm7sJBcFw3wKFU">\r
            <input type="text" id="preset-name" placeholder="新方案名，如 中文正文" data-page-node-id="9mWkDwkCVAvSTG32SBy9Mj" />\r
          </div>\r
          <button class="btn-ghost" id="preset-save" data-page-node-id="IAYHEtu3x6uJentodvlKGP">保存为方案</button>\r
        </div>\r
        <div class="row" style="gap: 7px" data-page-node-id="dm5dMFpzXpWhcjR7TI1nE0">\r
          <button class="btn-ghost" id="preset-import-btn" data-page-node-id="DmAx6JU2BBzBZI3TmfKo02">导入方案</button>\r
          <button class="btn-ghost" id="preset-export" data-page-node-id="sVsxwjLoR9H5Uo6kzuorDR">导出全部</button>\r
          <input type="file" id="preset-import" accept="application/json" style="display: none" data-page-node-id="ZECX5qfBgdNey1XFFOWwHT" />\r
        </div>\r
      </div>\r
    </section>\r
\r
    <section class="panel" id="reflect">\r
      <div class="card">\r
        <div class="card-head">倒影预览</div>\r
        <div id="rf-stage" aria-hidden="true">\r
          <div id="rf-copy"></div><div id="rf-original"></div>\r
        </div>\r
      </div>\r
      <div class="card">\r
        <div class="card-head">效果预设<button type="button" class="symbol-btn" id="rf-library">自定义预设</button><button class="symbol-btn" id="rf-reset">重置</button></div>\r
        <div class="skew-quick" id="rf-presets"></div>\r
        <div id="rf-edit" hidden>\r
          <input id="rf-edit-name" aria-label="修改倒影预设名称" maxlength="60">\r
          <button class="symbol-btn" id="rf-update">保存修改</button>\r
          <button class="symbol-btn" id="rf-cancel">取消</button>\r
        </div>\r
        <input type="number" id="rf-angle">\r
        <div class="hint">0° 向右，90° 向下。按住 Shift 拖动，每 15° 吸附。</div>\r
        <div id="rf-fields"></div>\r
      </div>\r
      <button class="btn btn-primary" id="rf-apply">生成倒影</button>\r
      <div class="status" id="rf-edit-status" role="status"></div>\r
      <div class="hint" id="rf-info"></div>\r
      <div class="hint">多选时预览第一个图层，逐个生成倒影。选中倒影画框可重新调整，更新时会从原图重新生成。</div>\r
    </section>\r
\r
    <!-- ============ ② 批量样式 ============ -->\r
    <section class="panel" id="style">\r
      <!-- 方案选择器：仅批量样式功能拥有 -->\r
      <div class="preset-bar" id="sp-bar">\r
        <div class="preset-trigger" id="sp-trigger">\r
          <span class="preset-ico">▣</span>\r
          <span class="preset-current empty" id="sp-current">未选择方案</span>\r
          <span class="preset-caret">⌄</span>\r
        </div>\r
        <div class="preset-pop" id="sp-pop">\r
          <div class="preset-pop-head">批量样式方案</div>\r
          <div class="preset-search"><input type="text" id="sp-search" placeholder="搜索方案…" /></div>\r
          <div id="sp-pop-list"></div>\r
          <div class="preset-pop-empty" id="sp-pop-empty" style="display:none">暂无方案，在下方保存一个</div>\r
        </div>\r
      </div>\r
\r
      <div class="card">\r
        <label class="switch-row" data-page-node-id="gcxQZScCejNaaNIJ2EaPro">\r
          <input type="checkbox" id="fill-on" data-page-node-id="jkAplHZ690nelko0DwvdbS" />\r
          <span class="sw" data-page-node-id="wjG42AqKGbtF9yGVQO6bCG"></span>\r
          <span class="sw-txt" data-page-node-id="HYc0Rd1IjmGzDRtDzIXutG">填充颜色</span>\r
        </label>\r
        <div class="seg" id="fill-seg" style="margin-top: 11px">\r
          <button type="button" class="seg-btn on" data-v="solid">纯色</button>\r
          <button type="button" class="seg-btn" data-v="gradient">渐变</button>\r
        </div>\r
        <div class="row" id="fill-solid" style="margin-top: 10px">\r
          <input type="hidden" id="fill-color" value="#60a5fa" />\r
          <span class="hint" style="margin-top: 0">纯色填充，套用到所有选中图形</span>\r
        </div>\r
        <div id="fill-grad" style="display: none"></div>\r
      </div>\r
\r
      <div class="card" data-page-node-id="sMBBch1DD73uh9YDTwqTWN">\r
        <label class="switch-row" data-page-node-id="Kkb7YPJFEesjteoBHtOajv">\r
          <input type="checkbox" id="radius-on" data-page-node-id="gihOP4mQouxfyiqG7L2rq1" />\r
          <span class="sw" data-page-node-id="mIsq9Ah4gnprjn29EI9DYq"></span>\r
          <span class="sw-txt" data-page-node-id="N1evyK6l6RylEhzKJ23877">圆角</span>\r
        </label>\r
        <div class="field" style="margin-top: 11px" data-page-node-id="gPOknMqnlzOdnQbjvAddTn">\r
          <input type="number" id="radius" placeholder="圆角半径，如 8" data-page-node-id="9ZKFSmYPpXCSVuBuiLZCi9" />\r
        </div>\r
      </div>\r
\r
      <div class="card" data-page-node-id="Ag6xnyf4v1xKqiWfeoiruQ">\r
        <label class="switch-row" data-page-node-id="RJEeYVwfWBk13aTZzAuDYg">\r
          <input type="checkbox" id="stroke-on" data-page-node-id="bmLBp7sr3JAEU7DIV2NiBr" />\r
          <span class="sw" data-page-node-id="F0JMcNixdePXQUqM4IFqHk"></span>\r
          <span class="sw-txt" data-page-node-id="rgxgt73OERWpCMwm4U4VNf">描边</span>\r
        </label>\r
        <div class="seg" id="stroke-seg" style="margin-top: 11px">\r
          <button type="button" class="seg-btn on" data-v="solid">纯色</button>\r
          <button type="button" class="seg-btn" data-v="gradient">渐变</button>\r
        </div>\r
        <div class="row" id="stroke-solid" style="margin-top: 10px">\r
          <input type="hidden" id="stroke-color" value="#111827" />\r
          <span class="hint" style="margin-top: 0">描边颜色</span>\r
        </div>\r
        <div id="stroke-grad" style="display: none"></div>\r
        <div class="row" style="margin-top: 9px">\r
          <div class="field grow" style="margin-bottom: 0">\r
            <input type="number" id="stroke-weight" placeholder="粗细" />\r
          </div>\r
          <div class="field" style="margin-bottom: 0; width: 78px; flex: none">\r
            <div class="dd" data-target="stroke-align" data-placeholder="对齐">\r
              <button type="button" class="dd-trigger">\r
                <span class="dd-current empty">对齐</span>\r
                <span class="dd-caret">⌄</span>\r
              </button>\r
              <div class="dd-pop align-right">\r
                <div class="dd-head">描边对齐</div>\r
                <div class="dd-list"></div>\r
              </div>\r
            </div>\r
            <select id="stroke-align" style="display:none">\r
              <option value="INSIDE">内</option>\r
              <option value="OUTSIDE">外</option>\r
              <option value="CENTER">中</option>\r
            </select>\r
          </div>\r
        </div>\r
      </div>\r
\r
      <div class="card" data-page-node-id="lruldyao7ydoW9lWm37W6j">\r
        <label class="switch-row" data-page-node-id="6ULc1BgoyBaP6xckaresvQ">\r
          <input type="checkbox" id="shadow-on" data-page-node-id="ry6VLPgiWKBWJSI1LAXRv1" />\r
          <span class="sw" data-page-node-id="xjy5qvsUDi3vMf1BzhzUXg"></span>\r
          <span class="sw-txt" data-page-node-id="PqpX6qPo2N4jrOTd2nMdoG">投影</span>\r
        </label>\r
        <div class="row" style="margin-top: 11px" data-page-node-id="rOUYGPGeH0OKNd9xaMcFLt">\r
          <input type="hidden" id="shadow-color" value="#000000" data-page-node-id="3osXfEeHzaOk8mPZNOB1la" />\r
          <div class="field grow" style="margin-bottom: 0" data-page-node-id="2tbXOLX8FybsPBAN2b3om6">\r
            <input type="number" id="shadow-x" placeholder="X" data-page-node-id="D0e5BYaTCTBhRWCceD0DxY" />\r
          </div>\r
          <div class="field grow" style="margin-bottom: 0" data-page-node-id="YZHUSrw5nJaAtLJxXg3LNR">\r
            <input type="number" id="shadow-y" placeholder="Y" data-page-node-id="pUPWDERE3VW9qLxP9LqTZw" />\r
          </div>\r
        </div>\r
        <div class="row" style="margin-top: 8px" data-page-node-id="b0NXvidf7CuR3yxG26tCfB">\r
          <div class="field grow" style="margin-bottom: 0" data-page-node-id="GXvnx90S6ZuxHhLj4iUQzN">\r
            <input type="number" id="shadow-blur" placeholder="模糊" data-page-node-id="Sp2ZKXLxF9yWynlwTjQtyC" />\r
          </div>\r
          <div class="field grow" style="margin-bottom: 0" data-page-node-id="AY75YkmBilxIUkgu0DCc5E">\r
            <input type="number" id="shadow-spread" placeholder="扩展" data-page-node-id="knB9DMmy4s6VDxwRtQztQx" />\r
          </div>\r
        </div>\r
      </div>\r
\r
      <button class="btn btn-primary" id="style-apply">应用批量样式</button>\r
      <div class="status" id="style-status"></div>\r
\r
      <div class="card">\r
        <div class="card-head"><span class="dot cn"></span>方案管理</div>\r
        <div class="row" style="margin-bottom: 10px">\r
          <div class="field grow" style="margin-bottom: 0">\r
            <input type="text" id="sp-name" placeholder="新方案名，如 卡片蓝底" />\r
          </div>\r
          <button class="btn-ghost" id="sp-save">保存为方案</button>\r
        </div>\r
        <div class="row" style="gap: 7px">\r
          <button class="btn-ghost" id="sp-import-btn">导入方案</button>\r
          <button class="btn-ghost" id="sp-export">导出全部</button>\r
          <input type="file" id="sp-import" accept="application/json" style="display: none" />\r
        </div>\r
        <div class="hint">在上方「方案」下拉选预设 → 本页微调 → 点「应用批量样式」生效。预设保存在插件本地存储，关掉再开仍在，全程不联网。</div>\r
      </div>\r
    </section>\r
\r
    <!-- ============ ③ 斜切（SkewDat 风格） ============ -->\r
    <section class="panel" id="skew">\r
      <div class="card">\r
        <div class="card-head"><span class="dot cn"></span>斜切参数</div>\r
\r
        <!-- 实时预览：一眼看出「斜切（平行四边形）」与「旋转」的区别 -->\r
        <div class="skew-preview">\r
          <svg viewBox="0 0 260 66" preserveAspectRatio="xMidYMid meet" aria-label="斜切预览">\r
            <rect class="sp-ref" id="sp-ref" x="110" y="13" width="40" height="40" rx="4"></rect>\r
            <g id="sp-g">\r
              <rect class="sp-box" x="0" y="0" width="40" height="40" rx="3"></rect>\r
              <path class="sp-x" d="M0 0 L40 40 M40 0 L0 40"></path>\r
              <text class="sp-a" x="20" y="27" text-anchor="middle">A</text>\r
            </g>\r
          </svg>\r
        </div>\r
\r
        <input type="number" id="skew-x-num">\r
        <input type="number" id="skew-y-num">\r
        <div class="hint">范围 ±60°，按住 Shift 拖动每 15° 吸附。</div>\r
        <div class="skew-quick">\r
          <button class="chip-btn" data-skew="15,0">右倾 15°</button>\r
          <button class="chip-btn" data-skew="-15,0">左倾 15°</button>\r
          <button class="chip-btn" data-skew="0,15">下倾 15°</button>\r
          <button class="chip-btn" data-skew="0,-15">上倾 15°</button>\r
        </div>\r
        <div class="row" style="gap: 7px; margin-top: 2px">\r
          <button class="btn-ghost" id="skew-reset">归零</button>\r
          <button class="btn-ghost" id="skew-sync">读取选中图层</button>\r
        </div>\r
        <div class="hint">以图层中心为锚点做真正的斜切（竖直边 / 水平边各自倾斜），并保留图层原有旋转。总斜切量 = α + β —— 两个角度方向相反时会互相抵消（结果看起来像旋转）。</div>\r
      </div>\r
      <button class="btn btn-primary" id="skew-apply">应用斜切到选中图层</button>\r
      <div class="status" id="skew-status"></div>\r
      <div class="sp-note" id="sp-note"></div>\r
    </section>\r
\r
    <!-- ============ ④ 导出压缩 ============ -->\r
    <section class="panel" id="export" data-page-node-id="kTM7H70jkioCrkb87FKl3w">\r
      <div class="card" data-page-node-id="uhMJAcehrIVcBfY3yTXAHe">\r
        <div class="card-head">导出设置<button class="btn-ghost" id="exp-add" aria-label="新增导出设置" title="新增导出设置" style="margin-left:auto">＋</button></div>\r
        <div id="exp-rows"></div>\r
        <template id="exp-template">\r
          <div class="exp-row">\r
            <div class="exp-controls">\r
              <select class="exp-scale" aria-label="导出倍数"></select>\r
              <select class="exp-format" aria-label="导出格式"><option>PNG</option><option value="JPG">JPEG</option><option value="WEBP">WebP</option></select>\r
              <button class="btn-ghost exp-options" title="压缩设置" aria-label="压缩设置" aria-expanded="false">···</button>\r
              <button class="btn-ghost exp-remove" title="移除此项" aria-label="移除此项">−</button>\r
            </div>\r
            <div class="exp-details" hidden>\r
              <label>图片质量 <output>0.9</output><input class="exp-quality" type="range" min="0.1" max="1" step="0.01" value="0.9"></label>\r
            </div>\r
          </div>\r
        </template>\r
      </div>\r
\r
      <button class="btn btn-primary" id="export-btn" data-page-node-id="Um8sfnLK0WnPQ1c8G9llha">批量导出选中节点</button>\r
      <div class="status" id="exp-status" data-page-node-id="FayylJw8P0qtdWUTW6hr8R"></div>\r
      <div class="card" style="margin-top: 10px">\r
        <div class="card-head"><span class="dot"></span>保存规则</div>\r
        <div class="hint" style="margin-top: 0">\r
          路径规则与 Figma 一致：图层名里的 <b>/</b> 表示新建一层文件夹，祖先图层名作为更外层目录。<br>\r
          例：画框 <b>0911</b> → 图层 <b>1555/HR面霜-11主图-1</b><br>\r
          　→ 保存为 <b>0911/1555/HR面霜-11主图-1.jpg</b>\r
        </div>\r
        <div class="hint" style="margin-top: 6px">\r
          · 导出 <b>1 张</b>图片：先选文件夹，按规则自动建子目录后直接存图片。<br>\r
          · 导出 <b>多张</b>图片：自动保存为一个 ZIP 压缩包，包内保留图层目录结构。<br>\r
          · 点每行的「···」调整图片质量（0.1～1，默认 0.9）。\r
        </div>\r
      </div>\r
    </section>\r
  </main>\r
\r
  <script>\r
    // Shared color panel: font colors, paints, shadows and gradient stops.\r
    const blendOptions = [\r
      ['NORMAL','正常'],['DARKEN','变暗'],['MULTIPLY','正片叠底'],['COLOR_BURN','颜色加深'],['LINEAR_BURN','线性加深'],\r
      ['LIGHTEN','变亮'],['SCREEN','滤色'],['COLOR_DODGE','颜色减淡'],['LINEAR_DODGE','线性减淡'],\r
      ['OVERLAY','叠加'],['SOFT_LIGHT','柔光'],['HARD_LIGHT','强光'],['DIFFERENCE','差值'],['EXCLUSION','排除'],\r
      ['HUE','色相'],['SATURATION','饱和度'],['COLOR','颜色'],['LUMINOSITY','明度'],\r
    ];\r
    let colorPanel = null, colorTarget = null, colorReturnFocus = null;\r
    let colorHSV = { h: 0, s: 0, v: 0 };\r
    function blendSelect(id) {\r
      const select = document.createElement('select');\r
      if (id) select.id = id;\r
      select.setAttribute('aria-label', '混合模式');\r
      blendOptions.forEach(([value, label]) => select.add(new Option(label, value)));\r
      return select;\r
    }\r
    function installBlendDropdown(select) {\r
      select.style.display = 'none';\r
      const root = document.createElement('div');\r
      root.className = 'dd blend-dd'; root.dataset.target = select.id;\r
      root.innerHTML = '<button type="button" class="dd-trigger" aria-label="混合模式"><span class="dd-current"></span><span class="dd-caret">⌄</span></button><div class="dd-pop"><div class="dd-head">混合模式</div><div class="dd-list"></div></div>';\r
      select.after(root);\r
      ddRegistry[select.id] = initDropdown(root, { keepColorPanel: true, floating: true });\r
      select.addEventListener('change', () => ddRegistry[select.id].syncDisplay());\r
      return root;\r
    }\r
    function colorAlpha(input) {\r
      if (input.id === 'fill-color' || input.id === 'stroke-color') return paintUI[input.id.split('-')[0]].opacity;\r
      return input.dataset.alpha == null ? 1 : Number(input.dataset.alpha);\r
    }\r
    function colorBlend(input) {\r
      if (input.id === 'fill-color' || input.id === 'stroke-color') return paintUI[input.id.split('-')[0]].blendMode || 'NORMAL';\r
      return input.dataset.blend || 'NORMAL';\r
    }\r
    function refreshColorChip(input) {\r
      const button = input._colorButton;\r
      if (!button) return;\r
      if (button.classList.contains('color-chip')) {\r
        const rgb = hexToRgb(input.value);\r
        button.querySelector('i').style.background = 'rgba(' + [rgb.r*255,rgb.g*255,rgb.b*255,colorAlpha(input)].join(',') + ')';\r
        button.querySelector('span').textContent = input.value.toUpperCase() + ' · ' + Math.round(colorAlpha(input)*100) + '%';\r
        button.setAttribute('aria-label', button.dataset.label + ' ' + button.querySelector('span').textContent);\r
        return;\r
      }\r
      button.querySelector('.hex-value').value = input.value.toUpperCase();\r
      if (input._alphaInput) input._alphaInput.value = Math.round(colorAlpha(input)*10000)/100;\r
      if (input._blendInput) {\r
        input._blendInput.value = colorBlend(input);\r
        if (ddRegistry[input._blendInput.id]) ddRegistry[input._blendInput.id].syncDisplay();\r
      }\r
    }\r
    let colorControlId = 0;\r
    function installColorControl(input, label) {\r
      if (input._colorButton) return;\r
      const font = input.id === 'cn-color' || input.id === 'en-color';\r
      const paint = input.id === 'fill-color' || input.id === 'stroke-color';\r
      if (font) {\r
        const button = document.createElement('button'); button.type = 'button'; button.className = 'color-chip'; button.dataset.label = label;\r
        button.setAttribute('aria-haspopup', 'dialog'); button.innerHTML = '<i></i><span></span>';\r
        input.after(button); input._colorButton = button;\r
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');\r
        Object.defineProperty(input, 'value', { configurable:true, get() { return descriptor.get.call(this); }, set(value) { descriptor.set.call(this,value); refreshColorChip(this); } });\r
        input.addEventListener('input', () => refreshColorChip(input));\r
        button.addEventListener('click', () => openColorPanel(input,button)); refreshColorChip(input); return;\r
      }\r
      const button = document.createElement('div');\r
      button.className = 'native-color-controls';\r
      input.before(button); input.type = 'color'; input.setAttribute('aria-label', label); button.append(input); input._colorButton = button;\r
      const hex = document.createElement('input'); hex.type = 'text'; hex.className = 'hex-value'; hex.maxLength = 7; hex.spellcheck = false;\r
      hex.setAttribute('aria-label', label + ' HEX'); button.append(hex);\r
      const commitHex = () => {\r
        const value = hex.value.trim();\r
        if (!/^#?[0-9a-f]{6}$/i.test(value)) { hex.setAttribute('aria-invalid','true'); return; }\r
        hex.removeAttribute('aria-invalid'); input.value = '#' + value.replace(/^#/, ''); input.dispatchEvent(new Event('input', { bubbles:true }));\r
      };\r
      hex.addEventListener('change', commitHex);\r
      hex.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitHex(); } });\r
      if (!font) {\r
        const alpha = document.createElement('label'); alpha.className = 'alpha-value';\r
        const number = document.createElement('input'); number.type = 'number'; number.min = 0; number.max = 100; number.step = 0.1;\r
        number.setAttribute('aria-label', label + '不透明度'); number.title = '不透明度'; alpha.append(number, '%'); button.append(alpha); input._alphaInput = number;\r
        number.addEventListener('input', () => {\r
          if (number.value === '' || !Number.isFinite(number.valueAsNumber)) return;\r
          const value = Math.min(100,Math.max(0,number.valueAsNumber))/100;\r
          if (paint) paintUI[input.id.split('-')[0]].opacity = value;\r
          else input.dataset.alpha = value;\r
          input.dispatchEvent(new Event('input', { bubbles:true }));\r
          if (paint) renderGradient(input.id.split('-')[0]);\r
        });\r
        if (!paint && input.dataset.stop !== 'true') {\r
          const blend = blendSelect('color-blend-' + (++colorControlId)); button.append(blend); input._blendInput = blend; installBlendDropdown(blend);\r
          blend.addEventListener('change', () => { input.dataset.blend = blend.value; input.dispatchEvent(new Event('input', { bubbles:true })); });\r
        }\r
      }\r
      // Keep swatches synchronized when detection or preset loading assigns .value.\r
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');\r
      Object.defineProperty(input, 'value', {\r
        configurable: true, get() { return descriptor.get.call(this); },\r
        set(value) { descriptor.set.call(this, value); refreshColorChip(this); },\r
      });\r
      input.addEventListener('input', () => refreshColorChip(input));\r
      refreshColorChip(input);\r
    }\r
    function readColorValue(id) {\r
      const input = document.getElementById(id);\r
      return { ...hexToRgb(input.value), a: colorAlpha(input), blendMode: colorBlend(input) };\r
    }\r
    function setColorValue(id, color) {\r
      const input = document.getElementById(id);\r
      input.dataset.alpha = color.a == null ? 1 : color.a;\r
      input.dataset.blend = color.blendMode || 'NORMAL';\r
      input.value = rgbToHex(color);\r
    }\r
    function rgbHSV(hex) {\r
      const { r,g,b } = hexToRgb(hex), max = Math.max(r,g,b), min = Math.min(r,g,b), d = max-min;\r
      let h = 0;\r
      if (d) h = max === r ? ((g-b)/d)%6 : max === g ? (b-r)/d+2 : (r-g)/d+4;\r
      return { h: (h*60+360)%360, s: max ? d/max : 0, v: max };\r
    }\r
    function hsvHex() {\r
      const { h,s,v } = colorHSV, c = v*s, x = c*(1-Math.abs((h/60)%2-1)), m = v-c;\r
      const sectors = [[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]];\r
      return '#' + sectors[Math.floor(h/60)%6].map(n => Math.round((n+m)*255).toString(16).padStart(2,'0')).join('');\r
    }\r
    function updateColorPanel(write) {\r
      if (!colorTarget) return;\r
      const spectrum = colorPanel.querySelector('.color-spectrum');\r
      spectrum.style.setProperty('--hue', colorHSV.h);\r
      spectrum.querySelector('i').style.left = colorHSV.s*100 + '%';\r
      spectrum.querySelector('i').style.top = (1-colorHSV.v)*100 + '%';\r
      if (write) {\r
        colorTarget.value = hsvHex();\r
        colorTarget.dispatchEvent(new Event('input', { bubbles:true }));\r
      }\r
      colorPanel.querySelector('#picker-hex').value = colorTarget.value.toUpperCase();\r
      colorPanel.querySelector('#picker-hue').value = colorHSV.h;\r
      colorPanel.querySelector('#picker-alpha').value = Math.round(colorAlpha(colorTarget)*10000)/100;\r
      colorPanel.querySelector('#picker-blend').value = colorBlend(colorTarget);\r
      ddRegistry['picker-blend'].syncDisplay();\r
    }\r
    function renderColorSamples(samples) {\r
      if (!colorPanel) return;\r
      const box = colorPanel.querySelector('.color-samples');\r
      box.innerHTML = '';\r
      if (!samples || !samples.length) { box.innerHTML = '<span class="color-samples-empty">请先选中带有填充、描边或效果的图层</span>'; return; }\r
      samples.forEach(sample => {\r
        const swatch = document.createElement('button'); swatch.type = 'button'; swatch.className = 'color-sample';\r
        swatch.title = sample.label || 'Figma 颜色'; swatch.setAttribute('aria-label', '使用 ' + swatch.title);\r
        swatch.style.background = \`rgba(\${Math.round(sample.r * 255)},\${Math.round(sample.g * 255)},\${Math.round(sample.b * 255)},\${sample.a == null ? 1 : sample.a})\`;\r
        swatch.addEventListener('click', () => {\r
          if (!colorTarget) return;\r
          colorTarget.value = rgbToHex(sample);\r
          colorTarget.dataset.alpha = sample.a == null ? 1 : Number(sample.a);\r
          colorTarget.dataset.blend = sample.blendMode || 'NORMAL';\r
          if (colorTarget.id === 'fill-color' || colorTarget.id === 'stroke-color') {\r
            const key = colorTarget.id.split('-')[0]; paintUI[key].opacity = Number(colorTarget.dataset.alpha); paintUI[key].blendMode = colorTarget.dataset.blend; syncPaintProperties(key); renderGradient(key);\r
          }\r
          colorTarget.dispatchEvent(new Event('input', { bubbles: true })); updateColorPanel(false);\r
        });\r
        box.append(swatch);\r
      });\r
    }\r
    function closeColorPanel() {\r
      if (!colorPanel || colorPanel.hidden) return;\r
      if (ddRegistry['picker-blend']) ddRegistry['picker-blend'].close();\r
      colorPanel.hidden = true; colorTarget = null;\r
      if (colorReturnFocus && colorReturnFocus.isConnected) colorReturnFocus.focus();\r
      colorReturnFocus = null;\r
    }\r
    function openColorPanel(input, button) {\r
      closeAllPickers();\r
      if (!colorPanel) {\r
        colorPanel = document.createElement('div'); colorPanel.className = 'color-dialog'; colorPanel.hidden = true;\r
        colorPanel.innerHTML = \`<div class="color-panel" role="dialog" aria-modal="true" aria-labelledby="picker-title">\r
          <header><span id="picker-title">颜色</span><button type="button" aria-label="关闭颜色面板">×</button></header>\r
          <div class="color-spectrum" aria-hidden="true"><i></i></div>\r
          <div class="color-samples" aria-label="Figma 中已有的颜色"><span class="color-samples-empty">正在读取选区颜色…</span></div>\r
          <button type="button" class="native-eyedropper" title="吸管取色" aria-label="吸管取色" hidden><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m9 6 2 2"/><path d="m16 5-1.5 1.5"/><path d="m22 2-7 7"/><path d="m21 3 1 1"/><path d="m12 9 3 3"/></svg></button>\r
          <input id="picker-hue" class="color-hue" type="range" min="0" max="359" aria-label="色相" />\r
          <div class="color-fields"><label>HEX<input id="picker-hex" spellcheck="false" maxlength="7" /></label>\r
          <label>不透明度 %<input id="picker-alpha" type="number" min="0" max="100" step="0.1" /></label></div>\r
          <select id="picker-blend" aria-label="混合模式"></select>\r
          <div class="hint">按 Enter 确认颜色，点击应用后写入图层</div></div>\`;\r
        document.body.append(colorPanel);\r
        const select = colorPanel.querySelector('#picker-blend');\r
        blendOptions.forEach(([v,l]) => select.add(new Option(l,v)));\r
        installBlendDropdown(select);\r
        const applyNativeColor = value => {\r
          if (!colorTarget) return;\r
          colorTarget.value = value.toUpperCase();\r
          colorTarget.dispatchEvent(new Event('input', { bubbles:true }));\r
          colorHSV = rgbHSV(colorTarget.value);\r
          updateColorPanel(false);\r
        };\r
        colorPanel.querySelector('.native-eyedropper').addEventListener('click', async e => {\r
          const target = colorTarget, trigger = e.currentTarget;\r
          if (!target || trigger.disabled || typeof window.EyeDropper !== 'function') return;\r
          trigger.disabled = true;\r
          try {\r
            const result = await new window.EyeDropper().open();\r
            if (colorTarget === target && !colorPanel.hidden && result && result.sRGBHex) applyNativeColor(result.sRGBHex);\r
          } catch (error) {\r
            if (colorTarget === target && !colorPanel.hidden && error.name !== 'AbortError') {\r
              colorPanel.querySelector('.hint').textContent = '当前环境无法启动吸管取色';\r
            }\r
          } finally {\r
            trigger.disabled = false;\r
          }\r
        });\r
        colorPanel.querySelector('header button').addEventListener('click', closeColorPanel);\r
        colorPanel.querySelector('.color-samples').addEventListener('click', e => e.stopPropagation());\r
        colorPanel.addEventListener('click', e => { if (e.target === colorPanel) closeColorPanel(); });\r
        colorPanel.addEventListener('keydown', e => {\r
          if (e.isComposing || e.keyCode === 229) return;\r
          if (e.key === 'Enter' && !e.target.closest('.blend-dd, .native-eyedropper')) {\r
            e.preventDefault(); e.stopPropagation();\r
            const hex = colorPanel.querySelector('#picker-hex');\r
            if (hex.getAttribute('aria-invalid') === 'true') {\r
              hex.focus(); hex.select();\r
              return;\r
            }\r
            const alpha = colorPanel.querySelector('#picker-alpha');\r
            if (alpha.value === '' || !Number.isFinite(Number(alpha.value))) {\r
              alpha.focus();\r
              return;\r
            }\r
            closeColorPanel();\r
            return;\r
          }\r
          if (e.key === 'Escape') {\r
            e.preventDefault(); e.stopPropagation();\r
            const blendRoot = colorPanel.querySelector('.blend-dd');\r
            if (blendRoot.classList.contains('open')) { ddRegistry['picker-blend'].close(); blendRoot.querySelector('.dd-trigger').focus(); }\r
            else closeColorPanel();\r
          }\r
          if (e.key === 'Tab') {\r
            const controls = [...colorPanel.querySelectorAll('button,input,select')].filter(el => el.getClientRects().length);\r
            const first = controls[0], last = controls[controls.length-1];\r
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }\r
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }\r
          }\r
        });\r
        const spectrum = colorPanel.querySelector('.color-spectrum');\r
        const pick = e => {\r
          const rect = spectrum.getBoundingClientRect();\r
          colorHSV.s = Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));\r
          colorHSV.v = 1-Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height));\r
          updateColorPanel(true);\r
        };\r
        spectrum.addEventListener('pointerdown', e => { spectrum.setPointerCapture(e.pointerId); pick(e); });\r
        spectrum.addEventListener('pointermove', e => { if (spectrum.hasPointerCapture(e.pointerId)) pick(e); });\r
        spectrum.addEventListener('pointerup', e => { if (spectrum.hasPointerCapture(e.pointerId)) spectrum.releasePointerCapture(e.pointerId); });\r
        colorPanel.querySelector('#picker-hue').addEventListener('input', e => { colorHSV.h = Number(e.target.value); updateColorPanel(true); });\r
        const hex = colorPanel.querySelector('#picker-hex');\r
        hex.addEventListener('input', () => {\r
          const value = hex.value.trim().replace(/^#/, '');\r
          const valid = /^[0-9a-f]{6}$/i.test(value);\r
          hex.setAttribute('aria-invalid', String(!valid));\r
          if (!valid) return;\r
          colorTarget.value = '#' + value;\r
          colorHSV = rgbHSV(colorTarget.value);\r
          colorTarget.dispatchEvent(new Event('input', { bubbles:true })); updateColorPanel(false);\r
        });\r
        colorPanel.querySelector('#picker-alpha').addEventListener('input', e => {\r
          const alpha = clampPct(parseFloat(e.target.value))/100;\r
          colorTarget.dataset.alpha = alpha;\r
          if (colorTarget.id === 'fill-color' || colorTarget.id === 'stroke-color') {\r
            const key = colorTarget.id.split('-')[0]; paintUI[key].opacity = alpha; syncPaintProperties(key); renderGradient(key);\r
          }\r
          colorTarget.dispatchEvent(new Event('input', { bubbles:true }));\r
        });\r
        select.addEventListener('change', () => {\r
          colorTarget.dataset.blend = select.value;\r
          if (colorTarget.id === 'fill-color' || colorTarget.id === 'stroke-color') {\r
            const key = colorTarget.id.split('-')[0]; paintUI[key].blendMode = select.value; syncPaintProperties(key);\r
          }\r
          colorTarget.dispatchEvent(new Event('input', { bubbles:true }));\r
        });\r
      }\r
      colorTarget = input; colorReturnFocus = button; colorHSV = rgbHSV(input.value);\r
      colorPanel.querySelector('#picker-title').textContent = button.dataset.label;\r
      colorPanel.querySelector('.native-eyedropper').hidden = typeof window.EyeDropper !== 'function';\r
      colorPanel.querySelector('.hint').textContent = '按 Enter 确认颜色，点击应用后写入图层';\r
      colorPanel.querySelector('.blend-dd').hidden = input.dataset.stop === 'true';\r
      colorPanel.querySelector('#picker-hex').setAttribute('aria-invalid', 'false');\r
      colorPanel.hidden = false; updateColorPanel(false); colorPanel.querySelector('#picker-hex').focus();\r
      colorPanel.querySelector('.color-samples').innerHTML = '<span class="color-samples-empty">正在读取选区颜色…</span>';\r
      send({ type: 'color-samples' });\r
    }\r
    function syncPaintProperties(key) {\r
      const opacity = document.getElementById(key + '-opacity'), blend = document.getElementById(key + '-blend');\r
      if (opacity) opacity.value = Math.round(paintUI[key].opacity*10000)/100;\r
      if (blend) blend.value = paintUI[key].blendMode || 'NORMAL';\r
      if (ddRegistry[key + '-blend']) ddRegistry[key + '-blend'].syncDisplay();\r
      refreshColorChip(document.getElementById(key + '-color'));\r
    }\r
    function readExtraEffects(scheme) {\r
      const innerShadow = {\r
        color: readColorValue('inner-color'), blendMode: colorBlend(document.getElementById('inner-color')),\r
        offsetX: Number(document.getElementById('inner-x').value)||0, offsetY: Number(document.getElementById('inner-y').value)||0,\r
        blur: Math.max(0,Number(document.getElementById('inner-blur').value)||0), spread: Number(document.getElementById('inner-spread').value)||0,\r
      };\r
      const result = {};\r
      for (const [key, cfg] of [['innerShadow',innerShadow],['layerBlur',{ radius: Math.max(0,Number(document.getElementById('layer-blur').value)||0) }],['backgroundBlur',{ radius: Math.max(0,Number(document.getElementById('background-blur').value)||0) }]]) {\r
        const enabled = document.getElementById(key + '-on').checked;\r
        result[key] = enabled || scheme ? cfg : null;\r
        if (scheme) result[key + 'On'] = enabled;\r
      }\r
      return result;\r
    }\r
    function setExtraEffects(value) {\r
      for (const key of ['innerShadow','layerBlur','backgroundBlur']) document.getElementById(key + '-on').checked = !!value[key + 'On'];\r
      const shadow = value.innerShadow || { color:{ r:0,g:0,b:0,a:1 }, blendMode:'NORMAL', offsetX:0,offsetY:0,blur:4,spread:0 };\r
      setColorValue('inner-color', { ...shadow.color, blendMode: shadow.blendMode });\r
      for (const [field, prop] of [['x','offsetX'],['y','offsetY'],['blur','blur'],['spread','spread']]) document.getElementById('inner-' + field).value = shadow[prop] || 0;\r
      syncInnerAngle();\r
      document.getElementById('layer-blur').value = value.layerBlur ? value.layerBlur.radius : 4;\r
      document.getElementById('background-blur').value = value.backgroundBlur ? value.backgroundBlur.radius : 4;\r
    }\r
    function syncStyleCards() {\r
      document.querySelectorAll('.style-grid > .card').forEach(card => {\r
        const toggle = card.querySelector('.switch-row input');\r
        const body = card.querySelector('.style-card-body');\r
        if (!body) return;\r
        if (!toggle.checked && colorTarget && body.contains(colorTarget)) closeColorPanel();\r
        body.hidden = !toggle.checked;\r
        card.classList.toggle('is-collapsed', !toggle.checked);\r
        toggle.setAttribute('aria-expanded', String(toggle.checked));\r
      });\r
    }\r
    function initializeStyleControls() {\r
      const grid = document.createElement('div'); grid.className = 'style-grid';\r
      const fill = document.getElementById('fill-on').closest('.card'); fill.before(grid);\r
      for (const id of ['fill-on','stroke-on','shadow-on','radius-on']) grid.append(document.getElementById(id).closest('.card'));\r
      const card = (id, label, contents) => {\r
        const node = document.createElement('div'); node.className = 'card';\r
        node.innerHTML = '<label class="switch-row"><input type="checkbox" id="' + id + '-on"/><span class="sw"></span><span class="sw-txt">' + label + '</span></label>' + contents;\r
        return node;\r
      };\r
      const inner = card('innerShadow','内阴影', '<div class="row" style="margin-top:10px"><input type="hidden" id="inner-color" value="#000000"/></div><div class="row" style="margin-top:8px">' + [['x','X'],['y','Y'],['blur','模糊'],['spread','扩展']].map(([id,label]) => '<label class="effect-field grow">' + label + '<input type="number" id="inner-' + id + '" value="0"' + (id === 'blur' ? ' min="0"' : '') + '/></label>').join('') + '</div>');\r
      grid.children[2].after(inner);\r
      for (const [id,label,field] of [['layerBlur','图层模糊','layer-blur'],['backgroundBlur','背景模糊','background-blur']]) grid.append(card(id,label,'<label class="effect-field" style="margin-top:10px">半径<input type="number" min="0" id="' + field + '" value="4"/></label>'));\r
      for (const key of ['fill','stroke']) {\r
        const properties = document.createElement('div'); properties.className = 'paint-properties';\r
        const blend = blendSelect(key + '-blend'); properties.append(blend);\r
        document.getElementById(key + '-grad').after(properties);\r
        installBlendDropdown(blend);\r
        blend.addEventListener('change', () => { paintUI[key].blendMode = blend.value; });\r
      }\r
      for (const [id,label] of [['cn-color','中文颜色'],['en-color','英文颜色'],['fill-color','填充颜色'],['stroke-color','描边颜色'],['shadow-color','投影颜色'],['inner-color','内阴影颜色']]) installColorControl(document.getElementById(id), label);\r
      for (const key of ['fill','stroke']) {\r
        const input = document.getElementById(key + '-color');\r
        const properties = document.getElementById(key + '-blend').parentElement;\r
        const alpha = input._alphaInput.parentElement;\r
        properties.prepend(alpha);\r
        input._blendInput = document.getElementById(key + '-blend');\r
        document.getElementById(key + '-solid').querySelector('.hint').remove();\r
        const solidRow = document.getElementById(key + '-solid');\r
        solidRow.style.flexWrap = 'wrap';\r
        solidRow.after(properties);\r
      }\r
      document.querySelectorAll('#shadow-x,#shadow-y,#shadow-blur,#shadow-spread').forEach(input => {\r
        input.setAttribute('aria-label', input.placeholder);\r
        const label = document.createElement('label'); label.className = 'effect-field';\r
        label.textContent = input.placeholder;\r
        input.before(label); label.append(input);\r
        if (input.id === 'shadow-blur') input.min = 0;\r
      });\r
      // One consistent collapsed header; retain values while the settings are hidden.\r
      Array.from(grid.children).forEach(card => {\r
        const header = card.querySelector('.switch-row');\r
        const toggle = header.querySelector('input');\r
        const body = document.createElement('div');\r
        body.className = 'style-card-body'; body.id = toggle.id + '-settings';\r
        Array.from(card.childNodes).forEach(child => { if (child !== header) body.append(child); });\r
        card.append(body);\r
        toggle.setAttribute('aria-controls', body.id);\r
        toggle.addEventListener('change', () => {\r
          closeAllPickers(); syncStyleCards();\r
          for (const key of ['fill','stroke']) if (document.getElementById(key + '-on').checked) renderGradient(key);\r
        });\r
      });\r
      syncStyleCards();\r
\r
    }\r
\r
    const $ = (s) => document.querySelector(s);\r
    let activeTab = 'font';   // 当前激活标签页，用于决定「识别」读哪类节点\r
    const ddRegistry = {};    // 通用下拉组件实例表，按目标 select 的 id 索引\r
    const fontSel = { cn: null, en: null };   // 中/英文字体的真实取值状态（方案保存以它为准）\r
    let symbolFontSide = null;                // null = 兼容旧规则，或显式指定 cn/en\r
    // 字体混排的等待守卫：主进程若长时间不回包（例如字体加载卡住），\r
    // 必须主动告诉用户，否则状态栏会永远停在「应用中…」，看起来就是按钮坏了。\r
    let fontGuard = null;\r
\r
    // 收起所有弹层（方案预设 / 批量样式预设 / 通用下拉）\r
    function closeAllPickers() {\r
      closeColorPanel();\r
      closePresetPop();\r
      closeStylePop();\r
      Object.values(ddRegistry).forEach(dropdown => dropdown.close());\r
    }\r
\r
    // ---- 标签页切换 ----\r
    document.querySelectorAll('.tab-btn').forEach((btn) => {\r
      btn.addEventListener('click', () => {\r
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));\r
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));\r
        btn.classList.add('active');\r
        document.getElementById(btn.dataset.tab).classList.add('active');\r
        activeTab = btn.dataset.tab;\r
        closeAllPickers();\r
        detectActive();   // 切到对应页时，自动识别当前选中图层并回填表单\r
      });\r
    });\r
\r
    // ---- 与插件主进程通信 ----\r
    function send(msg) { parent.postMessage({ pluginMessage: msg }, '*'); }\r
\r
    const copyText = $('#copy-text'), copyLine = $('#copy-line');\r
    let copyRequest = 0, copyRows = [], copyBusy = false, copyTimer, composingCopy = false;\r
    let copyRefreshPending = false;\r
    function readCopy() {\r
      if (composingCopy) { copyRefreshPending = true; return; }\r
      saveCopy();\r
      if (copyBusy) { copyRefreshPending = true; return; }\r
      copyRefreshPending = false;\r
      clearTimeout(copyTimer);\r
      copyText.disabled = copyLine.disabled = true;\r
      copyBusy = false;\r
      send({ type: 'read-copy', request: ++copyRequest });\r
    }\r
    function showCopyLine() {\r
      const row = copyRows.find(r => r.id === copyLine.value);\r
      copyText.value = row?.text || '';\r
      copyText.disabled = !row;\r
    }\r
    function saveCopy() {\r
      const row = copyRows.find(r => r.id === copyLine.value);\r
      if (!row || composingCopy || copyBusy || copyText.disabled || row.text === copyText.value) return;\r
      copyBusy = true;\r
      copyLine.disabled = true;\r
      send({ type: 'write-copy', request: copyRequest, id: row.id, previous: row.text, value: copyText.value });\r
    }\r
    copyLine.onchange = showCopyLine;\r
    copyText.oninput = () => {\r
      clearTimeout(copyTimer);\r
      copyLine.disabled = true;\r
      if (!composingCopy) copyTimer = setTimeout(() => { saveCopy(); if (!copyBusy) copyLine.disabled = false; }, 450);\r
    };\r
    copyText.oncompositionstart = () => { composingCopy = true; clearTimeout(copyTimer); };\r
    copyText.oncompositionend = () => { composingCopy = false; if (copyRefreshPending) readCopy(); else copyText.oninput(); };\r
    copyText.onblur = saveCopy;\r
    function parseRenderedRows(svg, text) {\r
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');\r
      if (doc.querySelector('parsererror')) throw Error('无法解析文字分行');\r
      const rows = [];\r
      const spans = [];\r
      for (const root of doc.querySelectorAll('text')) {\r
        if (root.closest('defs,mask,clipPath')) continue;\r
        const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);\r
        while (walker.nextNode()) {\r
          const node = walker.currentNode;\r
          const value = node.nodeValue.replace(/[\\r\\n\\u2028\\u2029]+$/u, '');\r
          if (!value.trim()) continue;\r
          const pos = node.parentElement;\r
          const coord = attr => parseFloat(pos.closest('[' + attr + ']')?.getAttribute(attr)) || 0;\r
          let point = new DOMPoint(coord('x'), coord('y'));\r
          for (let el = pos; el && el !== doc.documentElement; el = el.parentElement) {\r
            const transform = el.transform?.baseVal?.consolidate();\r
            if (transform) point = point.matrixTransform(transform.matrix);\r
          }\r
          const size = parseFloat(pos.closest('[font-size]')?.getAttribute('font-size')) || 12;\r
          spans.push({ value, x:point.x, y:point.y, size });\r
        }\r
      }\r
      // SVG paint order may group the same font across multiple visual lines.\r
      const bands = [];\r
      for (const span of spans.sort((a,b) => a.y - b.y)) {\r
        const last = bands[bands.length - 1];\r
        if (last && span.y - last[0].y <= Math.min(span.size, last[0].size) * 0.25) last.push(span);\r
        else bands.push([span]);\r
      }\r
      let cursor = 0;\r
      for (const band of bands) {\r
        const runs = band.sort((a,b) => a.x - b.x);\r
        let row;\r
        for (const span of runs) {\r
          const index = text.indexOf(span.value, cursor);\r
          const gap = text.slice(cursor, index);\r
          if (index < 0 || /\\S/.test(gap)) throw Error('无法确认当前文字的分行位置');\r
          if (!row || /[\\r\\n\\u2028\\u2029]/.test(gap)) {\r
            row = { start:index, end:index, x:span.x, baseline:span.y };\r
            rows.push(row);\r
          }\r
          cursor = row.end = index + span.value.length;\r
        }\r
      }\r
      if (!rows.length || /\\S/.test(text.slice(cursor))) throw Error('无法读取完整分行');\r
      return rows;\r
    }\r
    window.onmessage = async (e) => {\r
      const msg = e.data.pluginMessage;\r
      if (!msg) return;\r
      if (msg.type === 'parse-rendered-rows') {\r
        try { send({ type: 'rendered-rows', id: msg.id, rows: parseRenderedRows(msg.svg, msg.text) }); }\r
        catch (e) { send({ type: 'rendered-rows', id: msg.id, error: String(e.message || e) }); }\r
        return;\r
      }\r
\r
      if (msg.type === 'copy-lines' && msg.request === copyRequest) {\r
        const old = copyLine.value;\r
        copyRows = msg.lines;\r
        copyLine.replaceChildren(...copyRows.map((r, i) => new Option((i + 1) + ' · ' + (r.text || r.name).slice(0, 40), r.id)));\r
        if (copyRows.some(r => r.id === old)) copyLine.value = old;\r
        copyLine.hidden = copyRows.length < 2;\r
        copyLine.disabled = false;\r
        showCopyLine();\r
      }\r
      if (msg.type === 'copy-written' && msg.request === copyRequest) {\r
        copyBusy = false;\r
        copyLine.disabled = false;\r
        if (msg.error) { $('#font-status').textContent = msg.error; copyText.disabled = true; readCopy(); }\r
        else {\r
          const index = copyRows.findIndex(r => r.id === msg.id);\r
          if (index >= 0) {\r
            copyRows[index].text = msg.value;\r
            copyLine.options[index].text = (index + 1) + ' · ' + (msg.value || copyRows[index].name).slice(0, 40);\r
          }\r
          $('#font-status').textContent = '文案已更新';\r
          if (copyRefreshPending) readCopy(); else saveCopy();\r
        }\r
      }\r
\r
      // 字体库到达只更新字体数据，不再顺带触发识别\r
      // （旧写法把 detectActive() 挂在这里，等于「识别」被字体库拖住，\r
      //   表现为插件打开后要等字体列表回来才能用）\r
      if (msg.type === 'fonts-list') applyFontList(msg);\r
      if (msg.type === 'reflection-presets-result') rlResult(msg);\r
      if (msg.type === 'reflect-info') rfAccept(msg);\r
      if (msg.type === 'selection-changed') {\r
        closeRestorePrompt();\r
        selectedVisualFrame = null;\r
        detectActive();\r
      }\r
      if (msg.type === 'detect-font-result') fillFontFromDetect(msg);\r
      if (msg.type === 'detect-style-result') fillStyleFromDetect(msg);\r
      if (msg.type === 'color-samples') renderColorSamples(msg.samples || []);\r
      if (msg.type === 'detect-skew-result') {\r
        if (msg.empty) {\r
          $('#skew-status').textContent = '未选中可斜切的图层';\r
        } else {\r
          setSkew(msg.skewX || 0, msg.skewY || 0);\r
          const rot = msg.rotation || 0;\r
          $('#skew-status').textContent = rot\r
            ? '已读取（图层本身含 ' + rot + '° 旋转）'\r
            : '已读取选中图层';\r
        }\r
      }\r
      if (msg.type === 'skew-done') {\r
        $('#skew-status').textContent = msg.applied\r
          ? '已应用斜切：' + msg.applied + ' 个图层'\r
          : '未能应用：图层被锁定或受自动布局约束';\r
      }\r
      if (msg.type === 'font-mixer-start') onFontMixStart(msg);\r
      if (msg.type === 'font-mixer-done') showFontMixResult(msg);\r
      if (msg.type === 'bulk-styles-done') showStyleResult(msg);\r
      if (msg.type === 'visual-center-done') {\r
        $('#visual-center').disabled = $('#symbol-superscript').disabled = false;\r
        $('#font-status').textContent = msg.message;\r
        $('#visual-actions').hidden = !msg.editable;\r
      }\r
      if (msg.type === 'visual-selection' || msg.type === 'visual-center-done') {\r
        if (restoreFrameId && restoreFrameId !== msg.frameId) closeRestorePrompt();\r
        selectedVisualFrame = msg.editable ? msg.frameId : null;\r
        $('#visual-actions').hidden = !msg.editable;\r
      }\r
      if (msg.type === 'auto-kerning-done') $('#font-status').textContent = msg.empty ? '未选中文本' : ('已调整 ' + msg.applied + ' 处字符对' + (msg.failed ? '，失败 ' + msg.failed + ' 个文本' : ''));\r
      if (msg.type === 'export-chunk') chunkChain = chunkChain.then(() => handleChunk(msg)).catch(() => {\r
        encodingFailures.push(msg.path + '.' + msg.format.toLowerCase() + '（编码失败）');\r
      });\r
      if (msg.type === 'export-done') {\r
        try { await finalizeExport(msg); } finally { exportBusy = false; updateExportButton(); }\r
      }\r
      if (msg.type === 'storage-data') applyStoredPresets(msg.data);\r
    };\r
    // 识别选中图层**不依赖字体库** → 立刻发出。\r
    // 面板一打开就能回填中英字体 / 字号 / 字色，不再出现「插件开着却要等一会才能用」。\r
    detectActive();\r
    send({ type: 'storage-load' });   // 从插件存储（clientStorage）读回已保存的方案\r
    // 字体库体积大、加载慢（listAvailableFontsAsync 在字体装得多的机器上可达数秒），\r
    // 启动即异步读取设备字体列表；延后到当前脚本初始化完成，避免变量未初始化。\r
    setTimeout(requestFontList, 0);\r
    // Observe natural content size, including changes after selection and tab switches.\r
    let lastWindowHeight = 0;\r
    let fontWindowHeight = 0;\r
    const fitWindow = () => {\r
      const height = Math.ceil(document.body.getBoundingClientRect().height);\r
      if (activeTab === 'font') fontWindowHeight = height;\r
      const desired = Math.max(height, fontWindowHeight);\r
      if (desired !== lastWindowHeight) {\r
        lastWindowHeight = desired;\r
        send({ type: 'resize', height: desired });\r
      }\r
    };\r
    const sizeObserver = new ResizeObserver(fitWindow);\r
    sizeObserver.observe(document.body);\r
    sizeObserver.observe(document.querySelector('main'));\r
    fitWindow();\r
\r
    $('#symbol-superscript').onclick = () => {\r
      $('#visual-center').disabled = $('#symbol-superscript').disabled = true;\r
      $('#font-status').textContent = '正在识别符号…';\r
      send({ type: 'symbol-superscript' });\r
    };\r
    $('#visual-center').onclick = () => {\r
      $('#visual-center').disabled = $('#symbol-superscript').disabled = true;\r
      $('#font-status').textContent = '正在测量字形…';\r
      send({ type: 'visual-center' });\r
    };\r
    let selectedVisualFrame = null;\r
    let restoreFrameId = null;\r
    let restoreTimer;\r
    const restoreButton = $('[data-visual="restore"]');\r
    const restoreHint = '还原将移除结果画框，包括修改的文案和新增图层。';\r
    function closeRestorePrompt() {\r
      restoreFrameId = null;\r
      clearTimeout(restoreTimer);\r
      restoreButton.textContent = '还原原文';\r
      if ($('#font-status').textContent === restoreHint) $('#font-status').textContent = '';\r
    }\r
    document.querySelectorAll('[data-visual]').forEach(button => {\r
      button.onclick = () => {\r
        if (button.dataset.visual === 'restore') {\r
          if (!selectedVisualFrame) return;\r
          if (restoreFrameId === selectedVisualFrame) {\r
            send({ type: 'visual-center', action: 'restore', frameId: restoreFrameId });\r
            closeRestorePrompt();\r
            return;\r
          }\r
          restoreFrameId = selectedVisualFrame;\r
          button.textContent = '确认还原';\r
          $('#font-status').textContent = restoreHint;\r
          restoreTimer = setTimeout(closeRestorePrompt, 8000);\r
        } else {\r
          closeRestorePrompt();\r
          send({ type: 'visual-center', action: button.dataset.visual });\r
        }\r
      };\r
    });\r
    $('#kerning-apply').addEventListener('click', () => { const parsed = parseFloat($('#kerning-outer').value); $('#font-status').textContent = '处理中…'; send({ type: 'auto-kerning', pairedOuterValue: Number.isFinite(parsed) ? parsed : -45 }); });\r
\r
    // 主进程回传的持久化方案：以它为准覆盖内存态并重绘\r
    function applyStoredPresets(data) {\r
      const d = data || {};\r
      if (Array.isArray(d.fontPresets)) {\r
        fontPresets = d.fontPresets;\r
        lsWrite(PK, fontPresets);\r
        renderPresetPop();\r
      }\r
      if (Array.isArray(d.stylePresets)) {\r
        stylePresets = d.stylePresets;\r
        lsWrite(SPK, stylePresets);\r
        renderStylePresetPop();\r
      }\r
    }\r
\r
    // 按当前标签页，请求主进程识别选中的图层\r
    const wrapAngle = a => ((a % 360) + 360) % 360;\r
    const roundAngle = a => Math.round(a*10)/10;\r
    function angleControl(input, title, initial, change, limited=false) {\r
      const group = document.createElement('div');\r
      group.className = 'angle-control';\r
      input.before(group);\r
      const label = document.createElement('label');\r
      label.htmlFor = input.id;\r
      label.textContent = title + ' (°)';\r
      const dial = document.createElement('div');\r
      dial.className = 'angle-dial';\r
      dial.title = '拖动调整角度，按住 Shift 每 15° 吸附';\r
      dial.setAttribute('aria-hidden','true');\r
      group.append(label,input,dial);\r
      input.step = 'any';\r
      const bound = a => limited ? Math.max(-60,Math.min(60,a)) : wrapAngle(a);\r
      let value, point;\r
      function set(a, emit=false, typing=false) {\r
        value = bound(a);\r
        dial.style.setProperty('--deg',value+'deg');\r
        if (!typing) input.value = roundAngle(value);\r
        if (emit) change(value);\r
      }\r
      function drag(snap) {\r
        const a = Math.atan2(point.y,point.x)*180/Math.PI;\r
        set(snap ? Math.round(a/15)*15 : roundAngle(a),true);\r
      }\r
      function move(e) {\r
        if (!dial.hasPointerCapture(e.pointerId)) return;\r
        const rect = dial.getBoundingClientRect();\r
        const x=e.clientX-rect.left-rect.width/2, y=e.clientY-rect.top-rect.height/2;\r
        if (Math.hypot(x,y)<2) return;\r
        point = {x,y};\r
        drag(e.shiftKey);\r
      }\r
      dial.onpointerdown = e => {\r
        if (e.button || !e.isPrimary) return;\r
        e.preventDefault();\r
        input.blur();\r
        dial.setPointerCapture(e.pointerId);\r
        move(e);\r
      };\r
      dial.onpointermove = move;\r
      dial.onpointerup = () => { point=null; };\r
      dial.onlostpointercapture = () => { point=null; };\r
      for (const event of ['keydown','keyup']) window.addEventListener(event,e=>{\r
        if (point && e.key==='Shift') drag(event==='keydown');\r
      });\r
      input.oninput = () => { if (input.value!=='') set(+input.value,true,true); };\r
      input.onblur = () => set(value);\r
      input.onkeydown = e => {\r
        if (e.key==='Enter') input.blur();\r
        if (!['ArrowUp','ArrowDown'].includes(e.key)) return;\r
        e.preventDefault();\r
        const sign = e.key==='ArrowUp'?1:-1;\r
        set(e.shiftKey ? sign*(Math.floor(sign*value/15)+1)*15 : roundAngle(value+sign),true);\r
      };\r
      set(initial);\r
      return set;\r
    }\r
    function shadowDial(key, name) {\r
      const x = $('#'+key+'-x'), y = $('#'+key+'-y');\r
      const input = document.createElement('input');\r
      input.type='number';\r
      input.id=key+'-angle';\r
      input.title='偏移量为零时，调整角度默认使用 4 px 距离';\r
      x.closest('.row').after(input);\r
      let distance;\r
      const set = angleControl(input,name,90,a=>{\r
        const rad = a*Math.PI/180;\r
        const length = distance || 4;\r
        x.value = +(length*Math.cos(rad)).toFixed(4);\r
        y.value = +(length*Math.sin(rad)).toFixed(4);\r
      });\r
      const sync = () => {\r
        distance = Math.hypot(+x.value,+y.value);\r
        set(distance ? Math.atan2(+y.value,+x.value)*180/Math.PI : 90);\r
      };\r
      x.addEventListener('input',sync);\r
      y.addEventListener('input',sync);\r
      sync();\r
      return sync;\r
    }\r
\r
    // 倒影预览只使用选中图层的缩略图，提交时才创建原生图层。\r
    let rfToken = 0, rfSource = {};\r
    const rfFields = [\r
      ['opacity','不透明度',0,100,'%'], ['length','长度',1,100,'%'],\r
      ['gap','间距',-100,200,'px'], ['blur','模糊',0,50,'px'], ['fade','渐隐范围',1,100,'%']\r
    ];\r
    const rfPresets = {经典:[40,60,0,0,100],柔和:[25,50,2,4,100],镜面:[70,100,0,0,30],\r
      悬浮:[30,45,16,6,100],微弱:[15,30,0,2,100]};\r
    const rf = {angle:90};\r
    const rfAngle = angleControl($('#rf-angle'),'倒影角度',90,a=>{ rf.angle=a; rfDraw(); });\r
    function rfDraw() {\r
      const rad = rf.angle*Math.PI/180, x = Math.cos(rad), y = Math.sin(rad);\r
      const w = rfSource.w || 130, h = rfSource.h || 38;\r
      const span = Math.abs(x)*w+Math.abs(y)*h;\r
      const dx = x*(span+rf.gap), dy = y*(span+rf.gap);\r
      const a = 1-2*x*x, b = -2*x*y;\r
      const rw = Math.abs(a)*w+Math.abs(b)*h, rh = Math.abs(b)*w+Math.abs(a)*h;\r
      const left = Math.min(-w/2,dx-rw/2), top = Math.min(-h/2,dy-rh/2);\r
      const width = Math.max(w/2,dx+rw/2)-left, height = Math.max(h/2,dy+rh/2)-top;\r
      const scale = Math.min(302/width,138/height);\r
      const src = $('#rf-original'), copy = $('#rf-copy');\r
      for (const box of [src,copy]) {\r
        const side = box === src ? 0 : 1;\r
        box.style.fontSize = 42*scale+'px';\r
        Object.assign(box.style,{width:w*scale+'px',height:h*scale+'px',\r
          left:'calc(50% + '+((side*dx-w/2-left-width/2)*scale)+'px)',top:'calc(50% + '+((side*dy-h/2-top-height/2)*scale)+'px)'});\r
      }\r
      copy.style.transform = 'matrix('+[a,b,b,-a,0,0].join(',')+')';\r
      copy.style.webkitMaskImage = 'linear-gradient('+(rf.angle+270)+'deg,black '+rf.length*(1-rf.fade/100)+'%,transparent '+rf.length+'%)';\r
      copy.style.opacity = rf.opacity/100;\r
      copy.style.filter = 'blur('+rf.blur*scale+'px)';\r
      for (const [k] of rfFields) {\r
        const range = $('#rf-'+k);\r
        range.value = rf[k];\r
        paintRange(range);\r
        if (document.activeElement !== range.nextElementSibling) range.nextElementSibling.value = rf[k];\r
      }\r
      for (const b of document.querySelectorAll('#reflect .chip-btn')) {\r
        const values = rfPresets[b.textContent];\r
        b.setAttribute('aria-pressed',rfFields.every(([k],i)=>rf[k]===values[i]));\r
      }\r
    }\r
    function rfPreset(name) {\r
      rfFields.forEach(([k],i)=>rf[k]=rfPresets[name][i]);\r
      rfDraw();\r
    }\r
    for (const [k,name,min,max,unit] of rfFields) {\r
      const row = document.createElement('div');\r
      row.textContent = name;\r
      for (const type of ['range','number']) {\r
        const input = document.createElement('input');\r
        Object.assign(input,{type,min,max,id:'rf-'+k+(type==='number'?'-value':'')});\r
        input.setAttribute('aria-label',name+' '+unit);\r
        input.oninput = () => {\r
          if (!input.value) return;\r
          rf[k] = Math.max(min,Math.min(max,Math.round(+input.value)));\r
          rfDraw();\r
        };\r
        input.onblur = () => input.value = rf[k];\r
        row.appendChild(input);\r
      }\r
      row.append(unit);\r
      $('#rf-fields').appendChild(row);\r
    }\r
    function rfButton(name) {\r
      const b = document.createElement('button');\r
      b.className = 'chip-btn';\r
      b.textContent = name;\r
      b.onclick = () => rfPreset(name);\r
      $('#rf-presets').appendChild(b);\r
    }\r
    Object.keys(rfPresets).forEach(name=>rfButton(name));\r
    $('#rf-reset').onclick = () => { rfAngle(90,true); rfPreset('经典'); };\r
    $('#rf-apply').onclick = () => send({type:'reflect',options:rf});\r
    const library = document.createElement('dialog');\r
    library.id = 'reflection-library';\r
    library.setAttribute('aria-labelledby','rl-title');\r
    library.innerHTML = \`\r
      <div class="rl-row"><strong id="rl-title">倒影预设</strong><button id="rl-close" aria-label="关闭">×</button></div>\r
      <form class="rl-row"><input id="rl-name" maxlength="60" placeholder="输入预设名称" aria-label="预设名称" required><button id="rl-save">保存当前倒影</button></form>\r
      <div id="rl-list"></div>\r
      <div class="rl-row"><button id="rl-import">导入 JSON</button><button id="rl-export">导出自定义</button></div>\r
      <input hidden type="file" id="rl-file" accept=".json,application/json">\r
      <div id="rl-status" role="status"></div>\`;\r
    document.body.append(library);\r
    let rlItems = [], rlBusy = false, rlReady = false, rlMessage;\r
    let editingPreset = null, updatingPreset = false;\r
    const editStatus = text => $('#rf-edit-status').textContent = text;\r
    function finishEditing() {\r
      editingPreset = null;\r
      $('#rf-edit').hidden = true;\r
      $('#rf-library').disabled = false;\r
      editStatus('');\r
    }\r
    $('#rf-cancel').onclick=()=>{\r
      Object.assign(rf,editingPreset.previous);\r
      rfAngle(rf.angle);\r
      rfDraw();\r
      finishEditing();\r
    };\r
    $('#rf-update').onclick=()=>{\r
      const name=$('#rf-edit-name').value.trim();\r
      const index=editingPreset.index;\r
      if (!name || Object.prototype.hasOwnProperty.call(rfPresets,name) ||\r
          rlItems.some((p,i)=>i!==index && p.name===name)) {\r
        return editStatus('请填写名称，且不能与其他预设同名');\r
      }\r
      updatingPreset=true;\r
      $('#rf-update').disabled=$('#rf-cancel').disabled=true;\r
      editStatus('正在保存…');\r
      rlStore(rlItems.map((p,i)=>i===index ? {name,options:{...rf}} : p),'已更新倒影预设');\r
    };\r
    const rlStatus = text => $('#rl-status').textContent = text;\r
    function rlLock(busy) {\r
      rlBusy = busy;\r
      library.querySelectorAll('button:not(#rl-close),input').forEach(el=>el.disabled=busy||!rlReady);\r
      $('#rl-export').disabled = busy || !rlReady || !rlItems.length;\r
    }\r
    function rlStore(items,message) {\r
      rlLock(true);\r
      rlMessage = message;\r
      rlStatus(items ? '正在保存…' : '正在读取…');\r
      send({type:'reflection-presets',items});\r
    }\r
    $('#rf-library').onclick=()=>{\r
      library.showModal();\r
      if (!rlBusy) rlStore(undefined,'点击预设载入参数，不会直接修改画布');\r
    };\r
    function rlResult(msg) {\r
      if (updatingPreset) {\r
        updatingPreset=false;\r
        $('#rf-update').disabled=$('#rf-cancel').disabled=false;\r
        if (msg.error) editStatus('保存失败，请重试。'+msg.error);\r
        else {\r
          finishEditing();\r
          send({type:'notify',msg:'已更新倒影预设'});\r
        }\r
      }\r
      if (msg.error) {\r
        rlLock(false);\r
        rlStatus('存储失败，未更改预设。'+msg.error);\r
        return;\r
      }\r
      rlReady = true;\r
      rlItems = msg.items;\r
      $('#rl-name').value = '';\r
      const list = $('#rl-list');\r
      list.replaceChildren();\r
      if (!rlItems.length) list.textContent = '还没有预设，可保存当前倒影或导入文件';\r
      rlItems.forEach(({name,options},i)=>{\r
        const row = document.createElement('div');\r
        row.className='rl-row';\r
        row.innerHTML='<button class="rl-load"><span></span><small></small></button><button class="rl-edit">编辑</button><button class="rl-remove">删除</button>';\r
        row.querySelector('span').textContent=name;\r
        row.querySelector('.rl-load').onclick=()=>{\r
          Object.assign(rf,options);\r
          rfAngle(rf.angle);\r
          rfDraw();\r
          library.close();\r
        };\r
        row.querySelector('.rl-edit').onclick=()=>{\r
          editingPreset={index:i,previous:{...rf}};\r
          row.querySelector('.rl-load').click();\r
          $('#rf-edit-name').value=name;\r
          $('#rf-edit').hidden=false;\r
          $('#rf-library').disabled=true;\r
          editStatus('调整下方参数或名称，保存后更新原预设');\r
        };\r
        const remove = row.querySelector('.rl-remove');\r
        remove.onclick=()=>{\r
          if (remove.textContent==='确认删除') return rlStore(rlItems.filter((_,j)=>j!==i),'已删除预设');\r
          remove.textContent='确认删除';\r
          remove.onblur=()=>remove.textContent='删除';\r
        };\r
        list.append(row);\r
        row.querySelector('small').textContent = options.angle+'° · 不透明度 '+options.opacity+'% · 长度 '+options.length+'%';\r
      });\r
      rlLock(false);\r
      rlStatus(rlMessage);\r
    }\r
    $('#rl-close').onclick=()=>library.close();\r
    library.querySelector('form').onsubmit=e=>{\r
      e.preventDefault();\r
      const name=$('#rl-name').value.trim();\r
      if (!name || rlItems.some(item=>item.name===name)) return rlStatus('请输入未使用的预设名称');\r
      if (Object.hasOwnProperty.call(rfPresets,name)) return rlStatus('该名称已用于内置预设');\r
      rlStore([...rlItems,{name,options:{...rf}}],'已保存倒影预设');\r
    };\r
    $('#rl-export').onclick=()=>download('reflection-presets.json',JSON.stringify({version:1,reflections:rlItems},null,2),'application/json');\r
    $('#rl-import').onclick=()=>$('#rl-file').click();\r
    function validReflection(item) {\r
      const o=item?.options;\r
      return typeof item?.name==='string' && item.name.trim() && item.name.length<=60 &&\r
        Number.isFinite(o?.angle) && o.angle>=0 && o.angle<360 &&\r
        Object.keys(o).length===rfFields.length+1 &&\r
        rfFields.every(([k,,min,max])=>Number.isFinite(o[k])&&o[k]>=min&&o[k]<=max);\r
    }\r
    $('#rl-file').onchange=async e=>{\r
      const file=e.target.files[0];\r
      if (!file) return;\r
      e.target.value='';\r
      rlLock(true);\r
      try {\r
        const data=JSON.parse(await file.text());\r
        if (data.version!==1 || !Array.isArray(data.reflections) || !data.reflections.every(validReflection)) throw Error();\r
        const names=new Set([...Object.keys(rfPresets),...rlItems.map(p=>p.name)]);\r
        const added=[];\r
        for (const item of data.reflections) {\r
          item.name=item.name.trim();\r
          if (!names.has(item.name)) { names.add(item.name); added.push(item); }\r
        }\r
        const summary='新增 '+added.length+' 个，跳过同名 '+(data.reflections.length-added.length)+' 个';\r
        if (added.length) return rlStore([...rlItems,...added],summary);\r
        rlStatus(summary);\r
      } catch { rlStatus('文件无效，请使用本工具导出的倒影 JSON'); }\r
      rlLock(false);\r
    };\r
\r
    function rfAccept(msg) {\r
      if (msg.token !== rfToken || activeTab !== 'reflect') return;\r
      if (!editingPreset && !msg.png && msg.options) { Object.assign(rf,msg.options); rfAngle(rf.angle); }\r
      rfSource = msg.png ? msg : {};\r
      for (const el of document.querySelectorAll('#rf-stage div')) {\r
        el.textContent = msg.png ? '' : 'Reflect';\r
        el.style.backgroundImage = msg.png ? 'url(data:image/png;base64,'+msg.png+')' : 'none';\r
      }\r
      $('#rf-info').textContent = msg.error ? '预览不可用 · 示例' : msg.count ? '已选 '+msg.count+' 个图层' : '示例 · 请先选择图层';\r
      $('#rf-apply').textContent = msg.options ? '更新倒影' : '生成倒影';\r
      $('#rf-apply').disabled = !msg.count;\r
      rfDraw();\r
    }\r
    rfPreset('经典');\r
\r
    function detectActive() {\r
      if (activeTab === 'font') readCopy();\r
      if (activeTab === 'reflect') send({type:'reflect',token:++rfToken});\r
      if (activeTab === 'font') send({ type: 'detect-font' });\r
      else if (activeTab === 'style') send({ type: 'detect-style' });\r
      else if (activeTab === 'skew') send({ type: 'detect-skew' });\r
    }\r
\r
    // 把识别到的文本图层字体混排回填到表单（同时重置方案态，保存即存为新方案）\r
    // 守卫：用户已选中预设方案时，识别结果不得覆盖表单 ——\r
    // 预设是显式意图，优先级高于任何自动识别；否则启动识别晚到 / 选区变化\r
    // 都会把刚选好的预设悄悄冲掉，表现为「点了预设但不生效」。\r
    // 想恢复识别回填：在方案下拉里再次点击「当前」方案行即可取消选择。\r
    function fillFontFromDetect(msg) {\r
      if (currentScheme) return;\r
      setCurrentLabel('');\r
      if (msg.empty) return;\r
      if (msg.cnFont) setFontValue('cn', msg.cnFont);\r
      if (msg.enFont) setFontValue('en', msg.enFont);\r
      $('#cn-size').value = msg.cnSize != null ? msg.cnSize : '';\r
      $('#en-size').value = msg.enSize != null ? msg.enSize : '';\r
      $('#cn-size').placeholder = msg.cnSizeMixed ? '混合字号（留空保留）' : '如 14，留空不改';\r
      $('#en-size').placeholder = msg.enSizeMixed ? '混合字号（留空保留）' : '如 12，留空不改';\r
      if (msg.cnColor) setColorValue('cn-color', msg.cnColor);\r
      if (msg.enColor) setColorValue('en-color', msg.enColor);\r
    }\r
\r
    // 批量样式结果反馈：没套到东西也要说清楚原因（分组/画框自身没有 fills）\r
    function showStyleResult(msg) {\r
      const el = $('#style-status');\r
      if (!el) return;\r
      if (msg.fatal) { el.textContent = '应用失败：' + msg.fatal; return; }\r
      if (!msg.count) {\r
        el.textContent = msg.total\r
          ? '选中的 ' + msg.total + ' 个图层没有可套用的填充/描边（分组、画框请选中内部图层）'\r
          : '未选中任何图层';\r
        return;\r
      }\r
      el.textContent = '已应用：' + msg.count + ' 个图层';\r
    }\r
\r
    // 主进程已开始处理（字体加载可能耗时）→ 明确告知，并启动等待守卫\r
    function onFontMixStart(msg) {\r
      if (fontGuard) { clearTimeout(fontGuard); fontGuard = null; }\r
      const n = (msg && msg.total) || 0;\r
      $('#font-status').textContent = n ? ('正在加载字体…（共 ' + n + ' 个文本节点）') : '正在加载字体…';\r
      fontGuard = setTimeout(() => {\r
        fontGuard = null;\r
        $('#font-status').textContent = '主进程长时间无响应（可能卡在字体加载）。请再点一次；若仍停在这里，请把此提示告诉我。';\r
      }, 20000);\r
    }\r
\r
    // 字体混排结果反馈：成功 / 失败 / 字体不可用都要说清楚，不能静默\r
    function showFontMixResult(msg) {\r
      const el = $('#font-status');\r
      if (!el) return;\r
      if (fontGuard) { clearTimeout(fontGuard); fontGuard = null; }   // 收到结果即撤掉等待守卫\r
      const failed = msg.failed || [];\r
      const missing = msg.missingFonts || [];\r
      if (msg.fatal) { el.textContent = '应用失败：' + msg.fatal; return; }\r
      if (msg.empty || msg.total === 0) { el.textContent = '未选中文本图层，请先在画布上选择文本'; return; }\r
      if (missing.length) {\r
        el.textContent = '字体在本机不可用：' + missing.join('、') + '（请改用本机已安装的字体）';\r
        return;\r
      }\r
      if (failed.length) {\r
        el.textContent = '已处理 ' + msg.ok + ' 个，失败 ' + failed.length +\r
          ' 个（' + failed[0].name + '：' + failed[0].reason + '）';\r
        return;\r
      }\r
      el.textContent = msg.timedOut\r
        ? ('已应用：' + msg.ok + ' 个文本节点（部分字体加载超时，若有遗漏请重试）')\r
        : ('已应用：' + msg.ok + ' 个文本节点');\r
    }\r
\r
    // 把识别到的图形图层样式回填到表单\r
    // 与字体页同款守卫：已选中方案时，识别结果不覆盖表单（显式意图优先）\r
    function fillStyleFromDetect(msg) {\r
      if (styleCurrent) return;\r
      setStyleCurrentLabel('');\r
      if (msg.empty) return;\r
      $('#fill-on').checked = !!msg.fillOn;\r
      if (msg.fill) setPaintConfig('fill', msg.fill);\r
      $('#radius-on').checked = !!msg.radiusOn;\r
      $('#radius').value = msg.radius != null ? msg.radius : '';\r
      $('#stroke-on').checked = !!msg.strokeOn;\r
      if (msg.stroke) setPaintConfig('stroke', msg.stroke);\r
      $('#stroke-weight').value = msg.strokeWeight != null ? msg.strokeWeight : '';\r
      if (msg.strokeAlign) { $('#stroke-align').value = msg.strokeAlign; syncAlignDisplay(); }\r
      setExtraEffects(msg);\r
      $('#shadow-on').checked = !!msg.shadowOn;\r
      if (msg.shadow) {\r
        setColorValue('shadow-color', { ...msg.shadow.color, blendMode: msg.shadow.blendMode });\r
        $('#shadow-x').value = msg.shadow.offsetX != null ? msg.shadow.offsetX : '';\r
        $('#shadow-y').value = msg.shadow.offsetY != null ? msg.shadow.offsetY : '';\r
        syncOuterAngle();\r
        $('#shadow-blur').value = msg.shadow.blur != null ? msg.shadow.blur : '';\r
        $('#shadow-spread').value = msg.shadow.spread != null ? msg.shadow.spread : '';\r
      }\r
      syncStyleCards();\r
    }\r
\r
    // ---- 颜色转换 ----\r
    function hexToRgb(hex) {\r
      const h = hex.replace('#', '');\r
      const n = parseInt(h, 16);\r
      return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };\r
    }\r
    function rgbToHex(c) {\r
      if (!c) return '#000000';\r
      const f = (x) => ('0' + Math.round(x * 255).toString(16)).slice(-2);\r
      return '#' + f(c.r) + f(c.g) + f(c.b);\r
    }\r
    function hexToRgba(hex) { return Object.assign(hexToRgb(hex), { a: 1 }); }\r
\r
    /* ============================================================\r
       填充 / 描边：纯色 ↔ 渐变\r
       Figma 的渐变建立在图层 bbox 归一化空间（(0,0) 左上、(1,1) 右下），\r
       基底固定是「沿 x 轴 0→1」的水平渐变，gradientTransform 再旋转/缩放/平移：\r
         · 线性：渐变轴在单位空间中是 [0,0.5] → [1,0.5]\r
         · 径向：中心 (0.5,0.5)，半径 0.5\r
         · 角度 / 菱形：同样以 (0.5,0.5) 为中心\r
       → identity 矩阵即「线性：左→右」「其余：居中铺满」，旋转必须绕 (0.5,0.5)。\r
       预览用同一套数学逐像素反算，尽量与画布一致（仍以 Figma 实际效果为准）。\r
       ============================================================ */\r
    const GKINDS = [\r
      { v: 'GRADIENT_LINEAR', label: '线性渐变' },\r
      { v: 'GRADIENT_RADIAL', label: '径向渐变' },\r
      { v: 'GRADIENT_ANGULAR', label: '角度渐变' },\r
      { v: 'GRADIENT_DIAMOND', label: '菱形渐变' },\r
    ];\r
\r
\r
    // UI 内部用 hex + 百分比存色标，方便表单与颜色控件\r
    const paintUI = {\r
      fill: {\r
        mode: 'solid', opacity: 1, blendMode: 'NORMAL', type: 'GRADIENT_LINEAR', angle: 0,\r
        stops: [{ color: '#FF9161', alpha: 1, pos: 0 }, { color: '#FF5A2B', alpha: 1, pos: 100 }],\r
      },\r
      stroke: {\r
        mode: 'solid', opacity: 1, blendMode: 'NORMAL', type: 'GRADIENT_LINEAR', angle: 0,\r
        stops: [{ color: '#111827', alpha: 1, pos: 0 }, { color: '#6B7280', alpha: 1, pos: 100 }],\r
      },\r
    };\r
    const clampPct = (n) => (isNaN(n) ? 0 : n < 0 ? 0 : n > 100 ? 100 : n);\r
    const norm360 = (a) => (((Number(a) || 0) % 360) + 360) % 360;\r
    const to255 = (hex) => { const c = hexToRgb(hex); return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]; };\r
\r
    // 生成渐变编辑界面（填充 / 描边共用同一套 DOM 与逻辑）\r
    function buildGradientEditor(key) {\r
      const host = $('#' + key + '-grad');\r
      if (!host || host.dataset.built) return;\r
      host.dataset.built = '1';\r
      host.innerHTML =\r
        '<canvas class="gp-preview" id="' + key + '-gprev" style="margin-top:10px"></canvas>' +\r
        '<div class="row" style="margin-top: 8px">' +\r
          '<div class="field grow" style="margin-bottom: 0">' +\r
            '<div class="dd" data-target="' + key + '-gtype" data-placeholder="类型">' +\r
              '<button type="button" class="dd-trigger"><span class="dd-current empty">类型</span><span class="dd-caret">⌄</span></button>' +\r
              '<div class="dd-pop"><div class="dd-head">渐变类型</div><div class="dd-list"></div></div>' +\r
            '</div>' +\r
            '<select id="' + key + '-gtype" style="display:none">' +\r
              GKINDS.map((k) => '<option value="' + k.v + '">' + k.label + '</option>').join('') +\r
            '</select>' +\r
          '</div>' +\r
          '<div class="field grow" style="margin-bottom: 0">' +\r
            '<input type="number" id="' + key + '-gangle" placeholder="角度" value="0" />' +\r
          '</div>' +\r
        '</div>' +\r
        '<div id="' + key + '-stops"></div>' +\r
        '<button type="button" class="btn-mini" id="' + key + '-stop-add">+ 添加色标</button>' +\r
        '<div class="hint" style="margin-top: 5px">0° = 从左到右，顺时针递增，按住 Shift 拖动每 15° 吸附</div>';\r
\r
      const st = paintUI[key];\r
      const gtSel = $('#' + key + '-gtype');\r
      gtSel.value = st.type;\r
      ddRegistry[key + '-gtype'] = initDropdown(host.querySelector('.dd'));\r
      ddRegistry[key + '-gtype'].syncDisplay();\r
      gtSel.addEventListener('change', () => {\r
        st.type = gtSel.value;\r
        // 程序化赋值（识别图层 / 载入方案 / 测试）后下拉文字不会自动更新，必须手动同步\r
        if (ddRegistry[key + '-gtype']) ddRegistry[key + '-gtype'].syncDisplay();\r
        renderGradient(key);\r
      });\r
\r
      const ang = $('#' + key + '-gangle');\r
      ang._setAngle = angleControl(ang,key==='fill'?'填充角度':'描边角度',st.angle,a=>{\r
        st.angle=a; renderGradient(key);\r
      });\r
\r
      $('#' + key + '-stop-add').addEventListener('click', () => {\r
        if (st.stops.length >= 8) return;\r
        const sorted = st.stops.slice().sort((a, b) => a.pos - b.pos);\r
        let pos = 50;\r
        if (sorted.length >= 2) {\r
          // 落在最大间隙的中点，视觉上最自然\r
          let best = 0, bestGap = -1;\r
          for (let i = 0; i < sorted.length - 1; i++) {\r
            const gap = sorted[i + 1].pos - sorted[i].pos;\r
            if (gap > bestGap) { bestGap = gap; best = i; }\r
          }\r
          pos = Math.round((sorted[best].pos + sorted[best + 1].pos) / 2);\r
        }\r
        const near = sorted.reduce((p, c) => (Math.abs(c.pos - pos) < Math.abs(p.pos - pos) ? c : p), sorted[0]);\r
        st.stops.push({ color: near.color, alpha: near.alpha == null ? 1 : near.alpha, pos });\r
        renderStops(key);\r
        renderGradient(key);\r
      });\r
\r
      renderStops(key);\r
      renderGradient(key);\r
    }\r
\r
    // 色标行：颜色 / 位置 / 删除（至少保留 2 个）\r
    function renderStops(key) {\r
      const st = paintUI[key];\r
      const box = $('#' + key + '-stops');\r
      if (!box) return;\r
      st.stops.sort((a, b) => a.pos - b.pos);\r
      box.innerHTML = '';\r
      st.stops.forEach((s) => {\r
        const row = document.createElement('div');\r
        row.className = 'stop-row';\r
        const col = document.createElement('input');\r
        col.type = 'hidden';\r
        col.dataset.stop = 'true';\r
        col.dataset.alpha = s.alpha == null ? 1 : s.alpha;\r
        col.value = s.color;\r
        col.addEventListener('input', () => { s.color = col.value; s.alpha = Number(col.dataset.alpha); renderGradient(key); });\r
\r
        const num = document.createElement('input');\r
        num.type = 'number';\r
        num.className = 'stop-pos';\r
        num.min = 0; num.max = 100;\r
        num.value = s.pos;\r
        // 输入过程中只重绘预览，避免重建 DOM 导致焦点丢失；失焦后再按位置重排\r
        num.addEventListener('input', () => {\r
          s.pos = clampPct(parseFloat(num.value));\r
          renderGradient(key);\r
        });\r
        num.addEventListener('change', () => { renderStops(key); renderGradient(key); });\r
\r
        const pct = document.createElement('span');\r
        pct.className = 'stop-pct';\r
        pct.textContent = '%';\r
\r
        const del = document.createElement('button');\r
        del.type = 'button';\r
        del.className = 'stop-del';\r
        del.textContent = '×';\r
        del.title = st.stops.length <= 2 ? '至少保留两个色标' : '删除';\r
        del.addEventListener('click', () => {\r
          if (st.stops.length <= 2) return;\r
          st.stops.splice(st.stops.indexOf(s), 1);\r
          renderStops(key);\r
          renderGradient(key);\r
        });\r
\r
        row.append(col, num, pct, del);\r
        box.append(row);\r
        installColorControl(col, '渐变色标');\r
      });\r
    }\r
\r
    // 用与写入端相同的数学绘制预览\r
    function paintGradientPreview(cv, st) {\r
      const dpr = Math.min(2, window.devicePixelRatio || 1);\r
      const w = cv.clientWidth || 300;\r
      const h = cv.clientHeight || 54;\r
      cv.width = Math.max(1, Math.round(w * dpr));\r
      cv.height = Math.max(1, Math.round(h * dpr));\r
      const ctx = cv.getContext('2d');\r
      const img = ctx.createImageData(cv.width, cv.height);\r
      const data = img.data;\r
\r
      // 归一化空间中的 M（绕中心旋转），这里只需要它的逆：M⁻¹ = [[cos,sin,-cos·tx-sin·ty],[-sin,cos,sin·tx-cos·ty]]\r
      const rad = (norm360(st.angle) * Math.PI) / 180;\r
      const cos = Math.cos(rad), sin = Math.sin(rad);\r
      const tx = 0.5 - 0.5 * cos + 0.5 * sin;\r
      const ty = 0.5 - 0.5 * sin - 0.5 * cos;\r
      const i00 = cos, i01 = sin, i02 = -(cos * tx + sin * ty);\r
      const i10 = -sin, i11 = cos, i12 = sin * tx - cos * ty;\r
\r
      const stops = st.stops\r
        .slice()\r
        .sort((a, b) => a.pos - b.pos)\r
        .map((s) => ({ c: [...to255(s.color), s.alpha == null ? 1 : s.alpha], p: clampPct(s.pos) / 100 }));\r
      const last = stops[stops.length - 1] || { c: [255, 255, 255, 1], p: 1 };\r
\r
      const sample = (t) => {\r
        t = t < 0 ? 0 : t > 1 ? 1 : t;\r
        if (!stops.length) return [255, 255, 255, 1];\r
        if (t <= stops[0].p) return stops[0].c;\r
        for (let i = 0; i < stops.length - 1; i++) {\r
          const a = stops[i], b = stops[i + 1];\r
          if (t <= b.p) {\r
            const k = b.p === a.p ? 0 : (t - a.p) / (b.p - a.p);\r
            return [\r
              a.c[0] + (b.c[0] - a.c[0]) * k,\r
              a.c[1] + (b.c[1] - a.c[1]) * k,\r
              a.c[2] + (b.c[2] - a.c[2]) * k,\r
              a.c[3] + (b.c[3] - a.c[3]) * k,\r
            ];\r
          }\r
        }\r
        return last.c;\r
      };\r
\r
      for (let y = 0; y < cv.height; y++) {\r
        const v = (y + 0.5) / cv.height;\r
        for (let x = 0; x < cv.width; x++) {\r
          const u = (x + 0.5) / cv.width;\r
          // 逆变换回渐变空间（与 Figma 的约定一致）\r
          const gx = i00 * u + i01 * v + i02;\r
          const gy = i10 * u + i11 * v + i12;\r
          let t;\r
          if (st.type === 'GRADIENT_LINEAR') t = gx;\r
          else if (st.type === 'GRADIENT_RADIAL') t = Math.hypot(gx - 0.5, gy - 0.5) / 0.5;\r
          else if (st.type === 'GRADIENT_DIAMOND') t = Math.max(Math.abs(gx - 0.5), Math.abs(gy - 0.5)) / 0.5;\r
          else t = ((Math.atan2(gy - 0.5, gx - 0.5) + Math.PI / 2) / (Math.PI * 2) + 1) % 1;\r
          const c = sample(t);\r
          const o = (y * cv.width + x) * 4;\r
          data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = Math.round(255 * c[3] * (st.opacity == null ? 1 : st.opacity));\r
        }\r
      }\r
      ctx.putImageData(img, 0, 0);\r
    }\r
\r
    function renderGradient(key) {\r
      const st = paintUI[key];\r
      const cv = $('#' + key + '-gprev');\r
      if (cv) paintGradientPreview(cv, st);\r
\r
    }\r
\r
    // 纯色 / 渐变 切换\r
    function syncPaintMode(key) {\r
      const st = paintUI[key];\r
      const seg = $('#' + key + '-seg');\r
      if (seg) {\r
        Array.from(seg.querySelectorAll('.seg-btn')).forEach((b) => {\r
          b.classList.toggle('on', b.dataset.v === st.mode);\r
        });\r
      }\r
      const solid = $('#' + key + '-solid');\r
      if (solid) solid.style.display = st.mode === 'solid' ? '' : 'none';\r
      const grad = $('#' + key + '-grad');\r
      if (grad) grad.closest('.card').classList.toggle('gradient-mode', st.mode === 'gradient');\r
      if (grad) grad.style.display = st.mode === 'gradient' ? '' : 'none';\r
      if (st.mode === 'gradient') {\r
        buildGradientEditor(key);   // 界面此刻才可见，canvas 才能真正量到宽度\r
        renderGradient(key);\r
      }\r
    }\r
\r
    // 表单 → 配置\r
    function readPaintConfig(key) {\r
      const st = paintUI[key];\r
      if (st.mode === 'solid') {\r
        return { kind: 'solid', color: hexToRgb($('#' + key + '-color').value), opacity: st.opacity == null ? 1 : st.opacity, blendMode: st.blendMode || 'NORMAL' };\r
      }\r
      return {\r
        kind: 'gradient',\r
        opacity: st.opacity == null ? 1 : st.opacity,\r
        blendMode: st.blendMode || 'NORMAL',\r
        gradient: {\r
          gradientType: st.type,\r
          angle: norm360(st.angle),\r
          stops: st.stops.map((s) => ({\r
            color: Object.assign(hexToRgb(s.color), { a: s.alpha == null ? 1 : s.alpha }),\r
            position: clampPct(s.pos) / 100,\r
          })),\r
        },\r
      };\r
    }\r
\r
    // 配置 → 表单（识别选中图层 / 载入方案时用）\r
    function setPaintConfig(key, cfg) {\r
      const st = paintUI[key];\r
      if (!cfg) return;\r
      st.opacity = cfg.opacity == null ? 1 : cfg.opacity;\r
      st.blendMode = cfg.blendMode || 'NORMAL';\r
      syncPaintProperties(key);\r
      if (cfg.kind === 'gradient' && cfg.gradient) {\r
        st.mode = 'gradient';\r
        st.type = cfg.gradient.gradientType || 'GRADIENT_LINEAR';\r
        st.angle = norm360(cfg.gradient.angle);\r
        st.stops = (cfg.gradient.stops || []).map((s) => ({\r
          color: rgbToHex(s.color),\r
          alpha: s.color && s.color.a == null ? 1 : (s.color ? s.color.a : 1),\r
          pos: Math.round(clampPct((s.position == null ? 0 : s.position) * 100)),\r
        }));\r
        if (st.stops.length < 2) {\r
          st.stops = [{ color: '#FFFFFF', alpha: 1, pos: 0 }, { color: '#000000', alpha: 1, pos: 100 }];\r
        }\r
      } else {\r
        st.mode = 'solid';\r
        st.opacity = cfg.opacity == null ? 1 : cfg.opacity;\r
        if (cfg.color) $('#' + key + '-color').value = rgbToHex(cfg.color);\r
      }\r
      syncPaintMode(key);\r
      const gt = $('#' + key + '-gtype');\r
      if (gt && ddRegistry[key + '-gtype']) {\r
        gt.value = st.type;\r
        ddRegistry[key + '-gtype'].syncDisplay();\r
      }\r
      const ga = $('#' + key + '-gangle');\r
      if (ga) ga._setAngle(st.angle);\r
      renderStops(key);\r
      renderGradient(key);\r
    }\r
\r
    ['fill', 'stroke'].forEach((key) => {\r
      const seg = $('#' + key + '-seg');\r
      if (seg) {\r
        seg.addEventListener('click', (e) => {\r
          const b = e.target.closest('.seg-btn');\r
          if (!b) return;\r
          paintUI[key].mode = b.dataset.v;\r
          syncPaintMode(key);\r
        });\r
      }\r
      syncPaintMode(key);\r
    });\r
\r
\r
    /* ============================================================\r
       字体库（按需加载 · family 聚合 · 限量渲染）\r
       ------------------------------------------------------------\r
       旧实现：主进程在插件启动时返回 listAvailableFontsAsync() 的**扁平全量组合**，\r
       UI 收到后给「中文」「英文」两个 <select> 各铺一份。\r
       实测 8000 条时——字体列表送达同步阻塞 ~56ms、打开下拉再花 ~47ms、\r
       DOM 里留下 16000 个 <option>；而设计机器上的字体数量往往更多。\r
\r
       新实现（做法参考开源插件 MixFonts）：\r
         · 主进程按 family 聚合（8000 → 约 800 项），体积降一个数量级\r
         · 不再预铺 <option>，条目在「打开下拉 / 输入关键词」时即时生成\r
         · 单次渲染限量（无关键词 40 条、有搜索词 120 条）\r
         · 加载时机改为「打开下拉时」或「面板空闲后预热」，不拖慢启动\r
       ============================================================ */\r
    let fontFamilies = null;   // [{family, styles:[…]}]；null = 尚未加载\r
    let fontLoading = false;\r
    let fontError = '';\r
\r
    // 请求字体库：只在首次真正发消息，之后命中主进程缓存\r
    function requestFontList() {\r
      if (fontFamilies || fontLoading) return;\r
      fontLoading = true;\r
      send({ type: 'list-fonts' });\r
    }\r
\r
    // 字体键（family + style 的唯一标识）\r
    function fontKey(family, style) { return family + '##' + style; }\r
\r
    // 「优先展示」的字体：当前选中 + 识别到的 + 方案预设里用过的。\r
    // 无害化关键词时只渲染 40 条，若这 40 条里就有用户惯用的字体，找字体会顺畅得多。\r
    function pinnedFontKeys() {\r
      const set = new Set();\r
      const add = (f) => { if (f && f.family) set.add(fontKey(f.family, f.style)); };\r
      add(fontSel.cn);\r
      add(fontSel.en);\r
      (fontPresets || []).forEach((p) => { add(p && p.cnFont); add(p && p.enFont); });\r
      return set;\r
    }\r
\r
    // 生成字体条目；返回 null 表示数据未就绪（下拉会显示加载提示并等待）\r
    function fontItems(q) {\r
      if (!fontFamilies) return null;\r
      const key = (q || '').trim().toLowerCase();\r
      const pinned = pinnedFontKeys();\r
      const head = [];\r
      const tail = [];\r
      for (const fam of fontFamilies) {\r
        for (const st of fam.styles) {\r
          const label = fam.family + ' / ' + st;\r
          if (key && label.toLowerCase().indexOf(key) < 0) continue;\r
          const item = { value: JSON.stringify({ family: fam.family, style: st }), label };\r
          (pinned.has(fontKey(fam.family, st)) ? head : tail).push(item);\r
        }\r
      }\r
      return head.concat(tail);\r
    }\r
\r
    // 字体库到达（或失败）\r
    function applyFontList(msg) {\r
      fontLoading = false;\r
      fontError = msg.error || '';\r
      fontFamilies = Array.isArray(msg.families) ? msg.families : [];\r
      if (fontError) {\r
        $('#font-status').textContent = '字体库加载失败：' + fontError;\r
      } else {\r
        ensureFontDefaults();\r
      }\r
      ['cn-font', 'en-font'].forEach((id) => {\r
        const dd = ddRegistry[id];\r
        if (dd && dd.refresh) dd.refresh();\r
      });\r
    }\r
\r
    // 兜底默认值：仅在用户还没选过字体时设置，避免覆盖「刚识别到的字体」\r
    // 用 \\u 转义书写，避免裸字符在不同工具链下被改坏（本项目踩过 Unicode 陷阱）\r
    function ensureFontDefaults() {\r
      if (!fontFamilies.length) return;\r
      if (!fontSel.cn) {\r
        const cjk = fontFamilies.find((f) => /[\\u4E00-\\u9FFF]/.test(f.family)) || fontFamilies[0];\r
        setFontValue('cn', { family: cjk.family, style: cjk.styles[0] });\r
      }\r
      if (!fontSel.en) {\r
        const f0 = fontFamilies[0];\r
        setFontValue('en', { family: f0.family, style: f0.styles[0] });\r
      }\r
    }\r
\r
    /* ============================================================\r
       通用下拉组件（.dd）：与方案预设弹层同款，用于字体 / 格式 / 对齐\r
       隐藏的原生 <select> 仍作为取值源，自定义弹层仅负责展示与选择\r
       ============================================================ */\r
    function initDropdown(root, opts) {\r
      opts = opts || {};\r
      const targetId = root.dataset.target;\r
      const sel = document.getElementById(targetId);\r
      const trigger = root.querySelector('.dd-trigger');\r
      const current = root.querySelector('.dd-current');\r
      const pop = root.querySelector('.dd-pop');\r
      const list = root.querySelector('.dd-list');\r
      const searchWrap = root.querySelector('.dd-search');\r
      const searchInput = searchWrap ? searchWrap.querySelector('input') : null;\r
      const emptyEl = root.querySelector('.dd-empty');\r
      trigger.setAttribute('aria-haspopup', 'listbox');\r
      trigger.setAttribute('aria-expanded', 'false');\r
      list.setAttribute('role', 'listbox');\r
\r
      function syncDisplay() {\r
        const opt = sel.selectedOptions && sel.selectedOptions[0];\r
        if (opt && sel.value) {\r
          current.textContent = opt.textContent;\r
          current.classList.remove('empty');\r
        } else {\r
          current.textContent = root.dataset.placeholder || '请选择';\r
          current.classList.add('empty');\r
        }\r
      }\r
\r
      function build(q) {\r
        q = (q || '').trim().toLowerCase();\r
        list.innerHTML = '';\r
\r
        /* 数据源模式（字体库）：条目按查询即时生成，并且**限量渲染**。\r
           以前是把全量字体铺进两个 <select> 再整份渲染成行：\r
           实测 8000 条会让「字体列表送达」同步阻塞 ~56ms、打开下拉再花 ~47ms，\r
           而设计机器上的字体往往更多。限量后单次只留几十行。 */\r
        const useSource = typeof opts.getItems === 'function';\r
        let items;\r
        let limit = Infinity;\r
        if (useSource) {\r
          const src = opts.getItems(q);\r
          if (src === null) {   // null = 数据尚未就绪（字体库还在加载）\r
            if (emptyEl) {\r
              emptyEl.textContent = opts.loadingText || '正在加载…';\r
              emptyEl.style.display = 'block';\r
            }\r
            return;\r
          }\r
          items = src;\r
          limit = q ? (opts.searchLimit || 120) : (opts.limit || 40);\r
        } else {\r
          items = Array.from(sel.options).map((o) => ({ value: o.value, label: o.textContent }));\r
        }\r
\r
        const shown = items.length > limit ? items.slice(0, limit) : items;\r
        if (emptyEl) {\r
          emptyEl.textContent = opts.emptyText || '无匹配';\r
          emptyEl.style.display = shown.length ? 'none' : 'block';\r
        }\r
        if (useSource && items.length > shown.length) {\r
          const more = document.createElement('div');\r
          more.className = 'dd-more';\r
          more.textContent = '还有 ' + (items.length - shown.length) + ' 个结果，输入关键词缩小范围';\r
          list.append(more);\r
        }\r
        shown.forEach((o) => {\r
          const row = document.createElement('button');\r
          row.type = 'button';\r
          row.className = 'dd-row' + (o.value === sel.value ? ' on' : '');\r
          row.setAttribute('role', 'option');\r
          row.setAttribute('aria-selected', String(o.value === sel.value));\r
          const name = document.createElement('span');\r
          name.style.flex = '1';\r
          name.style.minWidth = '0';\r
          name.style.overflow = 'hidden';\r
          name.style.textOverflow = 'ellipsis';\r
          name.style.whiteSpace = 'nowrap';\r
          name.textContent = o.label;\r
          row.append(name);\r
          const check = document.createElement('span');\r
          check.className = 'dd-row-check';\r
          check.textContent = '✓';\r
          row.append(check);\r
          row.onclick = () => {\r
            // 数据源条目并不存在于 <select> 里，选中时补一条，保证取值链路照旧\r
            if (!Array.from(sel.options).some((x) => x.value === o.value)) {\r
              sel.appendChild(new Option(o.label, o.value));\r
            }\r
            sel.value = o.value;\r
            sel.dispatchEvent(new Event('change'));\r
            syncDisplay();\r
            close();\r
            if (opts.floating) trigger.focus();\r
            onPick(o.value);\r
          };\r
          list.append(row);\r
        });\r
      }\r
\r
      // 选中后回调上层（字体下拉用它同步「当前字体」状态）\r
      function onPick(value) {\r
        if (typeof opts.onPick === 'function') opts.onPick(value);\r
      }\r
\r
      // 程序化赋值：若目标值不在选项里（例如识别到本机字体列表之外的字体），\r
      // 自动补一条选项，避免 select.value 被浏览器清空 → 后续取值拿到空字符串。\r
      function setValue(value, label) {\r
        if (value == null || value === '') return;\r
        let hit = Array.from(sel.options).find((o) => o.value === value);\r
        if (!hit) {\r
          hit = new Option(label || value, value);\r
          sel.appendChild(hit);\r
        }\r
        sel.value = value;\r
        syncDisplay();\r
      }\r
\r
      function open() {\r
        // 打开任一下拉时，收起其余所有弹层\r
        if (opts.keepColorPanel) {\r
          closePresetPop(); closeStylePop();\r
          Object.values(ddRegistry).forEach(dropdown => dropdown.close());\r
        } else closeAllPickers();\r
        root.classList.add('open');\r
        pop.classList.add('open');\r
        // 打开时才按需取数：字体库体积大且加载慢，不该拖住插件启动\r
        if (typeof opts.onOpen === 'function') opts.onOpen();\r
        build(searchInput ? searchInput.value : '');\r
        trigger.setAttribute('aria-expanded', 'true');\r
        if (opts.floating) {\r
          const rect = trigger.getBoundingClientRect();\r
          const below = innerHeight - rect.bottom - 12, above = rect.top - 12;\r
          const down = below >= 180 || below >= above;\r
          const height = Math.min(280, Math.max(80, down ? below : above));\r
          const width = Math.min(Math.max(rect.width, 180), innerWidth - 24);\r
          Object.assign(pop.style, { position:'fixed', left:Math.max(12,Math.min(rect.left,innerWidth-width-12))+'px', right:'auto', width:width+'px', maxHeight:height+'px', top:down ? (rect.bottom+7)+'px' : 'auto', bottom:down ? 'auto' : (innerHeight-rect.top+7)+'px' });\r
          const selected = list.querySelector('.dd-row.on');\r
          if (selected) selected.scrollIntoView({ block:'nearest' });\r
        }\r
        if (searchInput) searchInput.focus({ preventScroll: true });\r
      }\r
      function close() {\r
        root.classList.remove('open');\r
        pop.classList.remove('open');\r
        trigger.setAttribute('aria-expanded', 'false');\r
      }\r
\r
      trigger.addEventListener('click', (e) => {\r
        e.stopPropagation();\r
        pop.classList.contains('open') ? close() : open();\r
      });\r
      if (searchInput) searchInput.addEventListener('input', () => build(searchInput.value));\r
      root.addEventListener('click', (e) => e.stopPropagation());\r
      if (opts.floating) root.addEventListener('keydown', e => {\r
        if (e.key === 'Escape' && pop.classList.contains('open')) { e.preventDefault(); e.stopPropagation(); close(); trigger.focus(); }\r
        else if (['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {\r
          e.preventDefault();\r
          if (!pop.classList.contains('open')) open();\r
          const items = Array.from(list.querySelectorAll('.dd-row'));\r
          const currentIndex = items.indexOf(document.activeElement);\r
          const index = e.key === 'Home' ? 0 : e.key === 'End' ? items.length-1 : currentIndex < 0 ? (e.key === 'ArrowUp' ? items.length-1 : 0) : (currentIndex + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;\r
          if (items[index]) items[index].focus();\r
        } else if (e.key === 'Tab' && pop.classList.contains('open')) { close(); trigger.focus(); }\r
      });\r
      if (opts.floating) {\r
        window.addEventListener('resize', close);\r
        document.addEventListener('scroll', e => { if (!pop.contains(e.target)) close(); }, true);\r
      }\r
      document.addEventListener('click', close);\r
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });\r
\r
      // 外部状态变化后重绘（字体库加载完成、默认值被写入等）\r
      function refresh() {\r
        syncDisplay();\r
        if (pop.classList.contains('open')) build(searchInput ? searchInput.value : '');\r
      }\r
\r
      syncDisplay();\r
      return { syncDisplay, open, close, setValue, refresh };\r
    }\r
\r
    ['cn-font', 'en-font', 'stroke-align'].forEach((id) => {\r
      const root = document.querySelector('.dd[data-target="' + id + '"]');\r
      if (!root) return;\r
      if (id === 'cn-font' || id === 'en-font') {\r
        const which = id === 'cn-font' ? 'cn' : 'en';\r
        ddRegistry[id] = initDropdown(root, {\r
          onPick: (v) => { fontSel[which] = parseFont(v); },\r
          // 字体库走「数据源」模式：不预铺 <option>，打开时才请求、\r
          // 按关键词即时筛选并限量渲染（详见 fontItems / requestFontList）\r
          getItems: (q) => fontItems(q),\r
          onOpen: () => requestFontList(),\r
          limit: 40,\r
          searchLimit: 120,\r
          loadingText: '正在加载字体库…（首次较慢，之后走缓存）',\r
          emptyText: '无匹配字体',\r
        });\r
      } else {\r
        ddRegistry[id] = initDropdown(root);\r
      }\r
    });\r
\r
    // 当前「中/英文字体」的真实状态（取值只认它，不依赖 select.value 是否有效）\r
    function parseFont(json) {\r
      try { const f = JSON.parse(json); return f && f.family ? { family: f.family, style: f.style } : null; }\r
      catch { return null; }\r
    }\r
    function fontLabel(f) { return f ? f.family + ' / ' + f.style : ''; }\r
    // 设置某一路字体：写状态 + 更新下拉显示（字体不在本机列表时自动补选项）\r
    function setFontValue(which, font) {\r
      if (!font || !font.family) return;\r
      fontSel[which] = { family: font.family, style: font.style };\r
      const id = which === 'cn' ? 'cn-font' : 'en-font';\r
      const dd = ddRegistry[id];\r
      if (dd) dd.setValue(JSON.stringify(fontSel[which]), fontLabel(fontSel[which]));\r
    }\r
\r
    function setSymbolFontSide(side) {\r
      symbolFontSide = side === 'cn' || side === 'en' ? side : null;\r
      document.querySelectorAll('[data-symbol-side]').forEach((button) => {\r
        const active = button.dataset.symbolSide === symbolFontSide;\r
        button.setAttribute('aria-pressed', String(active));\r
      });\r
    }\r
    document.querySelectorAll('[data-symbol-side]').forEach((button) => {\r
      button.addEventListener('click', () => setSymbolFontSide(button.dataset.symbolSide));\r
    });\r
\r
    // ---- 字体混排：应用 ----\r
    function applyFontMixFromUI(applyColors) {\r
      const cnFont = fontSel.cn || parseFont($('#cn-font').value);\r
      const enFont = fontSel.en || parseFont($('#en-font').value);\r
      if (!cnFont || !enFont) { figmaNotify('请先选择中英文各自的字体'); return; }\r
      const cfg = {\r
        cnFont,\r
        enFont,\r
        cnSize: parseFloat($('#cn-size').value) || null,\r
        enSize: parseFloat($('#en-size').value) || null,\r
        cnColor: readColorValue('cn-color'),\r
        enColor: readColorValue('en-color'),\r
        symbolFontSide,\r
        pairedOuterValue: Number.isFinite(parseFloat($('#kerning-outer').value)) ? parseFloat($('#kerning-outer').value) : -45,\r
        applyColors,\r
      };\r
      send({ type: 'font-mixer', config: cfg });\r
      // 立即反馈并启动等待守卫；主进程随后会回 font-mixer-start / font-mixer-done。\r
      // 即使主进程完全不回包，20 秒后也会明确告知，而不是永远停在「应用中…」。\r
      onFontMixStart({ total: 0 });\r
    }\r
    $('#font-apply-color').addEventListener('click', () => applyFontMixFromUI(true));\r
    $('#font-apply').addEventListener('click', () => applyFontMixFromUI(false));\r
\r
    /* ============================================================\r
       字体混排方案预设（仅字体混排功能 · 顶部下拉选择器）\r
       ============================================================ */\r
    /* 存储层：方案预设的持久化\r
       重要 —— Figma 插件 UI 运行在 data: URL 的 iframe 中，没有自己的域名，\r
       浏览器会直接拒绝 localStorage / cookie（抛 SecurityError）。\r
       所以真正的持久化必须交给主进程的 figma.clientStorage，用消息异步落盘。\r
       这里采用「内存为准 + localStorage 尽力缓存 + clientStorage 落盘」三层：\r
         · 内存      —— 所有读取都走它，任何环境都不会抛错（关键，避免保存静默失败）\r
         · localStorage —— 可用的环境（浏览器预览）即时读写，当快速缓存用\r
         · clientStorage —— 插件内真正持久，关掉插件再打开仍在 */\r
    const PK = 'figma-font-mixer-presets';\r
    const SPK = 'figma-bulk-styles-presets';\r
    let currentScheme = '';\r
    let fontPresets = [];     // 字体混排方案（内存态，唯一取值源）\r
    let stylePresets = [];    // 批量样式方案（内存态，唯一取值源）\r
\r
    function lsRead(key) {\r
      try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }\r
    }\r
    function lsWrite(key, val) {\r
      try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* Figma 中不可用，忽略 */ }\r
    }\r
    // 落盘：内存 → localStorage 缓存 + 主进程 clientStorage\r
    function persistPresets() {\r
      lsWrite(PK, fontPresets);\r
      lsWrite(SPK, stylePresets);\r
      send({ type: 'storage-save', data: { fontPresets, stylePresets } });\r
    }\r
\r
    const getPresets = () => fontPresets;\r
    const setPresets = (list) => {\r
      fontPresets = Array.isArray(list) ? list : [];\r
      persistPresets();\r
      renderPresetPop();\r
    };\r
\r
    // 读取当前表单，组成一个方案对象（字体取内存态，避免空值导致 JSON.parse 抛错）\r
    function readFormAsScheme(name) {\r
      return {\r
        name,\r
        cnFont: fontSel.cn || parseFont($('#cn-font').value),\r
        enFont: fontSel.en || parseFont($('#en-font').value),\r
        cnSize: parseFloat($('#cn-size').value) || null,\r
        enSize: parseFloat($('#en-size').value) || null,\r
        cnColor: readColorValue('cn-color'),\r
        enColor: readColorValue('en-color'),\r
        symbolFontSide,\r
      };\r
    }\r
\r
    function setCurrentLabel(name) {\r
      currentScheme = name || '';\r
      const cur = $('#preset-current');\r
      cur.textContent = name || '未选择方案';\r
      cur.classList.toggle('empty', !name);\r
      // 选中方案后，保存按钮变为「更新当前方案」，改完直接覆盖\r
      const saveBtn = $('#preset-save');\r
      const nameInput = $('#preset-name');\r
      if (name) {\r
        saveBtn.textContent = '更新「' + name + '」';\r
        nameInput.placeholder = '重命名（留空保持不变）';\r
      } else {\r
        saveBtn.textContent = '保存为方案';\r
        nameInput.placeholder = '新方案名，如 中文正文';\r
      }\r
    }\r
\r
    function moveFontPreset(name, delta) {\r
      const i = fontPresets.findIndex(p => p.name === name), j = i + delta;\r
      if (i < 0 || j < 0 || j >= fontPresets.length) return;\r
      const t = fontPresets[i]; fontPresets[i] = fontPresets[j]; fontPresets[j] = t; persistPresets(); renderPresetPop();\r
    }\r
    function moveStylePreset(name, delta) {\r
      const i = stylePresets.findIndex(p => p.name === name), j = i + delta;\r
      if (i < 0 || j < 0 || j >= stylePresets.length) return;\r
      const t = stylePresets[i]; stylePresets[i] = stylePresets[j]; stylePresets[j] = t; persistPresets(); renderStylePresetPop();\r
    }\r
\r
    function renderPresetPop() {\r
      const list = $('#preset-pop-list');\r
      const q = ($('#preset-search').value || '').trim().toLowerCase();\r
      const items = getPresets().filter((p) => p.name.toLowerCase().includes(q));\r
      list.innerHTML = '';\r
      $('#preset-pop-empty').style.display = items.length ? 'none' : 'block';\r
\r
      const def = document.createElement('button');\r
      def.className = 'preset-row' + (!currentScheme ? ' on' : '');\r
      def.innerHTML = '<span class=\\"preset-row-name\\">默认</span><span class=\\"preset-row-tip\\">识别选中</span>';\r
      def.onclick = () => { setCurrentLabel(''); closePresetPop(); figmaNotify('已切换默认，恢复识别回填'); detectActive(); };\r
      list.append(def);\r
\r
      items.forEach((p) => {\r
        const row = document.createElement('button');\r
        row.className = 'preset-row' + (p.name === currentScheme ? ' on' : '');\r
\r
        const name = document.createElement('span');\r
        name.className = 'preset-row-name';\r
        name.textContent = p.name;\r
\r
        row.append(name);\r
\r
        if (p.name === currentScheme) {\r
          const tip = document.createElement('span');\r
          tip.className = 'preset-row-tip';\r
          tip.textContent = '当前';\r
          row.append(tip);\r
        }\r
\r
        const up = document.createElement('span'); up.textContent = '↑'; up.title = '上移'; up.onclick = (ev) => { ev.stopPropagation(); moveFontPreset(p.name, -1); }; row.append(up);\r
        const down = document.createElement('span'); down.textContent = '↓'; down.title = '下移'; down.onclick = (ev) => { ev.stopPropagation(); moveFontPreset(p.name, 1); }; row.append(down);\r
\r
        const del = document.createElement('span');\r
        del.className = 'preset-row-del';\r
        del.textContent = '×';\r
        del.title = '删除该方案';\r
        del.onclick = (ev) => { ev.stopPropagation(); deletePreset(p.name); };\r
        row.append(del);\r
\r
        row.onclick = () => {\r
          // 再次点击「当前」方案 = 取消选择，恢复识别回填（识别守卫见 fillFontFromDetect）\r
          if (p.name === currentScheme) {\r
            setCurrentLabel('');\r
            closePresetPop();\r
            figmaNotify('已取消方案，恢复识别回填');\r
            detectActive();\r
            return;\r
          }\r
          selectPreset(p.name);\r
        };\r
        list.append(row);\r
      });\r
    }\r
\r
    // 选中方案 → 填入表单（不直接改文档，需再点「应用字体混排」）\r
    function selectPreset(name) {\r
      const p = getPresets().find((x) => x.name === name);\r
      if (!p) return;\r
      applyPresetToForm(p);\r
      setCurrentLabel(name);\r
      closePresetPop();\r
      figmaNotify('已载入方案：' + name);\r
    }\r
\r
    function deletePreset(name) {\r
      setPresets(getPresets().filter((p) => p.name !== name));\r
      if (currentScheme === name) setCurrentLabel('');\r
    }\r
\r
    function applyPresetToForm(p) {\r
      $('#cn-size').placeholder = '如 14，留空不改';\r
      $('#en-size').placeholder = '如 12，留空不改';\r
      if (p.cnFont) setFontValue('cn', p.cnFont);\r
      if (p.enFont) setFontValue('en', p.enFont);\r
      $('#cn-size').value = p.cnSize != null ? p.cnSize : '';\r
      $('#en-size').value = p.enSize != null ? p.enSize : '';\r
      if (p.cnColor) setColorValue('cn-color', p.cnColor);\r
      if (p.enColor) setColorValue('en-color', p.enColor);\r
      setSymbolFontSide(p.symbolFontSide);\r
    }\r
\r
    function openPresetPop() {\r
      closeAllPickers();\r
      $('#preset-pop').classList.add('open');\r
      $('#preset-bar').classList.add('open');\r
    }\r
    function closePresetPop() {\r
      $('#preset-pop').classList.remove('open');\r
      $('#preset-bar').classList.remove('open');\r
    }\r
\r
    $('#preset-trigger').addEventListener('click', (e) => {\r
      e.stopPropagation();\r
      $('#preset-pop').classList.contains('open') ? closePresetPop() : openPresetPop();\r
    });\r
    // 点击外部收起\r
    document.addEventListener('click', (e) => {\r
      if (!$('#preset-bar').contains(e.target)) closePresetPop();\r
    });\r
    // Esc 收起\r
    document.addEventListener('keydown', (e) => {\r
      if (e.key === 'Escape') closePresetPop();\r
    });\r
    $('#preset-search').addEventListener('input', renderPresetPop);\r
\r
    // 保存 / 更新方案：已选中方案时直接覆盖，可输入新名实现重命名\r
    $('#preset-save').addEventListener('click', () => {\r
      try {\r
        let name = $('#preset-name').value.trim();\r
        if (currentScheme) {\r
          if (!name) name = currentScheme;         // 留空 = 更新当前方案\r
        } else if (!name) {\r
          figmaNotify('请先输入方案名');\r
          $('#preset-name').focus();\r
          return;\r
        }\r
\r
        let list = getPresets().filter((p) => p.name !== name);\r
        if (currentScheme && name !== currentScheme) {\r
          list = list.filter((p) => p.name !== currentScheme); // 改名：移除旧名\r
        }\r
        const scheme = readFormAsScheme(name);\r
        if (!scheme.cnFont || !scheme.enFont) {\r
          figmaNotify('字体信息缺失，请先选择中英文字体');\r
          return;\r
        }\r
        list.push(scheme);\r
\r
        const renamed = currentScheme && name !== currentScheme;\r
        setPresets(list);\r
        setCurrentLabel(name);\r
        $('#preset-name').value = '';\r
        figmaNotify((renamed ? '已重命名并保存：' : '已保存方案：') + name);\r
      } catch (e) {\r
        // 任何异常都明确报出来，避免「点了没反应」这种静默失败\r
        figmaNotify('保存失败：' + (e && e.message ? e.message : e));\r
      }\r
    });\r
\r
    // 导出全部方案\r
    $('#preset-export').addEventListener('click', () => {\r
      const all = getPresets();\r
      if (!all.length) { figmaNotify('当前没有可导出的方案'); return; }\r
      download('font-presets.json', JSON.stringify(all, null, 2), 'application/json');\r
    });\r
\r
    // 导入方案（按名称去重合并）\r
    $('#preset-import-btn').addEventListener('click', () => $('#preset-import').click());\r
    $('#preset-import').addEventListener('change', (e) => {\r
      const file = e.target.files[0];\r
      if (!file) return;\r
      const r = new FileReader();\r
      r.onload = () => {\r
        try {\r
          const imported = JSON.parse(r.result);\r
          if (!Array.isArray(imported)) throw new Error('格式错误');\r
          const merged = getPresets();\r
          let added = 0;\r
          imported.forEach((s) => {\r
            if (!s || typeof s.name !== 'string') return;\r
            const i = merged.findIndex((x) => x.name === s.name);\r
            if (i >= 0) { merged[i] = s; } else { merged.push(s); added++; }\r
          });\r
          setPresets(merged);\r
          figmaNotify(\`已导入 \${imported.length} 个方案（新增 \${added}）\`);\r
        } catch { figmaNotify('JSON 解析失败，请检查文件'); }\r
      };\r
      r.readAsText(file);\r
      e.target.value = '';\r
    });\r
\r
    renderPresetPop();\r
\r
    /* ============================================================\r
       批量样式方案预设（仅批量样式功能 · 顶部下拉选择器）\r
       与字体混排预设相互独立：独立下拉、独立数据（共用底层存储通道）\r
       ============================================================ */\r
    let styleCurrent = '';\r
\r
    const getStylePresets = () => stylePresets;\r
    const setStylePresets = (list) => {\r
      stylePresets = Array.isArray(list) ? list : [];\r
      persistPresets();\r
      renderStylePresetPop();\r
    };\r
\r
    // 读取当前表单（含各开关状态），组成一个方案对象\r
    function readStyleFormAsScheme(name) {\r
      return {\r
        name,\r
        fillOn: $('#fill-on').checked,\r
        fill: readPaintConfig('fill'),                    // 纯色或渐变\r
        fillColor: hexToRgb($('#fill-color').value),     // 保留纯色字段：旧版插件读它做回退\r
        radiusOn: $('#radius-on').checked,\r
        radius: parseFloat($('#radius').value) || 0,\r
        strokeOn: $('#stroke-on').checked,\r
        stroke: readPaintConfig('stroke'),\r
        strokeColor: hexToRgb($('#stroke-color').value),\r
        strokeWeight: parseFloat($('#stroke-weight').value) || 0,\r
        strokeAlign: $('#stroke-align').value,\r
        ...readExtraEffects(true),\r
        shadowOn: $('#shadow-on').checked,\r
        shadow: {\r
          color: readColorValue('shadow-color'), blendMode: $('#shadow-color').dataset.blend || 'NORMAL',\r
          offsetX: parseFloat($('#shadow-x').value) || 0,\r
          offsetY: parseFloat($('#shadow-y').value) || 0,\r
          blur: parseFloat($('#shadow-blur').value) || 0,\r
          spread: parseFloat($('#shadow-spread').value) || 0,\r
        },\r
      };\r
    }\r
\r
    function setStyleCurrentLabel(name) {\r
      styleCurrent = name || '';\r
      const cur = $('#sp-current');\r
      cur.textContent = name || '未选择方案';\r
      cur.classList.toggle('empty', !name);\r
      // 选中方案后，保存按钮变为「更新当前方案」，改完直接覆盖\r
      const saveBtn = $('#sp-save');\r
      const nameInput = $('#sp-name');\r
      if (name) {\r
        saveBtn.textContent = '更新「' + name + '」';\r
        nameInput.placeholder = '重命名（留空保持不变）';\r
      } else {\r
        saveBtn.textContent = '保存为方案';\r
        nameInput.placeholder = '新方案名，如 卡片蓝底';\r
      }\r
    }\r
\r
    function renderStylePresetPop() {\r
      const list = $('#sp-pop-list');\r
      const q = ($('#sp-search').value || '').trim().toLowerCase();\r
      const items = getStylePresets().filter((p) => p.name.toLowerCase().includes(q));\r
      list.innerHTML = '';\r
      $('#sp-pop-empty').style.display = items.length ? 'none' : 'block';\r
\r
      items.forEach((p) => {\r
        const row = document.createElement('button');\r
        row.className = 'preset-row' + (p.name === styleCurrent ? ' on' : '');\r
\r
        const name = document.createElement('span');\r
        name.className = 'preset-row-name';\r
        name.textContent = p.name;\r
        row.append(name);\r
\r
        if (p.name === styleCurrent) {\r
          const tip = document.createElement('span');\r
          tip.className = 'preset-row-tip';\r
          tip.textContent = '当前';\r
          row.append(tip);\r
        }\r
\r
        const up = document.createElement('span'); up.textContent = '↑'; up.title = '上移'; up.onclick = (ev) => { ev.stopPropagation(); moveStylePreset(p.name, -1); }; row.append(up);\r
        const down = document.createElement('span'); down.textContent = '↓'; down.title = '下移'; down.onclick = (ev) => { ev.stopPropagation(); moveStylePreset(p.name, 1); }; row.append(down);\r
\r
        const del = document.createElement('span');\r
        del.className = 'preset-row-del';\r
        del.textContent = '×';\r
        del.title = '删除该方案';\r
        del.onclick = (ev) => { ev.stopPropagation(); deleteStylePreset(p.name); };\r
        row.append(del);\r
\r
        row.onclick = () => {\r
          // 再次点击「当前」方案 = 取消选择，恢复识别回填（守卫见 fillStyleFromDetect）\r
          if (p.name === styleCurrent) {\r
            setStyleCurrentLabel('');\r
            closeStylePop();\r
            figmaNotify('已取消方案，恢复识别回填');\r
            detectActive();\r
            return;\r
          }\r
          selectStylePreset(p.name);\r
        };\r
        list.append(row);\r
      });\r
    }\r
\r
    // 选中方案 → 回填表单（不直接改文档，需再点「应用批量样式」）\r
    function selectStylePreset(name) {\r
      const p = getStylePresets().find((x) => x.name === name);\r
      if (!p) return;\r
      applyStylePresetToForm(p);\r
      setStyleCurrentLabel(name);\r
      closeStylePop();\r
      figmaNotify('已载入方案：' + name);\r
    }\r
\r
    function deleteStylePreset(name) {\r
      setStylePresets(getStylePresets().filter((p) => p.name !== name));\r
      if (styleCurrent === name) setStyleCurrentLabel('');\r
    }\r
\r
    function applyStylePresetToForm(p) {\r
      $('#fill-on').checked = !!p.fillOn;\r
      $('#fill-color').value = rgbToHex(p.fillColor);\r
      // 新格式带 fill/stroke（纯色或渐变）；旧方案只有 fillColor，回退为纯色\r
      setPaintConfig('fill', p.fill || (p.fillColor ? { kind: 'solid', color: p.fillColor } : null));\r
      $('#radius-on').checked = !!p.radiusOn;\r
      $('#radius').value = p.radius != null ? p.radius : '';\r
      $('#stroke-on').checked = !!p.strokeOn;\r
      $('#stroke-color').value = rgbToHex(p.strokeColor);\r
      setPaintConfig('stroke', p.stroke || (p.strokeColor ? { kind: 'solid', color: p.strokeColor } : null));\r
      $('#stroke-weight').value = p.strokeWeight != null ? p.strokeWeight : '';\r
      if (p.strokeAlign) {\r
        $('#stroke-align').value = p.strokeAlign;\r
        syncAlignDisplay();\r
      }\r
      setExtraEffects(p);\r
      $('#shadow-on').checked = !!p.shadowOn;\r
      if (p.shadow) {\r
        setColorValue('shadow-color', { ...p.shadow.color, blendMode: p.shadow.blendMode });\r
        $('#shadow-x').value = p.shadow.offsetX != null ? p.shadow.offsetX : '';\r
        $('#shadow-y').value = p.shadow.offsetY != null ? p.shadow.offsetY : '';\r
        syncOuterAngle();\r
        $('#shadow-blur').value = p.shadow.blur != null ? p.shadow.blur : '';\r
        $('#shadow-spread').value = p.shadow.spread != null ? p.shadow.spread : '';\r
      }\r
      syncStyleCards();\r
    }\r
\r
    // 让「描边对齐」下拉的文字与实际取值保持一致（程序赋值后必须手动同步）\r
    function syncAlignDisplay() {\r
      if (ddRegistry['stroke-align']) ddRegistry['stroke-align'].syncDisplay();\r
    }\r
\r
    function openStylePop() {\r
      closeAllPickers();\r
      $('#sp-pop').classList.add('open');\r
      $('#sp-bar').classList.add('open');\r
    }\r
    function closeStylePop() {\r
      $('#sp-pop').classList.remove('open');\r
      $('#sp-bar').classList.remove('open');\r
    }\r
\r
    $('#sp-trigger').addEventListener('click', (e) => {\r
      e.stopPropagation();\r
      $('#sp-pop').classList.contains('open') ? closeStylePop() : openStylePop();\r
    });\r
    document.addEventListener('click', (e) => {\r
      if (!$('#sp-bar').contains(e.target)) closeStylePop();\r
    });\r
    document.addEventListener('keydown', (e) => {\r
      if (e.key === 'Escape') closeStylePop();\r
    });\r
    $('#sp-search').addEventListener('input', renderStylePresetPop);\r
\r
    // 保存 / 更新方案：已选中方案时直接覆盖，可输入新名实现重命名\r
    $('#sp-save').addEventListener('click', () => {\r
      try {\r
        let name = $('#sp-name').value.trim();\r
        if (styleCurrent) {\r
          if (!name) name = styleCurrent;            // 留空 = 更新当前方案\r
        } else if (!name) {\r
          figmaNotify('请先输入方案名');\r
          $('#sp-name').focus();\r
          return;\r
        }\r
\r
        let list = getStylePresets().filter((p) => p.name !== name);\r
        if (styleCurrent && name !== styleCurrent) {\r
          list = list.filter((p) => p.name !== styleCurrent); // 改名：移除旧名\r
        }\r
        list.push(readStyleFormAsScheme(name));\r
\r
        const renamed = styleCurrent && name !== styleCurrent;\r
        setStylePresets(list);\r
        setStyleCurrentLabel(name);\r
        $('#sp-name').value = '';\r
        figmaNotify((renamed ? '已重命名并保存：' : '已保存方案：') + name);\r
      } catch (e) {\r
        figmaNotify('保存失败：' + (e && e.message ? e.message : e));\r
      }\r
    });\r
\r
    // 导出全部方案\r
    $('#sp-export').addEventListener('click', () => {\r
      const all = getStylePresets();\r
      if (!all.length) { figmaNotify('当前没有可导出的方案'); return; }\r
      download('bulk-styles-presets.json', JSON.stringify(all, null, 2), 'application/json');\r
    });\r
\r
    // 导入方案（按名称去重合并）\r
    $('#sp-import-btn').addEventListener('click', () => $('#sp-import').click());\r
    $('#sp-import').addEventListener('change', (e) => {\r
      const file = e.target.files[0];\r
      if (!file) return;\r
      const r = new FileReader();\r
      r.onload = () => {\r
        try {\r
          const imported = JSON.parse(r.result);\r
          if (!Array.isArray(imported)) throw new Error('格式错误');\r
          const merged = getStylePresets();\r
          let added = 0;\r
          imported.forEach((s) => {\r
            if (!s || typeof s.name !== 'string') return;\r
            const i = merged.findIndex((x) => x.name === s.name);\r
            if (i >= 0) { merged[i] = s; } else { merged.push(s); added++; }\r
          });\r
          setStylePresets(merged);\r
          figmaNotify(\`已导入 \${imported.length} 个方案（新增 \${added}）\`);\r
        } catch { figmaNotify('JSON 解析失败，请检查文件'); }\r
      };\r
      r.readAsText(file);\r
      e.target.value = '';\r
    });\r
\r
    renderStylePresetPop();\r
\r
    // ---- 通知主进程（非插件环境静默） ----\r
    function figmaNotify(msg) {\r
      try { parent.postMessage({ pluginMessage: { type: 'notify', msg } }, '*'); } catch { /* ignore */ }\r
    }\r
\r
    // ---- 批量样式：应用 ----\r
    $('#style-apply').addEventListener('click', () => {\r
      const cfg = {\r
        remove: Object.entries({ fill:'fill-on',stroke:'stroke-on',cornerRadius:'radius-on',shadow:'shadow-on',innerShadow:'innerShadow-on',layerBlur:'layerBlur-on',backgroundBlur:'backgroundBlur-on' }).filter(([,id]) => !document.getElementById(id).checked).map(([key]) => key),\r
        fill: $('#fill-on').checked ? readPaintConfig('fill') : null,\r
        cornerRadius: $('#radius-on').checked ? (parseFloat($('#radius').value) || 0) : null,\r
        stroke: $('#stroke-on').checked ? readPaintConfig('stroke') : null,\r
        strokeWeight: $('#stroke-on').checked ? (parseFloat($('#stroke-weight').value) || 0) : null,\r
        strokeAlign: $('#stroke-on').checked ? $('#stroke-align').value : null,\r
        ...readExtraEffects(false),\r
        shadow: $('#shadow-on').checked ? {\r
          color: readColorValue('shadow-color'), blendMode: $('#shadow-color').dataset.blend || 'NORMAL',\r
          offsetX: parseFloat($('#shadow-x').value) || 0,\r
          offsetY: parseFloat($('#shadow-y').value) || 0,\r
          blur: parseFloat($('#shadow-blur').value) || 0,\r
          spread: parseFloat($('#shadow-spread').value) || 0,\r
        } : null,\r
      };\r
      send({ type: 'bulk-styles', config: cfg });\r
      $('#style-status').textContent = '应用中…';\r
    });\r
\r
    // ---- 导出压缩 ----\r
    // 滑块进度着色：不依赖系统强调色，保证各机器配色一致\r
    function paintRange(el) {\r
      const min = parseFloat(el.min), max = parseFloat(el.max);\r
      const p = max > min ? ((parseFloat(el.value) - min) / (max - min)) * 100 : 0;\r
      el.style.background = el.disabled\r
        ? '#ECE7E3'\r
        : \`linear-gradient(90deg, #FF9161 0%, #FF5A2B \${p}%, #ECE7E3 \${p}%, #ECE7E3 100%)\`;\r
    }\r
\r
    const exportRows = $('#exp-rows');\r
    let exportBusy = false;\r
    function updateExportButton() {\r
      const count = exportRows.childElementCount;\r
      $('#export-btn').disabled = exportBusy || !count;\r
      $('#export-btn').textContent = count ? '导出选中素材（每个 ' + count + ' 张）' : '请新增导出设置';\r
    }\r
    function addExportRow() {\r
      const row = $('#exp-template').content.firstElementChild.cloneNode(true);\r
      const scale = row.querySelector('.exp-scale');\r
      for (let n = 0.5; n <= 4; n += 0.5) scale.add(new Option(n + '×', n));\r
      scale.value = '1';\r
      const details = row.querySelector('.exp-details');\r
      const options = row.querySelector('.exp-options');\r
      options.onclick = () => {\r
        details.hidden = !details.hidden;\r
        options.setAttribute('aria-expanded', String(!details.hidden));\r
      };\r
      const range = details.querySelector('.exp-quality');\r
      range.oninput = () => {\r
        range.previousElementSibling.value = range.value;\r
        paintRange(range);\r
      };\r
      range.oninput();\r
      row.querySelector('.exp-remove').onclick = () => { row.remove(); updateExportButton(); };\r
      exportRows.appendChild(row);\r
      updateExportButton();\r
    }\r
    $('#exp-add').onclick = addExportRow;\r
    addExportRow();\r
\r
    // 本次导出收集到的文件：{ path: '0911/1555/HR面霜-11主图-1.jpg', blob }\r
    let pendingFiles = [];\r
    let encodingFailures = [];\r
    let exportDir = null;   // 用户选中的保存目录（FileSystemDirectoryHandle）\r
    // 分片处理链：JPG/WebP 要过 canvas 重编码（异步），必须串行排队、并在打包前 await 干净。\r
    // 否则主进程发完最后一个分片就立刻发 export-done，末尾节点还没入列就被封包丢掉。\r
    let chunkChain = Promise.resolve();\r
\r
    $('#export-btn').addEventListener('click', async () => {\r
      const configs = Array.from(exportRows.children, row => ({\r
        format: row.querySelector('.exp-format').value,\r
        scale: Number(row.querySelector('.exp-scale').value),\r
        quality: Number(row.querySelector('.exp-quality').value),\r
      }));\r
      exportBusy = true;\r
      updateExportButton();\r
      // 路径选择弹窗必须在「点击」这个用户手势内发起，否则浏览器会直接拒绝，\r
      // 因此先选好文件夹，再开始导出（导出可能耗时数秒，会耗尽手势有效期）。\r
      let dir = null;\r
      if (typeof window.showDirectoryPicker === 'function') {\r
        try {\r
          dir = await window.showDirectoryPicker({ id: 'figma-toolbox-export', mode: 'readwrite' });\r
        } catch (e) {\r
          if (e && e.name === 'AbortError') { $('#exp-status').textContent = '已取消导出'; exportBusy = false; updateExportButton(); return; }\r
          dir = null;   // 环境不支持 / 被安全策略拦截 → 回退为直接下载\r
        }\r
      }\r
\r
      pendingFiles = [];\r
      exportDir = dir;\r
      $('#exp-status').textContent = dir ? '导出中…（保存到所选文件夹）' : '导出中…（将直接下载）';\r
      send({ type: 'export', configs });\r
    });\r
\r
    // 单个分片：JPG / WebP 用 canvas 重编码控制质量（Figma API 无 quality 参数），PNG 在质量 1 时原样保留\r
    async function handleChunk(msg) {\r
      const ext = msg.format === 'JPG' ? 'jpg' : msg.format === 'WEBP' ? 'webp' : 'png';\r
      const srcMime = msg.format === 'JPG' ? 'image/jpeg' : msg.format === 'WEBP' ? 'image/png' : 'image/png';\r
      const mime = msg.format === 'JPG' ? 'image/jpeg' : msg.format === 'WEBP' ? 'image/webp' : 'image/png';\r
      const src = new Blob([msg.bytes], { type: srcMime });\r
      let out = src;\r
      if (msg.format !== 'PNG' || msg.quality < 1) {\r
        try {\r
          const bmp = await createImageBitmap(src);\r
          const c = document.createElement('canvas');\r
          c.width = bmp.width; c.height = bmp.height;\r
          const ctx = c.getContext('2d');\r
          try { ctx.drawImage(bmp, 0, 0); } finally { bmp.close(); }\r
          // PNG 编码器忽略 quality 参数，先按质量调整 RGB 色阶并保留透明度。\r
          if (msg.format === 'PNG') {\r
            const pixels = ctx.getImageData(0, 0, c.width, c.height);\r
            const levels = Math.round(255 ** msg.quality);\r
            const lut = Uint8Array.from({ length: 256 }, (_, v) => Math.round(Math.round(v * levels / 255) * 255 / levels));\r
            for (let i = 0; i < pixels.data.length; i += 4) {\r
              for (let channel = 0; channel < 3; channel++) pixels.data[i + channel] = lut[pixels.data[i + channel]];\r
            }\r
            ctx.putImageData(pixels, 0, 0);\r
          }\r
          out = await new Promise((resolve, reject) => c.toBlob(blob => {\r
            if (blob?.type === mime) resolve(blob);\r
            else reject(new Error('编码失败'));\r
          }, mime, msg.quality));\r
        } catch (e) { throw e; }\r
      }\r
      pendingFiles.push({ path: (msg.path || 'export') + '.' + ext, blob: out });\r
    }\r
\r
    // 导出完成 → 落盘\r
    // 关键点：handleChunk 是异步的（JPG/WebP 走 canvas 重编码），而主进程发完最后一个分片后\r
    // 会立刻发 export-done。所以这里必须先把分片链 await 干净，再取 pendingFiles 打包，\r
    // 否则末尾 1~2 个文件还没入列就已封包 —— 表现为「选中 6 个只导出 4 个」。\r
    async function finalizeExport(msg) {\r
      await chunkChain;\r
      chunkChain = Promise.resolve();\r
\r
      // 兜底：以主进程报告的成功数为准，若仍有在途分片就给一点点缓冲再打包\r
      const expect = typeof msg?.count === 'number' ? msg.count - encodingFailures.length : pendingFiles.length;\r
      const t0 = Date.now();\r
      while (pendingFiles.length < expect && Date.now() - t0 < 1000) {\r
        await new Promise((r) => setTimeout(r, 20));\r
      }\r
\r
      const files = pendingFiles;\r
      const dir = exportDir;\r
      const failed = ((msg && msg.failed) || []).concat(encodingFailures);\r
      encodingFailures = [];\r
      pendingFiles = [];\r
      exportDir = null;\r
\r
      if (!files.length) {\r
        $('#exp-status').textContent = failed.length\r
          ? \`导出失败：\${failed.length} 个节点无法导出（\${failed.slice(0, 3).join('、')}）\`\r
          : '没有可导出的节点';\r
        return;\r
      }\r
\r
      // 数量对不上 / 有失败节点，一定要在状态栏说清楚，不能再静默丢文件\r
      let tail = '';\r
      if (files.length < expect) tail += \`；注意：仅收到 \${files.length}/\${expect} 个分片\`;\r
      if (failed.length) {\r
        tail += \`；\${failed.length} 个导出失败：\${failed.slice(0, 3).join('、')}\${failed.length > 3 ? '…' : ''}\`;\r
      }\r
\r
      try {\r
        if (dir) {\r
          if (files.length === 1) {\r
            // 单个目标：按路径规则自动建子目录后直接存图片\r
            const savedPath = await writeIntoDir(dir, files[0]);\r
            $('#exp-status').textContent = '已保存：' + savedPath + tail;\r
          } else {\r
            // 多个目标：自动打包为 zip（包内保留目录结构）后保存\r
            const name = await writeIntoDir(dir, { path: zipBaseName(files) + '.zip', blob: await buildZip(files) });\r
            $('#exp-status').textContent = \`已打包保存：\${name}（\${files.length} 个文件）\` + tail;\r
          }\r
          return;\r
        }\r
\r
        // 回退：当前环境不支持选择路径 → 直接下载（zip 内仍保留目录结构）\r
        if (files.length === 1) {\r
          triggerDownload(files[0].path.replace(/\\//g, '_'), files[0].blob);\r
          $('#exp-status').textContent = '已下载：' + files[0].path.split('/').pop() + tail;\r
        } else {\r
          const name = zipBaseName(files) + '.zip';\r
          triggerDownload(name, await buildZip(files));\r
          $('#exp-status').textContent = \`已打包下载：\${name}（\${files.length} 个文件）\` + tail;\r
        }\r
      } catch (e) {\r
        $('#exp-status').textContent = '保存失败：' + ((e && e.message) || e);\r
      }\r
    }\r
\r
    // 按相对路径写进用户选中的目录，缺失的中间目录自动创建\r
    async function writeIntoDir(dir, file) {\r
      const segs = file.path.split('/').filter(Boolean);\r
      const name = segs.pop() || 'export';\r
      let d = dir;\r
      for (const s of segs) d = await d.getDirectoryHandle(s, { create: true });\r
      const dot = name.lastIndexOf('.');\r
      const base = dot > 0 ? name.slice(0, dot) : name;\r
      const ext = dot > 0 ? name.slice(dot) : '';\r
      let candidate = name;\r
      for (let index = 2; ; index++) {\r
        try { await d.getFileHandle(candidate); }\r
        catch (error) {\r
          if (error.name === 'NotFoundError') break;\r
          if (error.name !== 'TypeMismatchError') throw error;\r
        }\r
        candidate = base + '-' + index + ext;\r
      }\r
      const fh = await d.getFileHandle(candidate, { create: true });\r
      const w = await fh.createWritable();\r
      try { await w.write(file.blob); await w.close(); }\r
      catch (error) { await w.abort().catch(() => {}); throw error; }\r
      return segs.concat(candidate).join('/');\r
    }\r
\r
    // 压缩包名：所有文件的共同顶层目录名；没有共同目录时叫「批量导出」\r
    function zipBaseName(files) {\r
      const uniq = Array.from(new Set(files.map((f) => f.path.split('/')[0])));\r
      return uniq.length === 1 ? uniq[0] : '批量导出';\r
    }\r
\r
    function triggerDownload(name, blob) {\r
      const u = URL.createObjectURL(blob);\r
      const a = document.createElement('a');\r
      a.href = u; a.download = name;\r
      document.body.appendChild(a); a.click(); a.remove();\r
      setTimeout(() => URL.revokeObjectURL(u), 1000);\r
    }\r
    function download(name, text, mime) {\r
      triggerDownload(name, new Blob([text], { type: mime }));\r
    }\r
\r
    /* ============================================================\r
       极简 ZIP 打包（STORE 方式）\r
       图片本身已是压缩格式，再 deflate 收益极小，直接原样打包即可，\r
       这样无需引入任何第三方库，插件保持零依赖。\r
       ============================================================ */\r
    const CRC_TABLE = (() => {\r
      const t = new Uint32Array(256);\r
      for (let i = 0; i < 256; i++) {\r
        let c = i;\r
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);\r
        t[i] = c >>> 0;\r
      }\r
      return t;\r
    })();\r
\r
    function crc32(buf) {\r
      let c = 0xffffffff;\r
      for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);\r
      return (c ^ 0xffffffff) >>> 0;\r
    }\r
\r
    async function buildZip(files) {\r
      const enc = new TextEncoder();\r
      const parts = [];    // 本地文件头 + 文件数据\r
      const central = [];  // 中央目录\r
      let offset = 0;\r
\r
      const now = new Date();\r
      const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);\r
      const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();\r
\r
      for (const f of files) {\r
        const nameBytes = enc.encode(f.path);\r
        const data = new Uint8Array(await f.blob.arrayBuffer());\r
        const crc = crc32(data);\r
\r
        // 本地文件头（30 字节固定部分）\r
        const lh = new DataView(new ArrayBuffer(30));\r
        lh.setUint32(0, 0x04034b50, true);          // 签名\r
        lh.setUint16(4, 20, true);                  // 解压所需版本\r
        lh.setUint16(6, 0x0800, true);              // 通用标志：文件名 UTF-8（中文名必需）\r
        lh.setUint16(8, 0, true);                   // 压缩方式 0 = 不压缩\r
        lh.setUint16(10, dosTime, true);\r
        lh.setUint16(12, dosDate, true);\r
        lh.setUint32(14, crc, true);\r
        lh.setUint32(18, data.length, true);        // 压缩后大小\r
        lh.setUint32(22, data.length, true);        // 原始大小\r
        lh.setUint16(26, nameBytes.length, true);\r
        lh.setUint16(28, 0, true);                  // 扩展字段长度\r
        parts.push(new Uint8Array(lh.buffer), nameBytes, data);\r
\r
        // 中央目录项（46 字节固定部分）\r
        const ch = new DataView(new ArrayBuffer(46));\r
        ch.setUint32(0, 0x02014b50, true);\r
        ch.setUint16(4, 20, true);                  // 创建版本\r
        ch.setUint16(6, 20, true);                  // 解压所需版本\r
        ch.setUint16(8, 0x0800, true);\r
        ch.setUint16(10, 0, true);\r
        ch.setUint16(12, dosTime, true);\r
        ch.setUint16(14, dosDate, true);\r
        ch.setUint32(16, crc, true);\r
        ch.setUint32(20, data.length, true);\r
        ch.setUint32(24, data.length, true);\r
        ch.setUint16(28, nameBytes.length, true);\r
        ch.setUint16(30, 0, true);                  // 扩展字段\r
        ch.setUint16(32, 0, true);                  // 注释\r
        ch.setUint16(34, 0, true);                  // 起始磁盘号\r
        ch.setUint16(36, 0, true);                  // 内部属性\r
        ch.setUint32(38, 0, true);                  // 外部属性\r
        ch.setUint32(42, offset, true);             // 本地头相对偏移\r
        central.push(new Uint8Array(ch.buffer), nameBytes);\r
\r
        offset += 30 + nameBytes.length + data.length;\r
      }\r
\r
      const cdSize = central.reduce((n, p) => n + p.length, 0);\r
\r
      // 结束记录（22 字节）\r
      const eocd = new DataView(new ArrayBuffer(22));\r
      eocd.setUint32(0, 0x06054b50, true);\r
      eocd.setUint16(4, 0, true);\r
      eocd.setUint16(6, 0, true);\r
      eocd.setUint16(8, files.length, true);\r
      eocd.setUint16(10, files.length, true);\r
      eocd.setUint32(12, cdSize, true);\r
      eocd.setUint32(16, offset, true);\r
      eocd.setUint16(20, 0, true);                  // 注释长度\r
\r
      return new Blob(parts.concat(central, [new Uint8Array(eocd.buffer)]), { type: 'application/zip' });\r
    }\r
\r
    // 供自动化校验脚本调用\r
    window.__zipKit = { buildZip, crc32, zipBaseName };\r
\r
    // ---- 斜切 Tab（SkewDat 风格） ----\r
    // 预览用的正方形边长（用户坐标），与 SVG 里 rect 的 width/height 保持一致\r
    const SKEW_BASE = 40;\r
\r
    // 实时画出「当前参数会把图层变成什么形状」：\r
    // 用与写入端完全相同的矩阵（列归一化的斜切矩阵），\r
    // 于是"斜切=平行四边形"和"两角相消=旋转"都能一眼看出来。\r
    function updateSkewPreview(x, y) {\r
      const ta = Math.tan((x * Math.PI) / 180);\r
      const tb = Math.tan((y * Math.PI) / 180);\r
      const k0 = Math.hypot(1, tb) || 1; // 列 0 = (1, tanβ)\r
      const k1 = Math.hypot(ta, 1) || 1; // 列 1 = (tanα, 1)\r
      const m00 = 1 / k0, m10 = tb / k0, m01 = ta / k1, m11 = 1 / k1;\r
\r
      // 自适应缩放，保证斜切到 ±60° 时仍完整落在预览框内\r
      const pts = [[0, 0], [SKEW_BASE, 0], [0, SKEW_BASE], [SKEW_BASE, SKEW_BASE]]\r
        .map(([px, py]) => [m00 * px + m01 * py, m10 * px + m11 * py]);\r
      const xs = pts.map((p) => p[0]);\r
      const ys = pts.map((p) => p[1]);\r
      const bw = Math.max.apply(null, xs) - Math.min.apply(null, xs);\r
      const bh = Math.max.apply(null, ys) - Math.min.apply(null, ys);\r
      const fit = Math.min(1, 106 / (bw || 1), 48 / (bh || 1));\r
\r
      const cx = 130, cy = 33; // viewBox 260×66 的中心\r
      const tx = cx - ((m00 * SKEW_BASE) / 2 + (m01 * SKEW_BASE) / 2) * fit;\r
      const ty = cy - ((m10 * SKEW_BASE) / 2 + (m11 * SKEW_BASE) / 2) * fit;\r
      $('#sp-g').setAttribute(\r
        'transform',\r
        'matrix(' + (m00 * fit) + ',' + (m10 * fit) + ',' + (m01 * fit) + ',' + (m11 * fit) + ',' + tx + ',' + ty + ')'\r
      );\r
\r
      // 虚线参考框 = 未斜切的正方形，用来对比\r
      const side = SKEW_BASE * fit;\r
      const ref = $('#sp-ref');\r
      ref.setAttribute('x', cx - side / 2);\r
      ref.setAttribute('y', cy - side / 2);\r
      ref.setAttribute('width', side);\r
      ref.setAttribute('height', side);\r
\r
      // 总斜切量 = α + β；为 0 而滑块非 0 时，结果只是一次旋转\r
      const total = x + y;\r
      const note = $('#sp-note');\r
      if ((x !== 0 || y !== 0) && Math.abs(total) < 4) {\r
        note.className = 'sp-note warn';\r
        note.textContent = '总斜切量 ≈ ' + total.toFixed(0) + '°：两个方向相互抵消，结果是旋转';\r
      } else {\r
        note.className = 'sp-note';\r
        note.textContent = '总斜切量 α+β = ' + total.toFixed(0) + '°';\r
      }\r
    }\r
\r
    const skewValues = {x:0,y:0};\r
    function readSkew() { return {...skewValues}; }\r
    function refreshSkew() { updateSkewPreview(skewValues.x,skewValues.y); }\r
    const setX = angleControl($('#skew-x-num'),'水平斜切 · 竖边倾角',0,a=>{ skewValues.x=a; refreshSkew(); },true);\r
    const setY = angleControl($('#skew-y-num'),'垂直斜切 · 横边倾角',0,a=>{ skewValues.y=a; refreshSkew(); },true);\r
    function setSkew(x,y) { setX(x,true); setY(y,true); }\r
\r
    document.querySelectorAll('#skew [data-skew]').forEach(b=>{\r
      b.onclick = () => setSkew(...b.dataset.skew.split(',').map(Number));\r
    });\r
    refreshSkew();\r
    $('#skew-reset').addEventListener('click', () => setSkew(0, 0));\r
    $('#skew-sync').addEventListener('click', () => {\r
      $('#skew-status').textContent = '读取中…';\r
      send({ type: 'detect-skew' });\r
    });\r
    $('#skew-apply').addEventListener('click', () => {\r
      const cfg = { skewX: readSkew().x, skewY: readSkew().y };\r
      $('#skew-status').textContent = '应用斜切中…';\r
      send({ type: 'skew', config: cfg });\r
    });\r
\r
    // ---- 兜底：非插件环境（浏览器直接打开预览）填充示例 ----\r
    if (window.parent === window) {\r
      setTimeout(() => {\r
        if (!fontFamilies) {\r
          applyFontList({\r
            families: [\r
              { family: 'Inter', styles: ['Regular', 'Medium', 'Bold'] },\r
              { family: 'Roboto', styles: ['Regular', 'Bold'] },\r
              { family: '苹方-简', styles: ['Regular', 'Semibold'] },\r
              { family: '思源黑体', styles: ['Regular', 'Bold'] },\r
            ],\r
          });\r
          setPresets([\r
            { name: '中文正文 14/12', cnFont: { family: '苹方-简', style: 'Regular' }, enFont: { family: 'Inter', style: 'Regular' }, cnSize: 14, enSize: 12, cnColor: hexToRgb('#222222'), enColor: hexToRgb('#444444') },\r
            { name: '中英混排标题 20/18', cnFont: { family: '苹方-简', style: 'Semibold' }, enFont: { family: 'Inter', style: 'Bold' }, cnSize: 20, enSize: 18, cnColor: hexToRgb('#111111'), enColor: hexToRgb('#FF5A2B') },\r
          ]);\r
        }\r
        if (!getStylePresets().length) {\r
          setStylePresets([\r
            { name: '卡片蓝底 圆角8', fillOn: true, fillColor: hexToRgb('#60A5FA'), radiusOn: true, radius: 8, strokeOn: false, strokeColor: hexToRgb('#111827'), strokeWeight: 1, strokeAlign: 'INSIDE', shadowOn: true, shadow: { color: hexToRgba('#000000'), offsetX: 0, offsetY: 4, blur: 12, spread: 0 } },\r
            { name: '描边卡片 无填充', fillOn: false, fillColor: hexToRgb('#000000'), radiusOn: true, radius: 4, strokeOn: true, strokeColor: hexToRgb('#111827'), strokeWeight: 1.5, strokeAlign: 'OUTSIDE', shadowOn: false, shadow: { color: hexToRgba('#000000'), offsetX: 0, offsetY: 0, blur: 0, spread: 0 } },\r
            { name: '橙渐变 线性135°', fillOn: true, fill: { kind: 'gradient', gradient: { gradientType: 'GRADIENT_LINEAR', angle: 135, stops: [{ color: hexToRgba('#FF9161'), position: 0 }, { color: hexToRgba('#FF5A2B'), position: 1 }] } }, fillColor: hexToRgb('#FF5A2B'), radiusOn: true, radius: 12, strokeOn: false, strokeColor: hexToRgb('#111827'), strokeWeight: 1, strokeAlign: 'INSIDE', shadowOn: false, shadow: { color: hexToRgba('#000000'), offsetX: 0, offsetY: 0, blur: 0, spread: 0 } },\r
            { name: '径向高光', fillOn: true, fill: { kind: 'gradient', gradient: { gradientType: 'GRADIENT_RADIAL', angle: 0, stops: [{ color: hexToRgba('#FFFFFF'), position: 0 }, { color: hexToRgba('#93C5FD'), position: 1 }] } }, fillColor: hexToRgb('#93C5FD'), radiusOn: true, radius: 12, strokeOn: false, strokeColor: hexToRgb('#111827'), strokeWeight: 1, strokeAlign: 'INSIDE', shadowOn: false, shadow: { color: hexToRgba('#000000'), offsetX: 0, offsetY: 0, blur: 0, spread: 0 } },\r
          ]);\r
        }\r
      }, 200);\r
    }\r
    initializeStyleControls();\r
    const syncOuterAngle = shadowDial('shadow','投影角度');\r
    const syncInnerAngle = shadowDial('inner','内阴影角度');\r
  <\/script>\r
</body>\r
</html>\r
\r
\r
\r
\r
\r
\r
\r
\r
`, { width: PANEL_WIDTH, height: 920 });
  var STORE_KEY = "figma-toolbox-presets";
  void figma.clientStorage.getAsync(STORE_KEY).then((data) => warmFontPresets(data == null ? void 0 : data.fontPresets)).catch(() => {
  });
  figma.on("selectionchange", () => {
    figma.ui.postMessage({ type: "selection-changed" });
  });
  var fontFamilies = null;
  figma.ui.onmessage = async (msg) => {
    var _a, _b, _c, _d, _e;
    if (msg.type === "rendered-rows") return acceptRenderedRows(msg);
    if (msg.type === "reflect") return reflect(msg.options, msg.token);
    if (msg.type === "list-fonts") {
      try {
        if (!fontFamilies) {
          const fonts = await figma.listAvailableFontsAsync();
          fontFamilies = collapseFontFamilies(fonts);
        }
        figma.ui.postMessage({ type: "fonts-list", families: fontFamilies });
      } catch (e) {
        fontFamilies = null;
        figma.ui.postMessage({
          type: "fonts-list",
          families: [],
          error: e instanceof Error ? e.message : String(e)
        });
      }
      return;
    }
    if (msg.type === "reflection-presets") {
      const key2 = "figma-toolbox-reflections-v1";
      try {
        const items = (_b = (_a = msg.items) != null ? _a : await figma.clientStorage.getAsync(key2)) != null ? _b : [];
        if (!Array.isArray(items)) throw Error("预设数据格式错误");
        if (msg.items) await figma.clientStorage.setAsync(key2, items);
        figma.ui.postMessage({ type: "reflection-presets-result", items });
      } catch (e) {
        figma.ui.postMessage({ type: "reflection-presets-result", error: String(e) });
      }
      return;
    }
    if (msg.type === "storage-load") {
      try {
        const data = await figma.clientStorage.getAsync(STORE_KEY);
        figma.ui.postMessage({ type: "storage-data", data: data || null });
      } catch (e) {
        figma.notify("读取方案失败：" + (e instanceof Error ? e.message : String(e)));
      }
      return;
    }
    if (msg.type === "storage-save") {
      try {
        const d = msg.data || {};
        void warmFontPresets(d.fontPresets);
        await figma.clientStorage.setAsync(STORE_KEY, {
          fontPresets: Array.isArray(d.fontPresets) ? d.fontPresets : [],
          stylePresets: Array.isArray(d.stylePresets) ? d.stylePresets : []
        });
      } catch (e) {
        figma.notify("保存方案失败：" + (e instanceof Error ? e.message : String(e)));
      }
      return;
    }
    if (msg.type === "notify") {
      figma.notify(String(msg.msg || ""));
      return;
    }
    if (msg.type === "resize") {
      const raw = Number(msg.height);
      const h = Math.max(320, Number.isFinite(raw) ? Math.ceil(raw) : 720);
      figma.ui.resize(PANEL_WIDTH, h);
      return;
    }
    const sel = getSelectedNodes();
    if (msg.type === "read-copy") {
      const lines = editableLines(sel).map((n) => ({ id: n.id, text: lineText(n), name: n.name }));
      figma.ui.postMessage({ type: "copy-lines", lines, request: msg.request });
      return;
    }
    if (msg.type === "write-copy") {
      try {
        await editLine(msg.id, msg.previous, msg.value);
        figma.ui.postMessage({ type: "copy-written", id: msg.id, value: msg.value, request: msg.request });
      } catch (e) {
        figma.ui.postMessage({ type: "copy-written", id: msg.id, error: e instanceof Error ? e.message : String(e), request: msg.request });
      }
      return;
    }
    const centered = sel.length === 1 && sel[0].type === "FRAME" && (sel[0].getPluginData("visualCenterSource") || sel[0].getPluginData("visualParagraphSource")) ? sel[0] : null;
    if (msg.type === "visual-center" || msg.type === "symbol-superscript") {
      try {
        if (msg.action === "restore" && (centered == null ? void 0 : centered.id) !== msg.frameId) throw Error("选区已改变，请重新选择要还原的结果");
        const message = msg.action ? await adjustVisualCenter(centered, msg.action) : await visualCenter(sel, msg.type === "symbol-superscript");
        const selected = figma.currentPage.selection;
        const editable = selected.length === 1 && selected[0].type === "FRAME" && !!(selected[0].getPluginData("visualCenterSource") || selected[0].getPluginData("visualParagraphSource"));
        figma.ui.postMessage({ type: "visual-center-done", message, editable, frameId: editable ? selected[0].id : void 0 });
      } catch (e) {
        figma.ui.postMessage({ type: "visual-center-done", message: e instanceof Error ? e.message : String(e), editable: !!centered, frameId: centered == null ? void 0 : centered.id });
      }
      return;
    }
    if (msg.type === "detect-font") figma.ui.postMessage({ type: "visual-selection", editable: !!centered, frameId: centered == null ? void 0 : centered.id });
    if (msg.type === "detect-font") {
      const texts = getTextNodes(sel);
      const node = texts[0];
      if (!node) {
        figma.ui.postMessage({ type: "detect-font-result", empty: true });
        return;
      }
      const d = detectFontMix(texts);
      figma.ui.postMessage({
        type: "detect-font-result",
        cnFont: d.cnFont ? { family: d.cnFont.family, style: d.cnFont.style } : null,
        enFont: d.enFont ? { family: d.enFont.family, style: d.enFont.style } : null,
        cnSize: d.cnSize,
        cnSizeMixed: d.cnSizeMixed,
        enSize: d.enSize,
        enSizeMixed: d.enSizeMixed,
        cnColor: d.cnColor,
        enColor: d.enColor
      });
      return;
    }
    if (msg.type === "color-samples") {
      figma.ui.postMessage({ type: "color-samples", samples: collectColorSamples(sel) });
      return;
    }
    if (msg.type === "detect-style") {
      const shapes = getStyleableNodes(sel);
      const node = shapes[0];
      if (!node) {
        figma.ui.postMessage({ type: "detect-style-result", empty: true });
        return;
      }
      const fills = node.fills || [];
      const fillCfg = readPaintConfig(fills[0]);
      const rawR = node.cornerRadius;
      const radius = typeof rawR === "number" ? rawR : null;
      const strokes = node.strokes || [];
      const strokeCfg = readPaintConfig(strokes[0]);
      const rawW = node.strokeWeight;
      const strokeWeight = typeof rawW === "number" ? rawW : 0;
      const align = node.strokeAlign || "INSIDE";
      const effects = node.effects || [];
      const shadow = effects.find((e) => e.type === "DROP_SHADOW");
      const innerShadow = effects.find((e) => e.type === "INNER_SHADOW");
      const layerBlur = effects.find((e) => e.type === "LAYER_BLUR");
      const backgroundBlur = effects.find((e) => e.type === "BACKGROUND_BLUR");
      figma.ui.postMessage({
        type: "detect-style-result",
        fillOn: !!fillCfg,
        fill: fillCfg,
        radiusOn: radius !== null,
        radius,
        strokeOn: strokes.length > 0,
        stroke: strokeCfg,
        strokeWeight,
        strokeAlign: align,
        shadowOn: !!shadow,
        shadow: shadow ? {
          blendMode: shadow.blendMode,
          color: { r: shadow.color.r, g: shadow.color.g, b: shadow.color.b, a: (_c = shadow.color.a) != null ? _c : 1 },
          offsetX: shadow.offset.x,
          offsetY: shadow.offset.y,
          blur: shadow.radius,
          spread: (_d = shadow.spread) != null ? _d : 0
        } : null,
        innerShadowOn: !!innerShadow,
        innerShadow: innerShadow ? {
          color: { ...innerShadow.color },
          blendMode: innerShadow.blendMode,
          offsetX: innerShadow.offset.x,
          offsetY: innerShadow.offset.y,
          blur: innerShadow.radius,
          spread: (_e = innerShadow.spread) != null ? _e : 0
        } : null,
        layerBlurOn: !!layerBlur,
        layerBlur: layerBlur ? { radius: layerBlur.radius } : null,
        backgroundBlurOn: !!backgroundBlur,
        backgroundBlur: backgroundBlur ? { radius: backgroundBlur.radius } : null
      });
      return;
    }
    if (msg.type === "detect-skew") {
      const target = pickSkewTarget(getSelectedNodes()[0]);
      if (!target) {
        figma.ui.postMessage({ type: "detect-skew-result", empty: true });
        return;
      }
      const st = analyseSkew(target.relativeTransform);
      figma.ui.postMessage({
        type: "detect-skew-result",
        skewX: Math.round(st.skewX),
        skewY: Math.round(st.skewY),
        rotation: Math.round(st.rotation),
        name: target.name
      });
      return;
    }
    if (msg.type === "font-mixer") {
      let texts = [];
      try {
        texts = getTextNodes(sel);
        figma.ui.postMessage({ type: "font-mixer-start", total: texts.length });
        const r = await applyFontMix(texts, msg.config);
        figma.ui.postMessage({ type: "font-mixer-done", ...r, total: texts.length, empty: !texts.length });
        if (!texts.length) {
          figma.notify("请先选中至少一个文本图层", { error: true });
        } else if (r.missingFonts.length) {
          figma.notify(`字体在本机不可用：${r.missingFonts.join("、")}`, { error: true });
        } else if (r.failed.length) {
          figma.notify(`字体混排：成功 ${r.ok} 个，失败 ${r.failed.length} 个`, { error: true });
        } else if (r.timedOut) {
          figma.notify(`字体混排：已处理 ${r.ok} 个（部分字体加载超时，如有遗漏请重试）`);
        } else {
          figma.notify(`字体混排：已处理 ${r.ok} 个文本节点`);
        }
      } catch (e) {
        const m = (e == null ? void 0 : e.message) || String(e);
        figma.ui.postMessage({
          type: "font-mixer-done",
          ok: 0,
          failed: [],
          missingFonts: [],
          total: texts.length,
          fatal: m
        });
        figma.notify("字体混排失败：" + m, { error: true });
      }
    } else if (msg.type === "auto-kerning") {
      const texts = getTextNodes(sel);
      let applied = 0;
      let failed = 0;
      const value = Number.isFinite(Number(msg.pairedOuterValue)) ? Number(msg.pairedOuterValue) : -45;
      const handled = /* @__PURE__ */ new Set();
      for (const node of texts) {
        try {
          const parent = node.parent;
          if ((parent == null ? void 0 : parent.type) === "FRAME" && parent.getPluginData("visualCenterSource")) {
            if (handled.has(parent.id)) continue;
            handled.add(parent.id);
            applied += await kernCenteredLine(parent, value);
          } else {
            await Promise.all(node.getRangeAllFontNames(0, node.characters.length).map((font) => figma.loadFontAsync(font)));
            const width = node.width;
            const x = node.x;
            applied += applyAutoKerning(node, value).applied;
            if (node.width !== width && !(parent && "layoutMode" in parent && parent.layoutMode !== "NONE" && node.layoutPositioning === "AUTO")) {
              node.x = x + (width - node.width) / 2;
            }
          }
        } catch {
          failed++;
        }
      }
      figma.ui.postMessage({ type: "auto-kerning-done", nodes: texts.length, applied, failed, empty: !texts.length });
      figma.notify(texts.length ? "自动字符对微调：" + applied + " 处" : "请先选中至少一个文本图层", { error: !texts.length });
    } else if (msg.type === "bulk-styles") {
      const shapes = getStyleableNodes(sel);
      try {
        applyStyles(shapes, msg.config);
        figma.ui.postMessage({ type: "bulk-styles-done", count: shapes.length, total: sel.length });
        if (!shapes.length) {
          figma.notify("未选中可套用样式的图层（分组/画框请选中内部图层）", { error: true });
        } else {
          figma.notify(`批量样式：已处理 ${shapes.length} 个节点`);
        }
      } catch (e) {
        const m = (e == null ? void 0 : e.message) || String(e);
        figma.ui.postMessage({ type: "bulk-styles-done", count: 0, total: sel.length, fatal: m });
        figma.notify("批量样式失败：" + m, { error: true });
      }
    } else if (msg.type === "skew") {
      const nodes = getSelectedNodes();
      const r = applySkew(nodes, msg.config);
      figma.notify(
        r.applied ? `斜切：已处理 ${r.applied} 个图层` : "斜切：没有可写入变换的图层（可能被锁定或受自动布局约束）"
      );
      figma.ui.postMessage({ type: "skew-done", applied: r.applied, total: r.total });
    } else if (msg.type === "export") {
      const r = await exportNodes(sel, msg.configs || msg.config, (item, cfg) => {
        figma.ui.postMessage({
          type: "export-chunk",
          path: item.path,
          bytes: item.bytes,
          format: cfg.format,
          quality: cfg.quality
        });
      });
      figma.ui.postMessage({ type: "export-done", count: r.ok, failed: r.failed });
      figma.notify(
        r.failed.length ? `导出完成：${r.ok} 个；${r.failed.length} 个失败（${r.failed.slice(0, 3).join("、")}${r.failed.length > 3 ? "…" : ""}）` : r.ok ? `导出完成：共 ${r.ok} 个文件` : "导出失败：没有可导出的节点"
      );
    }
  };
})();
/*! Bundled license information:

pako/dist/pako.esm.mjs:
  (*! pako 2.1.0 https://github.com/nodeca/pako @license (MIT AND Zlib) *)
*/
