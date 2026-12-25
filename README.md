# Ganjoor Text Data Analysis

Explore Persian poetry across the Ganjoor corpus and ten featured poets.

## Build and preview

Requires Python 3.10+ with no additional packages. Prepared results are included.

```sh
python3 -m unittest discover -s tests -v
python3 build.py
python3 -m http.server 8000 --directory dist
```

Open <http://localhost:8000>. Shared links preserve the selected poet, analysis and language.

## Regenerate results

Included results use the November 20, 2026 snapshot (246 poets),
[revision `7d7beabc`](https://github.com/ganjoor/ganjoor-data/tree/7d7beabc1edfbddbd51835e979b309d653d25e39).

```sh
git clone https://github.com/ganjoor/ganjoor-data.git ../ganjoor-data
git -C ../ganjoor-data checkout 7d7beabc1edfbddbd51835e979b309d653d25e39
python3 analyze.py --data-dir ../ganjoor-data --featured-poets \
  --source-revision 7d7beabc1edfbddbd51835e979b309d653d25e39
python3 poet_vocabulary.py --data-dir ../ganjoor-data
python3 build.py
```

Use `--poet hafez` to refresh one poet. Customize [`stopwords.fa.txt`](stopwords.fa.txt) or pass `--stopwords-file` to both analyzers. For another snapshot, use the same `--output-dir` in both analyzers and `build.py --results-dir`.

## Analysis

All four analyses use Ganjoor verse text.

- **Word cloud** shows frequent Persian words after stop-word filtering, with Persian or English labels.
- **Letter precedence** shows each letter's most frequent successor within words, by probability or count.
- **Distinctive vocabulary** compares a poet's most and least characteristic content words with the other nine poets, merging clear plurals.
- **Poet similarity** maps all ten poets on Epic–Lyrical and Reason & inquiry–Mysticism vocabulary scales.

## Deployment

Enable GitHub Pages with GitHub Actions, then push to `main` or run the publish workflow.

## Credits

- Poetry and data: [Ganjoor](https://github.com/ganjoor/ganjoor-data) and contributors, [Hamid Reza Mohammadi](https://github.com/hrmoh), and [ArmanJR](https://github.com/ArmanJR).
- Fonts: [Vazirmatn](https://github.com/rastikerdar/vazirmatn) by Saber Rastikerdar ([license](assets/OFL.txt)), [Sora](assets/Sora-OFL.txt), and [Ubuntu](assets/Ubuntu-UFL.txt).
- Cloud fonts: [Estedad](https://github.com/aminabedi68/Estedad), [Mikhak](https://github.com/aminabedi68/Mikhak), and [Markazi Text](https://github.com/BornaIz/markazitext); OFL licenses are bundled in `assets/`.
- Showcase couplet fonts: [Noto Nastaliq Urdu](https://github.com/notofonts/nastaliq) and [Cormorant Garamond](https://github.com/CatharsisFonts/Cormorant); OFL licenses are bundled in `assets/`.
- Page and blog link icon: the original [pejhan.ir favicon](https://pejhan.ir/assets/favicon.svg).
- Visual inspiration: [Joshua Feldman](https://www.linkedin.com/feed/update/urn:li:activity:7530998911512092672/) and [Ganjoor PWA (Beit)](https://sepehr071.github.io/ganjoor-pwa/) by [Sepehr Radmard](https://www.linkedin.com/in/sepehr-radmard).
