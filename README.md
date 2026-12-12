# Ganjoor Text Data Analysis

Persian word clouds, frequency tables, and letter precedence for the Ganjoor
corpus and ten featured poets.

## Build and preview

Requires Python 3.10+; no additional packages. Prepared results are included.

```sh
python3 -m unittest discover -s tests -v
python3 build.py
python3 -m http.server 8000 --directory dist
```

Open <http://localhost:8000>. Serve `dist/` rather than opening `index.html`
directly. Builds replace the previous contents of `dist/`.
The page defaults to All, Word cloud, and English. Choose FA for Persian;
shared links preserve the selected poet, analysis, and language.

## Regenerate results

Included results use the November 20, 2026 snapshot (246 poets),
[revision `7d7beabc`](https://github.com/ganjoor/ganjoor-data/tree/7d7beabc1edfbddbd51835e979b309d653d25e39).

```sh
git clone https://github.com/ganjoor/ganjoor-data.git ../ganjoor-data
git -C ../ganjoor-data checkout 7d7beabc1edfbddbd51835e979b309d653d25e39
python3 analyze.py --data-dir ../ganjoor-data --featured-poets \
  --source-revision 7d7beabc1edfbddbd51835e979b309d653d25e39
python3 build.py
```

Use `--poet hafez` to refresh one poet. For another snapshot, set `--output-dir`
and pass that directory to `build.py --results-dir`. Customize word filtering
with [`stopwords.fa.txt`](stopwords.fa.txt) or `--stopwords-file PATH`, which
replaces the bundled list.

## Analysis

Both analyses count only `Verses[].Text`.

- **Letter precedence:** each letter points to its most frequent successor.
  Relative mode shows conditional probability; Absolute shows occurrence counts.
  Variants are normalized and pairs stay within word and verse boundaries.
  Thickness is scaled within each selection; tooltips count repeated pairs.
- **Word clouds:** normalize Arabic yeh/kaf and diacritics, filter stop words and
  single-letter tokens, and remove half-space plural endings. No general
  stemming or contextual disambiguation. Results retain the top 500 words;
  clouds display up to 180 and tables show counts for the top 100.
  The FA/EN toggle switches to short English meanings while preserving each
  Persian word's count. Hover in EN for the Persian original and alternate
  meanings; the word-data table shows both languages. These are isolated-word
  glosses, so the intended meaning may vary with context. Different Persian
  words with the same English meaning retain separate counts. The shared
  [English glossary](assets/word-translations.en.json) covers the top 180 words
  in every selection. Builds check coverage; update it if regenerated results
  introduce new visible words. `?lang=en` preserves the selection in links.

## Deployment

Select **Settings → Pages → GitHub Actions**, then push to `main` or run the
publish workflow. It tests, builds, and deploys the site. `dist/` is generated
and ignored; bundled fonts include their licenses.

## Credits

- Poetry and data: [Ganjoor](https://github.com/ganjoor/ganjoor-data) and contributors, [Hamid Reza Mohammadi](https://github.com/hrmoh), and [ArmanJR](https://github.com/ArmanJR).
- Fonts: [Vazirmatn](https://github.com/rastikerdar/vazirmatn) by Saber Rastikerdar ([license](assets/OFL.txt)), [Sora](assets/Sora-OFL.txt), and [Ubuntu](assets/Ubuntu-UFL.txt).
- Cloud fonts: [Estedad](https://github.com/aminabedi68/Estedad), [Mikhak](https://github.com/aminabedi68/Mikhak), and [Markazi Text](https://github.com/BornaIz/markazitext); OFL licenses are bundled in `assets/`.
- Page and blog link icon: the original [pejhan.ir favicon](https://pejhan.ir/assets/favicon.svg).
- Visual inspiration: [Joshua Feldman](https://www.linkedin.com/feed/update/urn:li:activity:7530998911512092672/) and [Sepehr Radmard](https://www.linkedin.com/feed/update/urn:li:activity:7530545059151101952/).
