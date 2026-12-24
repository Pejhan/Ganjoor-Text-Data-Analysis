"""Conservative filtering and plural grouping for the distinctive-word analysis."""

from __future__ import annotations

from collections import Counter, defaultdict
from functools import lru_cache


# Common particles, pronouns, adpositions, auxiliaries, and other grammatical
# forms frequently encountered in classical Persian verse.
FUNCTION_WORDS = frozenset((
    "آنک آنچ آنچه آنست آنستکه آنکه ازیرا زیرا زان زانک زآن زین زینک زآنک کاین کان کاو "
    "کو رو کن گو شو باش همی می نی بلی بله هین هان لا الا کی کجا کجاست کجایی کزین "
    "خود خودش خودم خودت خودمان خودتان خودشان خویش خویشتن ترا مرا ورا ایدر اندرون اینک "
    "توی توست منم اوست وی ایشان سوی سو بدان بدو بدین بدینسان بدینگونه برین بران بدانک "
    "همچو همچون همچنان همچنانی همچین چنین چنان چنانکه چونکه چندان چندین چقدر بس بسی "
    "بسا جمله جملگی کل هرکه هرچه هرکس هرکسی دیگران ایضا نیزک اکنون کنون ایدون سپس "
    "آنگه آنگاه گاهگاه مگرکه جزو پی پر باز همانا همواره یکسر حتی اگرچه گرچه جای جا "
    "نزدیک مقابل طرف وسط بلکه بد آخر نظیر همانند امثالهم زانرو ازآنرو ازینرو "
    "گونه نوع قسم رقم مر آنکه اینجا آنجا کدامین کس کسی کسان چیزی چیز چنینست چنانست "
    "بهر بهرکه زی نز ازان ازآن کآن کآنک درین دران درآن برین بران لیک ولیک لیکن ولکن "
    "فی الی ان انما ثم قد لم لن هل اذ اذا ایها علیه له لی لک لکم وگر وگرنه ورنه وآن "
    "کزو کزان کزین زآنرو ازآنجا باید بایست بایستی بایدت بایدش شاید خور نوش"
).split())

NUMBER_WORDS = frozenset((
    "یک یکی یکم یکمین اول اولین نخست نخستین نخستینش دو دوم دومین دوتا دوی سه سوم سومین "
    "سیم سهتا چهار چار چهارم چهارمین پنج پنجم پنجمین شش ششم ششمین هفت هفتم هفتمین "
    "هشت هشتم هشتمین نه نهم نهمین ده دهم دهمین یازده یازدهم دوازده دوازدهم سیزده سیزدهم "
    "چهارده چهاردهم پانزده پانزدهم شانزده شانزدهم هفده هفدهم هجده هجدهم هیجده هیجدهم "
    "نوزده نوزدهم بیست بیستم سی سیم سیام چهل چهلم چل پنجاه پنجاهم شصت شصتم شست "
    "هفتاد هفتادم هشتاد هشتادم نود نودم صد صدم یکصد دویست دویستم سیصد سیصدم چهارصد "
    "چارصد پانصد پانصدم ششصد هفتصد هشتصد نهصد هزار هزارم هزاران میلیون میلیارد "
    "صدها دهها صدگان دهگان یکان دوجین چند مجموع نصف نیم نیمه ربع ثلث ثانی ثالث رابع "
    "خامس سادس سابع ثامن تاسع عاشر"
).split())

