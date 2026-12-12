/* Native SVG text preserves Persian shaping; raster masks pack the letterforms. */
(() => {
  const namespace = 'http://www.w3.org/2000/svg';
  const cache = new Map();
  const drawings = new WeakMap();
  const fonts = ['Estedad', 'Markazi Text', 'Mikhak', 'Vazirmatn'];
  const englishFonts = ['Ubuntu', 'Sora'];
  let translations;
  let englishReady;
  let fontsReady;

  function ready(language = 'fa') {
    if (language === 'en') {
      return englishReady ||= Promise.all([
        document.fonts.load('400 40px Ubuntu'), document.fonts.load('700 40px Ubuntu'),
        document.fonts.load('500 40px Sora'),
        fetch('assets/word-translations.en.json').then(response => {
          if (!response.ok) throw new Error('English translations unavailable');
          return response.json();
        }).then(data => { translations = data; }),
      ]).catch(error => { englishReady = null; throw error; });
    }
    return fontsReady ||= Promise.all(fonts.flatMap(family =>
      [400, 600, family === 'Vazirmatn' ? 600 : family === 'Markazi Text' ? 700 : 800]
        .map(weight => document.fonts.load(`${weight} 40px "${family}"`))));
  }

  function translate(word) {
    const gloss = translations?.[word];
    if (!gloss) throw new Error(`Missing English translation for ${word}`);
    return gloss;
  }

  async function load(slug) {
    if (!cache.has(slug)) {
      const request = fetch(`data/${encodeURIComponent(slug)}-words.json`).then(response => {
        if (!response.ok) throw new Error('Word counts unavailable');
        return response.json();
      }).catch(error => { cache.delete(slug); throw error; });
      cache.set(slug, request);
    }
    return cache.get(slug);
  }

  function spriteFor(text, word, size, family, weight, rotation) {
    text.style.fontSize = `${size}px`;
    text.style.fontFamily = `"${family}"`;
    text.style.fontWeight = weight;
    const box = text.getBBox();
    const bounds = rotation === 90
      ? {x: -box.y - box.height, y: box.x, width: box.height, height: box.width}
      : rotation === -90
        ? {x: box.y, y: -box.x - box.width, width: box.height, height: box.width}
        : box;
    const cell = 2;
    const left = Math.floor(bounds.x / cell) - 2;
    const top = Math.floor(bounds.y / cell) - 2;
    const width = Math.ceil((bounds.x + bounds.width) / cell) - left + 2;
    const height = Math.ceil((bounds.y + bounds.height) / cell) - top + 2;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.scale(1 / cell, 1 / cell);
    context.translate(-left * cell, -top * cell);
    context.rotate(rotation * Math.PI / 180);
    context.font = `${weight} ${size}px "${family}"`;
    context.direction = text.getAttribute('direction');
    context.textAlign = 'start';
    context.fillText(word, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    const stride = Math.ceil(width / 32);
    const bits = new Uint32Array(stride * height);
    // A little breathing room keeps adjacent Persian dots and strokes distinct.
    for (let y = 0; y < height - 1; y++) {
      for (let x = 0; x < width - 1; x++) {
        if (pixels[(y * width + x) * 4 + 3] < 16) continue;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) {
          bits[(y + dy) * stride + ((x + dx) >>> 5)] |= 1 << ((x + dx) & 31);
        }
      }
    }
    const rows = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < stride; x++) {
        const value = bits[y * stride + x];
        if (value) rows.push([y, x, value]);
      }
    }
    return {width, height, left, top, rows};
  }

  function squareSpiral(width, height) {
    const points = [[Math.floor(width / 2), Math.floor(height / 2)]];
    const cx = points[0][0], cy = points[0][1];
    for (let radius = 2; radius <= Math.max(width, height) / 2 + 2; radius += 2) {
      for (let t = -radius; t < radius; t += 2) {
        points.push([cx + t, cy - radius], [cx + radius, cy + t],
          [cx - t, cy + radius], [cx - radius, cy - t]);
      }
    }
    return points;
  }

  async function draw(container, data, {language = 'fa', limit = 180} = {}) {
    const side = Math.max(160, Math.min(container.clientWidth, container.clientHeight));
    const width = side, height = side;
    const svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('lang', language);
    svg.setAttribute('aria-label', language === 'en'
      ? 'English meanings of the most frequent Persian words. Sizes and counts refer to the Persian originals. Exact frequencies are available through Word data.'
      : 'Most frequent Persian words. Exact frequencies are available through Word data.');
    const previous = drawings.get(container);
    if (previous?.classList.contains('cloud-rendering')) previous.remove();
    drawings.set(container, svg);
    svg.setAttribute('class', 'cloud-rendering');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.visibility = 'hidden';
    container.append(svg);
    const columns = Math.floor(width / 2);
    const rows = Math.floor(height / 2);
    const stride = Math.ceil(columns / 32);
    const board = new Uint32Array(stride * rows);
    const points = squareSpiral(columns, rows);
    const words = data.top_words.slice(0, limit);
    const maximum = words[0]?.[1] || 1;
    let placed = 0;
    let lastYield = performance.now();

    function collides(sprite, x, y, commit = false) {
      const shift = x & 31;
      const offset = y * stride + (x >>> 5);
      for (const [row, column, bits] of sprite.rows) {
        const index = offset + row * stride + column;
        const first = bits << shift;
        const second = shift ? bits >>> (32 - shift) : 0;
        if (commit) {
          board[index] |= first;
          if (second) board[index + 1] |= second;
        } else if ((board[index] & first) || (second && (board[index + 1] & second))) return true;
      }
      return false;
    }

    for (const [rank, [word, count]] of words.entries()) {
      // Let the browser paint the loading stroke while the word layout is prepared.
      if (performance.now() - lastYield >= 12) {
        await new Promise(resolve => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
      if (drawings.get(container) !== svg || svg.parentNode !== container || !container.clientWidth) {
        svg.remove();
        return null;
      }
      const families = language === 'en' ? englishFonts : fonts;
      const family = families[rank % families.length];
      const heavy = family === 'Vazirmatn' ? 600 : family === 'Markazi Text' ? 700 : 800;
      const weight = language === 'en' ? (family === 'Sora' ? 500 : rank < 60 ? 700 : 400)
        : rank < 12 ? heavy : rank < 60 ? 600 : 400;
      const rotation = rank === 1 || (rank > 4 && rank % 5 === 1) ? (rank % 2 ? -90 : 90) : 0;
      const gloss = language === 'en' ? translate(word) : word;
      const label = language === 'en' ? gloss.split(' / ')[0] : word;
      const text = document.createElementNS(namespace, 'text');
      text.setAttribute('lang', language);
      text.setAttribute('direction', language === 'en' ? 'ltr' : 'rtl');
      text.setAttribute('class', `cloud-word cloud-color-${rank % 3}`);
      text.setAttribute('data-rotation', rotation);
      text.setAttribute('data-count', count);
      text.setAttribute('data-source-word', word);
      const title = document.createElementNS(namespace, 'title');
      title.textContent = language === 'en' ? `${gloss} (${word}): ${count.toLocaleString('en')}` : `${word}: ${count.toLocaleString('en')}`;
      text.append(document.createTextNode(label), title);
      svg.append(text);
      const largest = Math.min(width, height) * 0.26;
      let idealSize = Math.max(12, largest * (0.10 + 0.90 * Math.pow(count / maximum, 0.85)))
        * (family === 'Markazi Text' ? 1.18 : 1) * (language === 'en' ? 0.72 : 1);
      if (language === 'en') {
        text.style.fontFamily = `"${family}"`;
        text.style.fontWeight = weight;
        text.style.fontSize = `${idealSize}px`;
        const bounds = text.getBBox();
        // A long translation still needs to fit, especially the highest-frequency word.
        idealSize *= Math.min(1, side * 0.76 / Math.max(bounds.width, bounds.height, 1));
      }
      let found = false;
      for (let attempt = 0; attempt < 3 && !found; attempt++) {
        const size = Math.max(11, idealSize * (1 - attempt * 0.12));
        const sprite = spriteFor(text, label, size, family, weight, rotation);
        if (!sprite.rows.length) continue;
        for (const [cx, cy] of points) {
          const x = Math.round(cx - sprite.width / 2);
          const y = Math.round(cy - sprite.height / 2);
          if (x < 2 || y < 2 || x + sprite.width > columns - 2 || y + sprite.height > rows - 2) continue;
          if (collides(sprite, x, y)) continue;
          collides(sprite, x, y, true);
          text.setAttribute('transform', `translate(${(x - sprite.left) * 2} ${(y - sprite.top) * 2}) rotate(${rotation})`);
          placed++;
          found = true;
          break;
        }
      }
      if (!found) text.remove();
    }
    svg.setAttribute('data-word-count', placed);
    svg.classList.remove('cloud-rendering');
    svg.removeAttribute('aria-hidden');
    svg.style.removeProperty('visibility');
    container.replaceChildren(svg);
    return placed;
  }

  window.GanjoorCloud = {load, ready, draw, translate};
})();
