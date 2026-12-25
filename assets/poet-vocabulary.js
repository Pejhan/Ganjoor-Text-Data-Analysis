/* Two exploratory views of the prepared ten-poet comparisons. */
const GanjoorVocabulary = (() => {
  let loading;
  const load = () => loading ||= fetch('data/poet-vocabulary.json').then(response => {
    if (!response.ok) throw new Error('Comparison data unavailable');
    return response.json();
  }).catch(error => { loading = null; throw error; });
  const node = (tag, className = '', text) => {
    const element = document.createElement(tag);
    element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const gloss = (text, language) => language === 'en' ? GanjoorCloud.translate(text) : text;
  const word = (text, language) => {
    const element = node('span', 'comparison-word', gloss(text, language).split(' / ')[0]);
    element.dataset.sourceWord = text;
    element.lang = language;
    element.dir = language === 'fa' ? 'rtl' : 'ltr';
    return element;
  };
  function card(profile, onSelect, tooltip, limit, language) {
    const element = node('article', 'comparison-card');
    element.addEventListener('click', () => onSelect(profile.slug));
    const heading = node('h3');
    const name = GanjoorLocale.poetName(profile.slug, profile.name, language);
    const button = node('button', 'comparison-poet', name);
    button.type = 'button';
    button.setAttribute('aria-label', language === 'fa' ? `مشاهدهٔ واژگان متمایز ${name}` : `View distinctive vocabulary for ${name}`);
    heading.append(button);
    element.append(heading);
    const most = rankedWords(profile.distinctive.over);
    const least = rankedWords(profile.distinctive.under);
    if (!most.length && !least.length) {
      element.append(node('p', 'comparison-empty', language === 'fa' ? 'واژهٔ متمایز با شواهد کافی وجود ندارد.' : 'No sufficiently supported distinctive words.'));
      return element;
    }
    const words = node('div', 'comparison-mini-words');
    for (const [entries, className, label] of [[most, 'comparison-most', language === 'fa' ? 'پرکاربردتر' : 'Most used'], [least, 'comparison-least', language === 'fa' ? 'کم‌کاربردتر' : 'Least used']]) {
      const list = node('ul', `comparison-mini-list ${className}`);
      list.setAttribute('aria-label', label);
      for (const entry of entries) {
        const item = node('li', 'comparison-mini-word');
        item.title = tooltip(entry);
        item.style.setProperty('--word-bar-width', `${100 * Math.abs(entry.log_ratio) / limit}%`);
        item.append(word(entry.word, language));
        list.append(item);
      }
      words.append(list);
    }
    element.append(words);
    return element;
  }
  function rankedWords(entries) {
    return entries.slice(0, 5).sort((a, b) => Math.abs(b.log_ratio) - Math.abs(a.log_ratio));
  }
  function distinctive(panel, data, selected, onSelect, language) {
    const fa = language === 'fa';
    const number = new Intl.NumberFormat(language);
    const rate = value => value.toLocaleString(language, {maximumFractionDigits: 2});
    const ratio = value => {
      const digits = value < 0.1 ? 3 : value < 10 ? 2 : 1;
      return `${value.toLocaleString(language, {minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false})}×`;
    };
    const tooltip = row => {
      const forms = row.forms || [];
      const merged = forms.length > 1 || (forms.length === 1 && forms[0][0] !== row.word);
      const formLabel = form => fa ? form : `${gloss(form, language)} (${form})`;
      const breakdown = merged ? ` · ${fa ? 'صورت‌ها' : 'Forms'}: ${forms.map(([form, count]) => `${formLabel(form)} (${number.format(count)})`).join(fa ? '، ' : ', ')}` : '';
      const original = fa ? '' : `${gloss(row.word, language)} (${row.word}) · `;
      return fa
        ? `${number.format(row.count)} رخداد · ${rate(row.rate)} در ۱۰٬۰۰۰ · دیگران ${rate(row.other_rate)} در ۱۰٬۰۰۰${breakdown}`
        : `${original}${number.format(row.count)} occurrences · ${rate(row.rate)} per 10,000 · others ${rate(row.other_rate)} per 10,000${breakdown}`;
    };
    if (!selected) {
      const grid = node('div', 'comparison-grid');
      const limit = Math.max(1, ...data.poets.flatMap(profile => [...rankedWords(profile.distinctive.over), ...rankedWords(profile.distinctive.under)].map(row => Math.abs(row.log_ratio))));
      for (const profile of data.poets) {
        grid.append(card(profile, onSelect, tooltip, limit, language));
      }
      panel.append(grid);
      return;
    }
    const chart = node('div', 'comparison-chart');
    const over = rankedWords(selected.distinctive.over);
    const under = rankedWords(selected.distinctive.under).reverse();
    const limit = Math.max(1, ...[...over, ...under].map(row => Math.abs(row.log_ratio)));
    const axis = node('div', 'comparison-axis');
    const labels = node('span', 'comparison-axis-labels');
    labels.append(node('span', '', ratio(2 ** -limit)), node('span', '', fa ? '۱×' : '1×'), node('span', '', ratio(2 ** limit)));
    axis.append(node('span', '', fa ? 'واژه' : 'Word'), labels, node('span', '', fa ? 'نسبت' : 'Ratio'), node('span', '', fa ? 'در ۱۰هزار / دیگران' : 'Per 10k vs others'));
    chart.append(axis);
    for (const rows of [over, under]) {
      if (rows === under && over.length && under.length) {
        const gap = node('div', 'distinctive-gap');
        gap.setAttribute('aria-hidden', 'true');
        chart.append(gap);
      }
      for (const entry of rows) {
        const row = node('div', 'comparison-row distinctive-row');
        row.title = tooltip(entry);
        const track = node('span', 'comparison-track diverging');
        track.setAttribute('aria-hidden', 'true');
        const bar = node('span', `comparison-bar${entry.log_ratio < 0 ? ' negative' : ''}`);
        const width = 50 * Math.abs(entry.log_ratio) / limit;
        bar.style.width = `${width}%`;
        bar.style.left = `${entry.log_ratio < 0 ? 50 - width : 50}%`;
        track.append(bar);
        row.append(word(entry.word, language), track, node('span', 'comparison-value', ratio(2 ** entry.log_ratio)), node('span', 'comparison-value', `${rate(entry.rate)} / ${rate(entry.other_rate)}`));
        chart.append(row);
      }
    }
    panel.append(chart);
  }
  const svgNode = (tag, attrs = {}) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    return element;
  };
  let mapObserver;
  let mapSelection;
  function similarity(panel, data, slug, onSelect, language) {
    const fa = language === 'fa';
    const axisNames = {'Epic': 'حماسی', 'Lyrical': 'غنایی', 'Reason & inquiry': 'خرد و پژوهش', 'Mysticism': 'عرفان'};
    const nameOf = profile => GanjoorLocale.poetName(profile.slug, profile.name, language);
    const {axes, scores} = data.thematic;
    const plot = node('div', 'similarity-plot');
    const svg = svgNode('svg', {role: 'group', 'aria-label': fa ? 'نقشهٔ موضوعی واژگان شاعران' : 'Poet thematic vocabulary map', lang: language, direction: 'ltr'});
    const scored = scores.map(([x, y]) => x.score !== null && y.score !== null);
    const normalizeSelection = slug => data.poets.some((profile, index) => profile.slug === slug && scored[index]) ? slug : 'all';
    let selection = normalizeSelection(slug);
    mapSelection = slug => {
      if (!svg.isConnected) return;
      selection = normalizeSelection(slug);
      for (const point of svg.querySelectorAll('.similarity-point')) {
        const active = point.dataset.slug === selection;
        point.classList.toggle('selected', active);
        point.setAttribute('aria-pressed', String(active));
      }
      return selection;
    };
    let previousWidth = 0, previousHeight = 0;
    function drawMap() {
      const width = plot.clientWidth, height = plot.clientHeight;
      if (!width || !height || (width === previousWidth && height === previousHeight)) return;
      previousWidth = width;
      previousHeight = height;
      const compact = width < 550;
      const fontSize = compact ? 12 : 16;
      const left = compact ? 36 : 73, right = width - (compact ? 18 : 50);
      const top = 20, bottom = height - (compact ? 31 : 42);
      const xPosition = score => left + (score + 100) * (right - left) / 200;
      const yPosition = score => bottom - (score + 100) * (bottom - top) / 200;
      const points = scores.map(([x, y], index) => scored[index] ? [xPosition(x.score), yPosition(y.score)] : null);
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.style.setProperty('--map-font-size', `${fontSize}px`);
      svg.replaceChildren();
      for (const tick of [-100, -50, 0, 50, 100]) {
        const x = xPosition(tick), y = yPosition(tick);
        const gridClass = `similarity-grid${tick === 0 ? ' similarity-zero' : ''}`;
        svg.append(svgNode('line', {class: gridClass, x1: x, y1: top, x2: x, y2: bottom}));
        svg.append(svgNode('line', {class: gridClass, x1: left, y1: y, x2: right, y2: y}));
      }
      const axisEnds = [
        [axes[0].negative, {x: left, y: bottom + 21, 'text-anchor': 'start'}],
        [axes[0].positive, {x: right, y: bottom + 21, 'text-anchor': 'end'}],
        [axes[1].negative, {transform: `translate(${left - 16} ${bottom}) rotate(-90)`, 'text-anchor': 'start'}],
        [axes[1].positive, {transform: `translate(${left - 16} ${top}) rotate(-90)`, 'text-anchor': 'end'}],
      ];
      for (const [pole, attrs] of axisEnds) {
        const label = svgNode('text', {class: 'similarity-axis', ...attrs});
        label.textContent = fa ? axisNames[pole.name] || pole.name : pole.name;
        const title = svgNode('title');
        title.textContent = pole.words.map(text => gloss(text, language)).join(fa ? '، ' : ', ');
        label.append(title);
        svg.append(label);
      }
      const occupied = points.filter(Boolean).map(([x, y]) => ({left: x - 8, right: x + 8, top: y - 8, bottom: y + 8}));
      const collides = box => occupied.some(other => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
      const measure = document.createElement('canvas').getContext('2d');
      measure.font = `${fontSize}px ${fa ? 'Vazirmatn' : 'Ubuntu'}`;
      data.poets.forEach((profile, index) => {
        if (!points[index]) return;
        const [x, y] = points[index];
        const name = nameOf(profile);
        const labelWidth = measure.measureText(name).width + 8;
        const halfHeight = fontSize * .65;
        let box;
        // Move labels away from dense points while preserving the measured scores.
        search: for (const radius of [14, 22, 32, 45, 65, 85, 110, 150]) {
          for (const angle of [0, Math.PI, -Math.PI / 2, Math.PI / 2, -Math.PI / 4, Math.PI / 4, -3 * Math.PI / 4, 3 * Math.PI / 4]) {
            const lx = x + radius * Math.cos(angle);
            const ly = y + radius * Math.sin(angle);
            const labelLeft = Math.cos(angle) > 0.3 ? lx : Math.cos(angle) < -0.3 ? lx - labelWidth : lx - labelWidth / 2;
            const candidate = {left: labelLeft, right: labelLeft + labelWidth, top: ly - halfHeight, bottom: ly + halfHeight};
            if (labelLeft >= left && candidate.right < width - 4 && candidate.top > 3 && candidate.bottom < bottom && !collides(candidate)) {
              box = candidate;
              break search;
            }
          }
        }
        box ||= {left: Math.min(width - labelWidth - 4, Math.max(left, x + 12)), right: Math.min(width - 4, Math.max(left + labelWidth, x + 12 + labelWidth)), top: Math.min(bottom - 2 * halfHeight, y + 10), bottom: Math.min(bottom, y + 10 + 2 * halfHeight)};
        occupied.push(box);
        const active = profile.slug === selection;
        const group = svgNode('g', {class: `similarity-point${active ? ' selected' : ''}`, role: 'button', tabindex: '0', 'aria-label': name, 'aria-pressed': String(active), 'data-slug': profile.slug});
        const labelX = box.left + 4;
        const labelY = (box.top + box.bottom) / 2;
        const targetX = Math.max(box.left, Math.min(box.right, x));
        const targetY = Math.max(box.top, Math.min(box.bottom, y));
        const text = svgNode('text', {x: labelX, y: labelY, 'dominant-baseline': 'central'});
        text.textContent = name;
        group.append(svgNode('line', {x1: x, y1: y, x2: targetX, y2: targetY}), svgNode('circle', {cx: x, cy: y, r: compact ? 5 : 6}), text);
        group.addEventListener('click', () => onSelect(profile.slug));
        group.addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); onSelect(profile.slug); } });
        svg.append(group);
      });
    }
    plot.append(svg);
    panel.append(plot);
    const unscored = data.poets.filter((_, index) => !scored[index]).map(nameOf);
    if (unscored.length) panel.append(node('p', 'comparison-description', fa ? `واژگان مشترک برای ${unscored.join('، ')} کافی نیست.` : `Insufficient matching vocabulary for ${unscored.join(', ')}.`));
    drawMap();
    mapObserver = new ResizeObserver(drawMap);
    mapObserver.observe(plot);
    return selection;
  }
  return {load, selectSimilarity(slug) { return mapSelection?.(slug); }, render(panel, data, mode, slug, onSelect, language = 'en') {
    const selected = mode === 'distinctive' ? data.poets.find(profile => profile.slug === slug) : null;
    mapObserver?.disconnect();
    mapSelection = null;
    panel.replaceChildren();
    if (mode === 'distinctive') distinctive(panel, data, selected, onSelect, language);
    else return similarity(panel, data, slug, onSelect, language);
  }};
})();