# Productive inflections of common light, speech, motion and other generic
# verbs. Bare present stems with substantive noun readings (e.g. زن، خوان، ساز)
# are left to the explicit function-word list.
VERB_STEMS = (
    ("بود", "باش"), ("شد", "شو"), ("کرد", "کن"), ("داشت", "دار"),
    ("گفت", "گو"), ("رفت", "رو"), ("آمد", "آی"), ("گشت", "گرد"),
    ("دید", "بین"), ("داد", "ده"), ("گرفت", "گیر"), ("برد", "بر"),
    ("آورد", "آور"), ("خواست", "خواه"), ("توانست", "توان"), ("دانست", "دان"),
    ("ماند", "مان"), ("نمود", "نما"), ("یافت", "یاب"), ("شنید", "شنو"),
    ("خورد", "خور"), ("خواند", "خوان"), ("ساخت", "ساز"), ("بست", "بند"),
    ("زد", "زن"), ("رسید", "رس"), ("گذشت", "گذر"), ("نشست", "نشین"),
    ("ایستاد", "ایست"), ("خندید", "خند"), ("گریست", "گری"), ("افتاد", "افت"),
    ("کشید", "کش"), ("فرستاد", "فرست"), ("گشود", "گشای"), ("خوابید", "خواب"),
    ("کشت", "کش"), ("جست", "جوی"), ("نهاد", "نه"), ("گذاشت", "گذار"),
    ("سپرد", "سپار"), ("پرداخت", "پرداز"), ("پرسید", "پرس"), ("نگریست", "نگر"),
    ("درآمد", "درآی"), ("برآمد", "برآی"), ("برگشت", "برگرد"), ("بازگشت", "بازگرد"),
    ("بازآمد", "بازآی"), ("فروآمد", "فروآی"), ("بازگفت", "بازگو"), ("نشاند", "نشان"),
    ("انداخت", "انداز"), ("گذارد", "گذار"), ("طلبید", "طلب"), ("نوشید", "نوش"),
    ("بایست", "بای"), ("شایست", "شای"),
)


def generic_verbs() -> frozenset[str]:
    forms = set("بیا بیاور برو بگو بکن بده بنشین بمان بنگر بنما بیار بیابا گوئی گفتا گفتند گفتیم گویند بگفتا بودست بودهست باشست میباشد نمیباشد".split())
    past_endings = ("", "م", "ی", "یم", "ید", "ند")
    present_endings = ("م", "ی", "د", "یم", "ید", "ند")
    for past, present in VERB_STEMS:
        forms.update(prefix + past + ending for prefix in ("", "ن", "ب", "می", "نمی") for ending in past_endings)
        forms.update(prefix + present + ending for prefix in ("", "ب", "ن", "می", "نمی") for ending in present_endings)
        forms.update((past + "ن", past + "ه", "ن" + past + "ن", "ن" + past + "ه"))
        forms.update(past + "ه" + ending for ending in ("ام", "ای", "است", "ایم", "اید", "اند"))
    forms.update(prefix + "یامد" + ending for prefix in ("ب", "ن") for ending in past_endings)
    forms.update(prefix + "یای" + ending for prefix in ("ب", "ن") for ending in present_endings)
    return frozenset(forms)


DISTINCTIVE_EXCLUSIONS = FUNCTION_WORDS | NUMBER_WORDS | generic_verbs()


@lru_cache(maxsize=None)
def is_number_word(word: str) -> bool:
    if word in NUMBER_WORDS:
        return True
    # ZWNJ-separated compounds become joined tokens during normalization.
    if any(word[index] == "و" and is_number_word(word[:index]) and is_number_word(word[index + 1:])
           for index in range(1, len(word) - 1)):
        return True
    return any(len(word) > len(unit) and word.endswith(unit) and is_number_word(word[:-len(unit)])
               for unit in ("هزار", "میلیون", "میلیارد"))

# Known animate and other common nouns with unambiguous -ان plurals.
AN_BASES = ("دوست دشمن یار عاشق معشوق رند زاهد عارف صوفی درویش مرید مرشد سالک پیر جوان مرد زن کودک "
            "پسر دختر مادر پدر برادر خواهر استاد شاگرد شاعر حکیم عالم جاهل عاقل خردمند دانشمند نادان "
            "پهلوان دلاور دلیر سوار سرباز سپاهی سپهبد سردار شاه پادشاه خسرو شاهزاده امیر وزیر کارگر دهقان "
            "باغبان نگهبان پاسبان بازرگان تاجر صنعتگر هنرمند فقیر توانگر سائل دردمند بیمار پزشک طبیب "
            "مسافر مهمان میزبان همدم همدل غریب مسلمان مؤمن مومن کافر مخلوق انسان آدم بشر شخص مردم "
            "مغ پارس فقیه واعظ حکمران خدمتکار ببر شیر گرگ سگ خر اسب شتر فیل مرغ بلبل طوطی "
            "ماهی آهوی آهو جانور حیوان زاغ کلاغ کبوتر بازدار خرس گربه دیو پری فرزند نیکوکار گناهکار "
            "ستمگر دادگر هنرمند نویسنده خواننده سخنور دشمن شجاع بیدل دلباخته بیدادگر بدکار اندیشمند "
            "مهتر کهتر بزرگ کوچک درخت دشت رود چشمه گل شاخه سنگ آسمان گوهر ملک وطن "
            "ایرانی تورانی هندی رومی عرب عجم آدمی روحانی پیامبر پیغمبر رهبر رهرو رهگذر رهزن دزد زندانی "
            "زائر گورکن خادم مخدوم شه مهمان دهقان جنگجو دلبر جانشین همسایه برزگر نیکوکار پرستار نگار رفیق "
            "غلام کنیز تاجور نامدار سرور امین حاکم حاجب حاجی خردمند نااهل شکرگزار معلم متعلم فاضل عالم صالح مقتول قاتل").split()

