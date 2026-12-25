// Run after python3 build.py. Requires Node 22+ and Chrome; no npm packages.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = resolve(process.argv[2] || join(project, 'dist'));
const scratch = await mkdtemp(join(tmpdir(), 'ganjoor-browser-'));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2'};
let releaseWordResponse;
const wordResponseGate = new Promise(resolve => { releaseWordResponse = resolve; });
let holdInitialWords = true;
const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (holdInitialWords && pathname === '/data/hafez-words.json') { holdInitialWords = false; await wordResponseGate; }
  const path = resolve(site, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!path.startsWith(site + sep)) { response.writeHead(403).end(); return; }
  try { response.setHeader('Content-Type', mime[extname(path)] || 'application/octet-stream'); response.end(await readFile(path)); }
  catch { response.writeHead(404).end(); }
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(process.env.CHROME_BIN || '/usr/bin/google-chrome', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
  '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${scratch}`, 'about:blank',
], {stdio: 'ignore'});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
try {
  let debuggingPort;
  for (let i = 0; i < 150; i++) {
    try { debuggingPort = (await readFile(join(scratch, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { if (browser.exitCode !== null) throw new Error('Chrome exited before becoming ready'); await sleep(100); }
  }
  assert.ok(debuggingPort, 'Chrome must start');
  const targets = await (await fetch(`http://127.0.0.1:${debuggingPort}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, {once: true}); socket.addEventListener('error', reject, {once: true}); });
  let id = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id); clearTimeout(request.timer);
      if (message.error) request.reject(new Error(JSON.stringify(message.error))); else request.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
  });
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); reject(new Error(`Timed out: ${method}`)); }, 20000);
    pending.set(key, {resolve, reject, timer});
    socket.send(JSON.stringify({id: key, method, params}));
  });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const until = async expression => {
    for (let i = 0; i < 150; i++) { if (await evaluate(expression)) return; await sleep(100); }
    throw new Error(`Condition did not become true: ${expression}`);
  };
  const indicatorAligned = selector => `(() => {
    const toggle = document.querySelector(${JSON.stringify(selector)});
    const active = toggle.querySelector('button[aria-selected=true], button[aria-pressed=true]');
    const indicator = getComputedStyle(toggle, '::before');
    if (!active || indicator.content === 'none' || indicator.transform === 'none') return false;
    const target = active.getBoundingClientRect();
    const offset = target.left - toggle.getBoundingClientRect().left - toggle.clientLeft;
    return Math.abs(new DOMMatrixReadOnly(indicator.transform).m41 - offset) < 1 && Math.abs(parseFloat(indicator.width) - target.width) < 1;
  })()`;
  await command('Runtime.enable');
  await command('Page.enable');
  const selectedPoet = () => evaluate("document.querySelector('#poet-list button[aria-pressed=true]')?.dataset.slug || 'all'");
  const choosePoet = async slug => {
    await evaluate(`(() => { const selected = document.querySelector('#poet-list button[aria-pressed=true]'); const slug = ${JSON.stringify(slug)}; if (slug === 'all') selected?.click(); else if (selected?.dataset.slug !== slug) document.querySelector('#poet-list button[data-slug="' + slug + '"]').click(); })()`);
    await until(`new URLSearchParams(location.search).get('poet') === ${JSON.stringify(slug)} && !document.querySelector('.workspace').hasAttribute('data-selection-transition')`);
    assert.equal(await selectedPoet(), slug);
  };
  const showcaseCouplets = JSON.parse(await readFile(join(site, 'assets', 'showcase_couplet.json'), 'utf8'));
  const checkShowcase = async (slug, language) => {
    const couplet = showcaseCouplets.find(entry => entry.poet_slug === slug);
    const lines = language === 'fa' ? couplet.persian : couplet.english;
    await until(`!document.getElementById('showcase-couplet').hidden && document.getElementById('showcase-lines').lang === ${JSON.stringify(language)} && document.getElementById('showcase-lines').firstElementChild?.textContent === ${JSON.stringify(lines[0])}`);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('#showcase-lines span')].map(line => line.textContent)"), lines);
    const poetName = language === 'en' ? couplet.poet_name : await evaluate("document.querySelector('#poet-list button[aria-pressed=true]').textContent");
    assert.equal(await evaluate("document.getElementById('showcase-attribution').textContent"), `— ${poetName}`);
    assert.equal(await evaluate("document.getElementById('showcase-attribution').dir"), language === 'fa' ? 'rtl' : 'ltr');
    assert.equal(await evaluate("document.querySelector('#showcase-couplet a')"), null);
    assert.ok((await evaluate("getComputedStyle(document.getElementById('showcase-lines')).fontFamily")).includes(language === 'fa' ? 'Noto Nastaliq Urdu' : 'Cormorant Garamond'));
  };
  await command('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false});
  await command('Page.navigate', {url: `${base}/?poet=hafez&lang=fa&theme=light`});
  await until("Boolean(document.querySelector('#cloud-picture .cloud-loader-runner'))");
  await until(indicatorAligned('.analysis-tabs'));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.analysis-tabs'), '::before').transitionProperty.includes('transform')"), true);
  assert.equal(await evaluate("document.getElementById('cloud-picture').getAttribute('aria-busy')"), 'true');
  assert.equal(await evaluate("document.getElementById('cloud-picture').textContent.trim()"), '');
  assert.equal(await evaluate("document.querySelector('.cloud-loader-track').getAttribute('d') === document.querySelector('.cloud-loader-runner').getAttribute('d')"), true);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.cloud-loader-runner')).stroke === getComputedStyle(document.querySelector('.analysis-tabs [aria-selected=true]')).color"), true);
  assert.equal(await evaluate("document.querySelector('#words-tab path').getAttribute('d') === document.querySelector('.cloud-loader-track').getAttribute('d')"), true);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.cloud-tab-icon')).animationName"), 'none');
  assert.equal(await evaluate("document.querySelector('.cloud-loader').getBoundingClientRect().width"), 64);
  const initialStroke = await evaluate("getComputedStyle(document.querySelector('.cloud-loader-runner')).strokeDashoffset");
  await sleep(200);
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.cloud-loader-runner')).strokeDashoffset"), initialStroke);
  const loader = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-word-cloud-loading.png'), Buffer.from(loader.data, 'base64'));
  await command('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.analysis-tabs'), '::before').transitionDuration"), '0s');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.cloud-loader-runner')).animationName"), 'cloud-travel');
  const reducedStroke = await evaluate("getComputedStyle(document.querySelector('.cloud-loader-runner')).strokeDashoffset");
  await sleep(200);
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.cloud-loader-runner')).strokeDashoffset"), reducedStroke);
  await command('Emulation.setEmulatedMedia', {features: []});
  releaseWordResponse();
  await until("Boolean(document.querySelector('#cloud-picture .cloud-rendering text'))");
  assert.equal(await evaluate("Boolean(document.querySelector('#cloud-picture .cloud-loader')) && document.getElementById('cloud-picture').getAttribute('aria-busy') === 'true'"), true, 'Keep the loader visible while preparing the word layout');
  await until("!document.getElementById('words-panel').hidden && document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelectorAll('#cloud-picture text').length > 10");
  await checkShowcase('hafez', 'fa');
  assert.equal(await evaluate("document.querySelector('.workspace').dataset.showcasePlacement"), 'side');
  assert.equal(await evaluate("document.querySelector('#cloud-picture .cloud-loader')"), null);
  assert.equal(await evaluate("document.getElementById('cloud-picture').getAttribute('aria-busy')"), 'false');
  assert.equal(await evaluate('document.title'), 'تحلیل داده‌های متنی گنجور');
  assert.equal(await evaluate("Boolean(document.querySelector('.title-row #credits-open')) && document.querySelectorAll('#credits-open').length === 1"), true);
  assert.equal(await evaluate("document.getElementById('blog-link').href"), 'https://pejhan.ir/');
  assert.equal(await evaluate("document.querySelector('link[rel=icon]').href === document.querySelector('#blog-link img').src"), true);
  assert.equal(await evaluate("document.getElementById('blog-link').getBoundingClientRect().right <= document.querySelector('.analysis-tabs').getBoundingClientRect().left"), true);
  assert.equal(await evaluate("['credits-open', 'theme-toggle'].every(id => { const style = getComputedStyle(document.getElementById(id)); return style.borderTopWidth === '1px' && parseFloat(style.borderRadius) > 20; })"), true);
  assert.equal(await evaluate("document.querySelector('.title-separator')"), null);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.blog-link-group')).borderRightWidth"), '1px');
  assert.equal(await evaluate("new URLSearchParams(location.search).get('analysis')"), 'words');
  await until("document.querySelector('#blog-link img').complete && document.querySelector('#blog-link img').naturalWidth > 0");
  await evaluate("document.getElementById('credits-open').click()");
  assert.equal(await evaluate("document.getElementById('credits-dialog').open"), true);
  await until("[...document.querySelectorAll('#credits-dialog a img')].every(icon => icon.complete && icon.naturalWidth > 0)");
  assert.equal(await evaluate("document.querySelectorAll('#credits-dialog a').length"), 12);
  assert.equal(await evaluate("[...document.querySelectorAll('.credits-links li')].every(row => row.querySelectorAll('a').length === (row.classList.contains('credits-project') ? 2 : 1) && [...row.querySelectorAll('a')].every(link => link.querySelectorAll('img').length === 1))"), true);
  assert.equal(await evaluate("document.querySelector('#credits-dialog a[href=\"https://github.com/rastikerdar/vazirmatn\"]').textContent"), 'Vazirmatn');
  assert.equal(await evaluate("document.querySelector('#credits-dialog a[href=\"https://github.com/notofonts/nastaliq\"]').textContent"), 'Noto Nastaliq Urdu');
  assert.equal(await evaluate("document.querySelector('#credits-dialog a[href=\"https://github.com/CatharsisFonts/Cormorant\"]').textContent"), 'Cormorant Garamond');
  assert.equal(await evaluate("document.querySelector('#credits-dialog a[href=\"https://rastikerdar.github.io/\"]')"), null);
  assert.equal(await evaluate("document.querySelector('#credits-dialog a[href=\"https://sepehr071.github.io/ganjoor-pwa/\"] img').getAttribute('src')"), 'assets/beit-favicon.png');
  assert.equal(await evaluate("document.querySelector('.credits-byline a').href"), 'https://www.linkedin.com/in/sepehr-radmard');
  await evaluate("document.getElementById('credits-close').click()");
  assert.equal(await evaluate("Boolean(document.querySelector('header .analysis-tabs'))"), true);
  assert.equal(await evaluate("document.querySelectorAll('#poet-list button').length"), 10);
  assert.equal(await evaluate("document.getElementById('poet-control').parentElement.id"), 'chart-controls');
  assert.equal(await evaluate("document.getElementById('poet-list').scrollWidth > document.getElementById('poet-list').clientWidth"), true);
  assert.equal(await evaluate("document.querySelector('.poet-list-label')"), null);
  assert.equal(await evaluate("getComputedStyle(document.getElementById('poet-list')).scrollbarWidth"), 'none');
  await until("document.getElementById('poet-list').hasAttribute('data-more-end')");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#poet-list button[aria-pressed=true]')).fontWeight"), '700');
  assert.equal(await evaluate("parseFloat(getComputedStyle(document.querySelector('#poet-list button[aria-pressed=true]')).fontSize) === parseFloat(getComputedStyle(document.querySelector('#poet-list button[aria-pressed=false]')).fontSize)"), true);
  assert.equal(await evaluate("document.querySelector('#words-panel h2')"), null);
  assert.equal(await evaluate("Boolean(document.querySelector('header button#language-toggle'))"), true);
  assert.equal(await evaluate("document.getElementById('language-toggle').textContent"), '🇮🇷');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('header')).direction"), 'ltr');
  assert.equal(await evaluate("document.getElementById('chart-title').textContent"), 'ابر واژه');
  assert.equal(await evaluate("document.getElementById('words-tab').getAttribute('aria-label')"), 'ابر واژه');
  assert.equal(await evaluate("document.getElementById('letters-tab').getAttribute('aria-label')"), 'توالی حروف');
  assert.equal(await evaluate("[...document.querySelectorAll('#cloud-picture text')].every(node => node.querySelector('title').textContent === node.firstChild.textContent + ': ' + Number(node.dataset.count).toLocaleString('fa'))"), true);
  const excludedWords = JSON.parse(await readFile(join(site, 'data', 'all-words.json'), 'utf8')).stopwords;
  const cloudChecks = `(() => {
    const nodes = [...document.querySelectorAll('#cloud-picture text')];
    const boxes = nodes.map(node => node.getBoundingClientRect());
    const parent = document.getElementById('cloud-picture').getBoundingClientRect();
    return {
      count: nodes.length,
      fonts: [...new Set(nodes.map(node => node.style.fontFamily.replaceAll('\"', '')))].sort(),
      colors: new Set(nodes.map(node => getComputedStyle(node).fill)).size,
      vertical: nodes.filter(node => node.getAttribute('data-rotation') !== '0').length,
      sizeRatio: Math.max(...nodes.map(node => parseFloat(node.style.fontSize))) / Math.min(...nodes.map(node => parseFloat(node.style.fontSize))),
      outside: boxes.some(b => b.left < parent.left || b.right > parent.right || b.top < parent.top || b.bottom > parent.bottom),
      overflow: document.documentElement.scrollWidth > innerWidth,
      forbidden: nodes.some(node => ${JSON.stringify(excludedWords)}.includes(node.dataset.sourceWord)),
      fontLoaded: ['Estedad', 'Markazi Text', 'Mikhak', 'Vazirmatn'].every(font => document.fonts.check('600 40px ' + font))
    };
  })()`;
  const paintChecks = `(() => {
    const svg = document.querySelector('#cloud-picture svg');
    const bounds = svg.getBoundingClientRect();
    const width = Math.ceil(bounds.width), height = Math.ceil(bounds.height);
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    const occupied = new Uint8Array(width * height);
    let intersections = 0, painted = 0;
    for (const node of svg.querySelectorAll('text')) {
      context.resetTransform(); context.clearRect(0, 0, width, height);
      const matrix = node.getCTM(), style = getComputedStyle(node);
      context.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
      context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      context.direction = style.direction; context.textAlign = 'start';
      context.fillText(node.firstChild.textContent, 0, 0);
      const box = node.getBoundingClientRect();
      const x = Math.max(0, Math.floor(box.left - bounds.left));
      const y = Math.max(0, Math.floor(box.top - bounds.top));
      const w = Math.min(width - x, Math.ceil(box.width) + 2);
      const h = Math.min(height - y, Math.ceil(box.height) + 2);
      const pixels = context.getImageData(x, y, w, h).data;
      for (let row = 0; row < h; row++) for (let column = 0; column < w; column++) {
        if (pixels[(row * w + column) * 4 + 3] < 128) continue;
        const index = (y + row) * width + x + column;
        if (occupied[index]) intersections++;
        else { occupied[index] = 1; painted++; }
      }
    }
    return {intersections, coverage: painted / (width * height)};
  })()`;
  let painting = await evaluate(paintChecks);
  assert.equal(painting.intersections, 0, 'Painted Persian letterforms must not overlap');
  assert.ok(painting.coverage > 0.15, JSON.stringify(painting));
  let checks = await evaluate(cloudChecks);
  assert.ok(checks.count >= 100, JSON.stringify(checks));
  assert.deepEqual(checks.fonts, ['Estedad', 'Markazi Text', 'Mikhak', 'Vazirmatn']);
  assert.equal(checks.colors, 3);
  assert.ok(checks.vertical > 10);
  assert.ok(checks.sizeRatio > 3);
  assert.equal(checks.outside, false);
  assert.equal(checks.forbidden, false); assert.equal(checks.fontLoaded, true); assert.equal(checks.overflow, false);
  const desktop = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-word-cloud-desktop.png'), Buffer.from(desktop.data, 'base64'));
  for (const slug of ['saadi', 'all', 'khayyam']) {
    await choosePoet(slug);
    const expected = JSON.parse(await readFile(join(site, 'data', `${slug}-words.json`), 'utf8')).top_words[0][0];
    await until(`[...document.querySelectorAll('#cloud-picture text')].some(node => node.dataset.sourceWord === ${JSON.stringify(expected)}) && !document.getElementById('words-panel').hidden && document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelectorAll('#cloud-picture text').length > 10`);
  }
  await evaluate("document.getElementById('theme-toggle').click()");
  assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark');
  await command('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await sleep(500);
  await until("!document.querySelector('.cloud-rendering') && document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false'");
  checks = await evaluate(cloudChecks);
  assert.ok(checks.count >= 80, JSON.stringify(checks));
  assert.equal(checks.outside, false); assert.equal(checks.overflow, false);
  painting = await evaluate(paintChecks);
  assert.equal(painting.intersections, 0, 'Mobile letterforms must not overlap');
  assert.ok(painting.coverage > 0.15, JSON.stringify(painting));
  assert.equal(await evaluate("document.querySelectorAll('#words-panel .cloud-note, #cloud-summary, #words-panel details').length"), 0);
  assert.equal(await evaluate("document.querySelector('#word-data-dialog, #word-counts-section, #excluded-words-section')"), null);
  assert.equal(await evaluate("document.getElementById('chart-description').textContent.includes('فراوانی')"), true);
  const image = await command('Page.captureScreenshot', {format: 'png'});
  const screenshot = join(tmpdir(), 'ganjoor-word-cloud-mobile.png');
  await writeFile(screenshot, Buffer.from(image.data, 'base64'));
  await evaluate("document.getElementById('letters-tab').click()");
  await until("document.getElementById('graph')?.contentDocument?.querySelector('svg') && !document.getElementById('letters-panel').hidden && document.getElementById('letter-loader').hidden");
  await until(indicatorAligned('.analysis-tabs'));
  await until(indicatorAligned('#metric'));
  assert.equal(await evaluate("document.getElementById('language-toggle').hidden"), false);
  assert.equal(await evaluate("document.getElementById('chart-title').textContent"), 'توالی حروف');
  await until("document.getElementById('graph')?.contentDocument?.documentElement.getAttribute('lang') === 'fa'");
  assert.equal(await evaluate("document.getElementById('graph').contentDocument.querySelector('.tooltip-caption').textContent.includes('واژه')"), true);
  const originalLetters = await evaluate("[...document.getElementById('graph').contentDocument.querySelectorAll('.node,.cycle-node')].map(node => node.textContent)");
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.getElementById('graph')?.contentDocument?.documentElement.getAttribute('lang') === 'en'");
  assert.deepEqual(await evaluate("[...document.getElementById('graph').contentDocument.querySelectorAll('.node,.cycle-node')].map(node => node.textContent)"), originalLetters);
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.getElementById('graph')?.contentDocument?.documentElement.getAttribute('lang') === 'fa'");
  await evaluate("document.querySelector('#metric [data-metric=absolute]').click()");
  await until("document.getElementById('graph')?.contentDocument?.querySelector('svg')?.getAttribute('data-metric') === 'absolute'");
  await until(indicatorAligned('#metric'));
  const letters = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-letter-precedence-mobile.png'), Buffer.from(letters.data, 'base64'));
  await evaluate("document.getElementById('words-tab').click()");
  await until("!document.getElementById('words-panel').hidden && document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelectorAll('#cloud-picture text').length > 10");
  const viewportChecks = `(() => {
    const panel = document.getElementById('words-panel');
    const picture = document.getElementById('cloud-picture');
    const box = picture.getBoundingClientRect();
    const nodes = [...picture.querySelectorAll('text')];
    const visible = [...document.querySelectorAll('main, .workspace, #words-panel, #cloud-picture, header, .analysis-tabs, .scope-controls, .chart-controls')];
    const scope = document.querySelector('.scope-controls').getBoundingClientRect();
    const title = document.getElementById('chart-title').getBoundingClientRect();
    const poet = document.getElementById('poet-list').getBoundingClientRect();
    const workspace = document.querySelector('.workspace');
    const stacked = workspace.dataset.showcasePlacement === 'stack';
    return {
      controlsAligned: (document.documentElement.dir === 'rtl' ? Math.abs(title.right - scope.right) < 1 : Math.abs(title.left - scope.left) < 1) && (poet.left >= scope.left - 1 && poet.right <= scope.right + 1 && poet.bottom <= scope.bottom + 1),
      verticalOverflow: visible.some(node => !(stacked && node === workspace) && node.scrollHeight > node.clientHeight + 1),
      horizontalOverflow: visible.some(node => node.scrollWidth > node.clientWidth + 1),
      chartOutside: box.left < 0 || box.right > innerWidth + 1 || (!stacked && (box.top < 0 || box.bottom > innerHeight + 1)),
      wordsOutside: nodes.some(node => {
        const word = node.getBoundingClientRect();
        return word.left < box.left - 1 || word.right > box.right + 1 || word.top < box.top - 1 || word.bottom > box.bottom + 1;
      }),
      square: (() => { const [, , w, h] = picture.querySelector('svg').getAttribute('viewBox').split(' ').map(Number); return w === h; })(),
      count: nodes.length
    };
  })()`;
  for (const [width, height] of [[1440, 1000], [1366, 768], [1280, 720], [1024, 600], [390, 844], [360, 640], [320, 568], [844, 390]]) {
    await command('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: width < 600});
    await sleep(400);
    await until("!document.querySelector('.cloud-rendering') && document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false'");
    const fit = await evaluate(viewportChecks);
    assert.deepEqual({...fit, count: undefined}, {controlsAligned: true, verticalOverflow: false, horizontalOverflow: false, chartOutside: false, wordsOutside: false, square: true, count: undefined}, JSON.stringify({width, height, ...fit}));
    assert.ok(fit.count > 10, JSON.stringify({width, height, ...fit}));
  }
  await command('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false});
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelector('#cloud-picture > svg')?.getAttribute('lang') === 'en'");
  assert.equal(await evaluate("document.getElementById('language-toggle').textContent"), '🇬🇧');
  assert.equal(await evaluate("new URLSearchParams(location.search).get('lang')"), 'en');
  const firstEnglish = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-word-cloud-english-preview.png'), Buffer.from(firstEnglish.data, 'base64'));
  const translations = JSON.parse(await readFile(join(site, 'assets/word-translations.en.json'), 'utf8'));
  const catalog = JSON.parse(await readFile(join(site, 'data/catalog.json'), 'utf8'));
  for (const {poet_slug: slug} of catalog.scopes) {
    const selected = slug || 'all';
    await choosePoet(selected);
    await until("document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelector('#cloud-picture > svg')?.getAttribute('lang') === 'en'");
    const words = JSON.parse(await readFile(join(site, 'data', `${selected}-words.json`), 'utf8')).top_words.slice(0, 180);
    const counts = new Map(words);
    const displayed = await evaluate("[...document.querySelectorAll('#cloud-picture text')].map(node => ({source: node.dataset.sourceWord, label: node.firstChild.textContent, count: Number(node.dataset.count), direction: node.getAttribute('direction'), language: node.getAttribute('lang'), title: node.querySelector('title').textContent}))");
    assert.ok(displayed.length >= 60, JSON.stringify({selected, count: displayed.length}));
    for (const word of displayed) {
      assert.equal(word.count, counts.get(word.source));
      assert.equal(word.label, translations[word.source].split(' / ')[0]);
      assert.equal(word.language, 'en'); assert.equal(word.direction, 'ltr');
      assert.equal(word.title, `${translations[word.source]} (${word.source}): ${word.count.toLocaleString('en')}`);
    }
    assert.ok(displayed.some(word => word.source === words[0][0]), `The most frequent word must remain visible for ${selected}`);
  }
  painting = await evaluate(paintChecks);
  assert.equal(painting.intersections, 0, 'English labels must not overlap');
  const englishDesktop = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-word-cloud-english-desktop.png'), Buffer.from(englishDesktop.data, 'base64'));
  for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
    await command('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: width < 600});
    await sleep(400);
    await until("!document.querySelector('.cloud-rendering') && document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false'");
    const fit = await evaluate(viewportChecks);
    assert.deepEqual({...fit, count: undefined}, {controlsAligned: true, verticalOverflow: false, horizontalOverflow: false, chartOutside: false, wordsOutside: false, square: true, count: undefined}, JSON.stringify({width, height, ...fit}));
    painting = await evaluate(paintChecks);
    assert.equal(painting.intersections, 0, 'English labels must not overlap on smaller screens');
    if (width === 390) {
      const englishMobile = await command('Page.captureScreenshot', {format: 'png'});
      await writeFile(join(tmpdir(), 'ganjoor-word-cloud-english-mobile.png'), Buffer.from(englishMobile.data, 'base64'));
    }
  }
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelector('#cloud-picture > svg')?.getAttribute('lang') === 'fa'");
  assert.equal(await evaluate("new URLSearchParams(location.search).get('lang')"), 'fa');
  await command('Page.navigate', {url: `${base}/?poet=hafez&lang=en&theme=light`});
  await until("document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelector('#cloud-picture > svg')?.getAttribute('lang') === 'en'");
  assert.equal(await evaluate("document.getElementById('language-toggle').textContent"), '🇬🇧');
  await command('Page.navigate', {url: `${base}/`});
  await until("document.getElementById('cloud-picture').getAttribute('aria-busy') === 'false' && document.querySelector('#cloud-picture > svg')?.getAttribute('lang') === 'en'");
  assert.equal(await selectedPoet(), 'all');
  assert.equal(await evaluate("document.getElementById('words-tab').getAttribute('aria-selected')"), 'true');
  assert.equal(await evaluate("document.getElementById('language-toggle').textContent"), '🇬🇧');
  await command('Page.navigate', {url: `${base}/?analysis=letters&poet=khayyam&theme=light`});
  await until("document.getElementById('graph')?.contentDocument?.querySelector('svg') && document.getElementById('letters-tab').getAttribute('aria-selected') === 'true'");
  assert.equal(await evaluate("document.getElementById('chart-title').textContent"), 'Letter precedence');
  await checkShowcase('khayyam', 'en');
  await command('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false});
  await command('Page.navigate', {url: `${base}/?analysis=distinctive&theme=light`});
  await until("document.querySelectorAll('#distinctive-panel .comparison-card').length === 10");
  assert.equal(await evaluate("document.getElementById('showcase-couplet').hidden"), true);
  assert.equal(await evaluate("document.querySelector('.workspace').dataset.showcasePlacement"), 'none');
  assert.equal(await selectedPoet(), 'all');
  assert.equal(await evaluate("document.getElementById('distinctive-tab').getAttribute('aria-selected')"), 'true');
  assert.equal(await evaluate("[...document.querySelectorAll('#distinctive-panel .comparison-card')].every(card => { const lists = [...card.querySelectorAll('.comparison-mini-list')]; return lists.map(list => list.getAttribute('aria-label')).join(',') === 'Most used,Least used' && lists.every(list => list.children.length === 5 && [...list.children].every(item => parseFloat(item.style.getPropertyValue('--word-bar-width')) > 0)) && !card.textContent.includes('×'); })"), true);
  assert.equal(await evaluate("[...document.querySelectorAll('#distinctive-panel .comparison-word')].every(word => !['رو', 'کو', 'همی', 'کن', 'نباشد', 'یکی', 'دو'].includes(word.dataset.sourceWord))"), true);
  assert.equal(await evaluate("[...document.querySelectorAll('#distinctive-panel .comparison-mini-word')].some(item => item.querySelector('.comparison-word').dataset.sourceWord === 'دوست' && item.title.includes('friends') && item.title.includes('دوستان'))"), true);
  assert.equal(await evaluate("document.querySelectorAll('#distinctive-panel .comparison-description, #distinctive-panel details').length"), 0);
  assert.equal(await evaluate("document.getElementById('chart-description').textContent.includes('Teal bars show more frequent use')"), true);
  const distinctivePreview = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-distinctive-vocabulary.png'), Buffer.from(distinctivePreview.data, 'base64'));
  assert.equal(await evaluate("[...document.querySelectorAll('.comparison-word')].every(word => word.lang === 'en')"), true);
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.querySelectorAll('.comparison-card').length === 10 && document.querySelector('.comparison-word').lang === 'fa'");
  assert.equal(await evaluate("document.querySelector('.comparison-poet').textContent"), 'حافظ');
  assert.equal(await evaluate("document.querySelector('.comparison-word').textContent"), 'حافظ');
  assert.equal(await evaluate("document.querySelector('.comparison-mini-word').title.includes('رخداد')"), true);
  await evaluate("document.querySelector('.comparison-card .comparison-mini-word').click()");
  await until("document.querySelectorAll('.distinctive-row').length === 10");
  assert.equal(await evaluate("document.querySelector('.comparison-value').textContent.match(/[۰-۹]/) !== null"), true);
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.querySelectorAll('.distinctive-row').length === 10 && document.querySelector('.comparison-word').lang === 'en'");
  await checkShowcase('hafez', 'en');
  assert.equal(await evaluate("document.querySelector('.workspace').dataset.showcasePlacement"), 'side');
  assert.equal(await evaluate("(() => { const ratios = [...document.querySelectorAll('.distinctive-row .comparison-value:nth-child(3)')].map(node => parseFloat(node.textContent)); return ratios.length === 10 && ratios.every((value, i) => !i || ratios[i - 1] >= value); })()"), true);
  assert.equal(await evaluate("document.querySelectorAll('#distinctive-panel h3').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('#distinctive-panel .distinctive-gap').length"), 1);
  assert.equal(await selectedPoet(), 'hafez');
  const individualPreview = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-distinctive-vocabulary-hafez.png'), Buffer.from(individualPreview.data, 'base64'));
  await evaluate("document.getElementById('similarity-tab').click()");
  await until("document.querySelectorAll('.similarity-point').length === 10");
  assert.equal(await evaluate("document.getElementById('poet-control').hidden"), true);
  await checkShowcase('hafez', 'en');
  assert.equal(await selectedPoet(), 'hafez');
  assert.equal(await evaluate("document.querySelector('.workspace').dataset.showcasePlacement"), 'side');
  await until("document.getElementById('analysis-section').getAnimations().length === 0");
  const mapGeometry = await evaluate("JSON.stringify(document.querySelector('.similarity-plot').getBoundingClientRect().toJSON())");
  assert.equal(await evaluate("new URLSearchParams(location.search).get('poet')"), 'hafez');
  assert.equal(await evaluate("document.getElementById('similarity-tab').getAttribute('aria-selected')"), 'true');
  assert.equal(await evaluate("document.getElementById('distinctive-panel').hidden"), true);
  assert.equal(await evaluate("document.querySelectorAll('.similarity-list, .similarity-pair, #similarity-panel .comparison-description, #similarity-panel .comparison-details').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('.similarity-point title').length"), 0);
  assert.equal(await evaluate("document.querySelector('.similarity-point[data-slug=hafez]').getAttribute('aria-pressed')"), 'true');
  await evaluate("document.querySelector('.similarity-point[data-slug=moulavi] circle').dispatchEvent(new MouseEvent('click', {bubbles: true}))");
  await until("new URLSearchParams(location.search).get('poet') === 'moulavi'");
  assert.equal(await selectedPoet(), 'moulavi');
  assert.equal(await evaluate("document.querySelector('.similarity-point[data-slug=moulavi]').getAttribute('aria-pressed')"), 'true');
  assert.equal(await evaluate("new URLSearchParams(location.search).get('poet')"), 'moulavi');
  await checkShowcase('moulavi', 'en');
  assert.equal(await evaluate("document.querySelector('.workspace').dataset.showcasePlacement"), 'side');
  await evaluate("document.getElementById('distinctive-tab').click()");
  await until("document.querySelectorAll('.distinctive-row').length === 10 && !document.getElementById('distinctive-panel').hidden");
  assert.equal(await selectedPoet(), 'moulavi');
  assert.equal(await evaluate("document.getElementById('poet-control').hidden"), false);
  await checkShowcase('moulavi', 'en');
  await evaluate("document.getElementById('similarity-tab').click()");
  await until("!document.getElementById('similarity-panel').hidden && document.querySelector('.similarity-point[data-slug=moulavi]')?.getAttribute('aria-pressed') === 'true' && document.getElementById('analysis-section').getAnimations().length === 0");
  assert.equal(await evaluate("document.getElementById('poet-control').hidden"), true);
  await evaluate("document.querySelector('.similarity-point[data-slug=moulavi]').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))");
  await until("new URLSearchParams(location.search).get('poet') === 'all'");
  assert.equal(await selectedPoet(), 'all');
  assert.equal(await evaluate("JSON.stringify(document.querySelector('.similarity-plot').getBoundingClientRect().toJSON())"), mapGeometry);
  assert.equal(await evaluate("document.getElementById('showcase-couplet').hidden"), true);
  assert.equal(await evaluate("document.getElementById('chart-description').textContent.includes('spiritual and Sufi language')"), true);
  assert.equal(await evaluate("document.querySelector('.similarity-axis title').textContent.includes('king')"), true);
  const headerGeometry = `[...document.querySelectorAll('header, .app-title, .title-row, .project-description, #blog-link, .analysis-tabs, #language-toggle, #theme-toggle')].map(element => { const r = element.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })`;
  await evaluate("document.fonts.ready");
  const englishHeader = await evaluate(headerGeometry);
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.querySelectorAll('.similarity-point').length === 10 && document.querySelector('.similarity-axis').firstChild.textContent === 'حماسی'");
  await evaluate("document.fonts.ready");
  await until("document.getElementById('analysis-section').getAnimations().length === 0");
  assert.deepEqual(await evaluate(headerGeometry), englishHeader, 'The header must stay in the same position in both languages');
  assert.equal(await evaluate("Math.abs(document.getElementById('credits-open').getBoundingClientRect().left - document.querySelector('header h1').getBoundingClientRect().right - 12) < 1"), true);
  assert.equal(await evaluate("document.getElementById('language-toggle').textContent"), '🇮🇷');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('header')).direction"), 'ltr');
  assert.equal(await evaluate("document.documentElement.dir"), 'rtl');

  assert.equal(await selectedPoet(), 'all');
  assert.equal(await evaluate("document.querySelector('.similarity-point[data-slug=moulavi]').getAttribute('aria-label')"), 'مولوی');
  await evaluate("document.getElementById('language-toggle').click()");
  await until("document.querySelectorAll('.similarity-point').length === 10 && document.querySelector('.similarity-axis').firstChild.textContent === 'Epic'");
  const similarityPreview = await command('Page.captureScreenshot', {format: 'png'});
  await writeFile(join(tmpdir(), 'ganjoor-poet-similarity.png'), Buffer.from(similarityPreview.data, 'base64'));
  assert.equal(await evaluate("document.querySelectorAll('.analysis-tabs [role=tab]').length"), 4);
  assert.equal(await evaluate("document.querySelectorAll('.similarity-axis').length"), 4);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.similarity-axis')].map(axis => axis.firstChild.textContent)"), ['Epic', 'Lyrical', 'Reason & inquiry', 'Mysticism']);
  assert.equal(await evaluate("document.querySelectorAll('.similarity-tick').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('.similarity-grid').length"), 10);
  await evaluate("document.getElementById('distinctive-tab').click()");
  await until("!document.getElementById('distinctive-panel').hidden && document.querySelectorAll('.comparison-card').length === 10");
  assert.equal(await selectedPoet(), 'all');
  await command('Page.navigate', {url: `${base}/?analysis=similarity&poet=khayyam&theme=dark`});
  await until("document.querySelectorAll('.similarity-point').length === 10");
  assert.equal(await evaluate("new URLSearchParams(location.search).get('poet')"), 'khayyam');
  assert.equal(await selectedPoet(), 'khayyam');
  await command('Emulation.setDeviceMetricsOverride', {width: 320, height: 568, deviceScaleFactor: 1, mobile: true});
  assert.equal(await evaluate("document.getElementById('poet-control').hidden"), true);
  await evaluate("document.getElementById('letters-tab').click()");
  await until("document.getElementById('poet-control').parentElement.id === 'chart-controls' && !document.getElementById('poet-control').hidden");
  assert.equal(await selectedPoet(), 'khayyam');
  assert.equal(await evaluate("document.getElementById('poet-list').scrollWidth > document.getElementById('poet-list').clientWidth"), true);
  await until("document.getElementById('analysis-section').getAnimations().length === 0");
  await evaluate("(() => { const list = document.getElementById('poet-list'); list.dispatchEvent(new PointerEvent('pointerdown')); list.scrollLeft = 0; list.dispatchEvent(new WheelEvent('wheel', {deltaY: 100, cancelable: true})); })()");
  await until("document.getElementById('poet-list').scrollLeft > 0");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  assert.deepEqual(errors, [], 'No browser runtime errors');
  console.log(`Browser checks passed: word clouds, letter precedence, themes, and both poet comparisons. Screenshot: ${screenshot}`);
} finally {
  releaseWordResponse();
  socket?.close();
  browser.kill();
  await new Promise(resolve => server.close(resolve));
  if (browser.exitCode === null) await Promise.race([new Promise(resolve => browser.once('exit', resolve)), sleep(3000)]);
  await rm(scratch, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
}
