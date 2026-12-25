/* Shared language labels for the page and its analysis views. */
const GanjoorLocale = (() => {
  const poetNames = {
    all: 'همه', hafez: 'حافظ', saadi: 'سعدی', moulavi: 'مولوی',
    ferdousi: 'فردوسی', khayyam: 'خیام', nezami: 'نظامی', attar: 'عطار',
    sanaee: 'سنایی', naserkhosro: 'ناصر خسرو', parvin: 'پروین اعتصامی'
  };
  const poetName = (slug, name, language) => language === 'fa' ? poetNames[slug] || name : name;
  const text = {
    'header h1': ['Ganjoor Text Data Analysis', 'تحلیل داده‌های متنی گنجور'],
    '.project-description': ['Explore the words and letter patterns of Persian poetry, across Ganjoor and ten featured poets.', 'واژه‌ها و الگوهای حروف شعر فارسی را در گنجور و آثار ده شاعر بررسی کنید.'],
    '#credits-open': ['Credits', 'سپاسگزاری'],
    '#credits-title': ['Credits', 'سپاسگزاری'],
    '#credits-close': ['Close', 'بستن'],
    '#poetry-credit': ['Poetry & data', 'شعر و داده‌ها'],
    '#font-credit': ['Fonts', 'قلم‌ها'],
    '#inspiration-credit': ['Visual inspiration', 'الهام بصری'],
    'a[href="https://github.com/ganjoor/ganjoor-data"] > span': ['Ganjoor data export', 'داده‌های گنجور'],
    'a[href="https://github.com/hrmoh"] > span': ['Hamid Reza Mohammadi', 'حمیدرضا محمدی'],
    'a[href*="7530998911512092672"] > span': ['Joshua Feldman’s post', 'نوشتهٔ جاشوا فلدمن'],
    'a[href="https://sepehr071.github.io/ganjoor-pwa/"] > span': ['Ganjoor PWA (Beit)', 'وب‌اپلیکیشن گنجور (بیت)'],
    '.credits-by': ['By', 'اثر'],
    'a[href="https://www.linkedin.com/in/sepehr-radmard"] > span': ['Sepehr Radmard', 'سپهر رادمرد'],
    '[data-metric="relative"]': ['Relative', 'نسبی'],
    '[data-metric="absolute"]': ['Absolute', 'مطلق'],
  };
  const labels = {
    '.analysis-tabs': ['Analysis', 'تحلیل'],
    '#letters-tab': ['Letter precedence', 'توالی حروف'],
    '#words-tab': ['Word cloud', 'ابر واژه'],
    '#distinctive-tab': ['Distinctive vocabulary', 'واژگان متمایز'],
    '#similarity-tab': ['Poet similarity', 'شباهت شاعران'],
    '#metric': ['Relation measure', 'معیار رابطه'],
    '#poet-list': ['Poets. Select again to view all poets.', 'شاعران. برای مشاهدهٔ همه، شاعر انتخاب‌شده را دوباره انتخاب کنید.'],
    '#poet-prev': ['Previous poets', 'شاعران قبلی'],
    '#poet-next': ['More poets', 'شاعران بیشتر'],
    '#credits-close': ['Close credits', 'بستن سپاسگزاری'],
    '.workspace': ['Selected corpus analysis', 'تحلیل پیکرهٔ انتخاب‌شده']
  };
  function applyPage(language) {
    const index = language === 'fa' ? 1 : 0;
    document.documentElement.lang = language;
    document.documentElement.dir = index ? 'rtl' : 'ltr';
    document.title = text['header h1'][index];
    for (const [selector, translations] of Object.entries(text)) {
      for (const element of document.querySelectorAll(selector)) {
        if (element.classList.contains('stable-header-text')) {
          element.firstElementChild.textContent = translations[index];
          element.dataset.reserveText = translations[1 - index];
        } else {
          element.textContent = translations[index];
        }
      }
    }
    // Reserve room for the alternate title-and-button arrangement while letting the visible title determine the button position.
    for (const [selector, reserveSelector] of [['header h1', '.title-reserve .title-heading'], ['#credits-open', '.title-reserve .credits-trigger']]) {
      document.querySelector(selector).lang = language;
      const reserve = document.querySelector(reserveSelector);
      reserve.lang = language === 'fa' ? 'en' : 'fa';
      reserve.textContent = text[selector][1 - index];
    }
    for (const [selector, translations] of Object.entries(labels)) {
      for (const element of document.querySelectorAll(selector)) {
        element.setAttribute('aria-label', translations[index]);
        if (element.hasAttribute('title')) element.title = translations[index];
      }
    }
  }
  function localizeGraph(doc, language) {
    if (doc?.documentElement.localName !== 'svg') return;
    const root = doc.documentElement;
    root.setAttribute('lang', language);
    if (language !== 'fa') return;
    root.style.setProperty('--body-font', 'var(--persian-font)');
    root.style.setProperty('--heading-font', 'var(--persian-font)');
    const digits = value => String(value).replace(/[0-9]/g, digit => '۰۱۲۳۴۵۶۷۸۹'[digit]).replace(/,/g, '٬').replace(/\./g, '٫').replace(/%/g, '٪');
    const absolute = root.dataset.metric === 'absolute';
    const measure = absolute ? 'تعداد رخداد' : 'احتمال';
    doc.getElementById('title').textContent = 'تحلیل داده‌های متنی گنجور';
    doc.getElementById('description').textContent = 'برای هر حرف فارسی، پیکان به پرتکرارترین حرف بعدی در شعر گنجور اشاره می‌کند. ضخامت پیکان نمایانگر ' + measure + ' است.';
    doc.querySelector('[id$="-legend"]')?.setAttribute('aria-label', 'راهنمای ' + measure);
    for (const element of doc.querySelectorAll('.footer, .tooltip-count, .tooltip-caption, .tooltip-heading')) {
      const value = element.textContent;
      element.textContent = value === 'Top words · pair occurrences' ? 'واژه‌های پرتکرار · تعداد جفت‌حرف'
        : value === 'No word examples available' ? 'نمونه‌واژه‌ای موجود نیست' : digits(value);
    }
    for (const edge of doc.querySelectorAll('.edge')) {
      const card = doc.getElementById(edge.dataset.tooltip);
      const words = [...card.querySelectorAll('.tooltip-word')];
      const counts = [...card.querySelectorAll('.tooltip-count')];
      edge.setAttribute('aria-label', [
        card.querySelector('.tooltip-heading').textContent,
        'واژه‌های پرتکرار · تعداد جفت‌حرف',
        ...words.map((word, i) => word.textContent + ' (' + counts[i].textContent + ')')
      ].join('\n'));
    }
  }
  return {poetName, applyPage, localizeGraph};
})();