GAN_BASES = ("بنده زنده مرده فرشته بیگانه خسته آواره ستاره آزاده فرزانه پرنده درنده گوینده شنونده "
             "داننده بیننده رونده آینده گذشته رفته مژده ستوده شایسته پدیده رهیده آزرده افتاده نویسنده خواننده").split()

YAN_BASES = "دانا پارسا گدا آشنا بینا توانا شیدا رسوا شیوا گویا زیبا شکیبا برنا آهو پیشوا راهنما رهنما".split()

IRREGULAR_PLURALS = {
    "علوم": "علم", "عقول": "عقل", "قلوب": "قلب", "نفوس": "نفس", "اشعار": "شعر",
    "آثار": "اثر", "ابواب": "باب", "امثال": "مثل", "افعال": "فعل", "اقوال": "قول",
    "حوادث": "حادثه", "اخبار": "خبر", "احکام": "حکم", "احوال": "حال", "اعمال": "عمل",
    "امور": "امر", "قوانین": "قانون", "رسوم": "رسم", "اعصار": "عصر", "حقایق": "حقیقت",
    "حقائق": "حقیقت", "معانی": "معنی", "مقامات": "مقام", "مفاخر": "مفخر", "مصائب": "مصیبت",
    "مصایب": "مصیبت", "اوصاف": "وصف", "صفات": "صفت", "عادات": "عادت", "حرکات": "حرکت",
    "کلمات": "کلمه", "عبارات": "عبارت", "اشارات": "اشاره", "حکایات": "حکایت", "روایات": "روایت",
    "امرا": "امیر", "وزرا": "وزیر", "فقرا": "فقیر", "علما": "عالم",
    "انبیا": "نبی", "اولیا": "ولی", "اوصیا": "وصی", "شعرا": "شاعر", "ادبا": "ادیب",
    "مذاهب": "مذهب", "ادیان": "دین", "ملل": "ملت", "اقوام": "قوم",
    "ایام": "یوم", "وجوه": "وجه", "اجسام": "جسم", "ابدان": "بدن", "احباب": "حبیب",
    "اصدقا": "صدیق", "قدما": "قدیم", "اعضا": "عضو", "ادبار": "دبر", "رجال": "رجل",
}


def plural_aliases() -> dict[str, str]:
    aliases = dict(IRREGULAR_PLURALS)
    for bases, suffix, trim in ((AN_BASES, "ان", False), (GAN_BASES, "گان", True), (YAN_BASES, "یان", False)):
        for base in bases:
            plural = (base[:-1] if trim else base) + suffix
            aliases[plural] = base
            aliases[plural + "ی"] = base
    return aliases


PLURAL_ALIASES = plural_aliases()
PLURAL_HA_EXCEPTIONS = frozenset("تنها منها انتها منتها بها رها اژدها تهیها".split())


def singular_form(word: str, vocabulary: set[str]) -> str:
    if word in PLURAL_ALIASES:
        return PLURAL_ALIASES[word]
    if word not in PLURAL_HA_EXCEPTIONS:
        for suffix in ("هایی", "های", "ها"):
            if word.endswith(suffix):
                stem = word[:-len(suffix)]
                if len(stem) > 1 and stem in vocabulary:
                    return stem
    return word


def distinctive_profile(profile: dict, vocabulary: set[str], stopwords: frozenset[str]) -> dict:
    """Aggregate supported singular/plural forms and remove grammatical tokens."""
    words = Counter()
    forms: dict[str, Counter] = defaultdict(Counter)
    exclusions = stopwords | DISTINCTIVE_EXCLUSIONS
    for token, count in profile["words"].items():
        if token in exclusions or is_number_word(token):
            continue
        base = singular_form(token, vocabulary)
        if base in exclusions or is_number_word(base):
            continue
        words[base] += count
        forms[base][token] += count
    return {"words": words, "forms": forms, "tokens": sum(words.values())}
