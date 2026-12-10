# enrifermi.github.io

Blog and About page. Plain Jekyll, built by GitHub Pages on every push; no build step of your own.

## Write a post

1. Create `_posts/YYYY-MM-DD-short-title.md` (the GitHub web editor is enough).
2. Front matter:

   ```yaml
   ---
   title: "Title"
   description: One line for lists and link previews.
   tags: [lid, generative-models]
   ---
   ```

3. Write Markdown. Math: `$$...$$` inline, `$$` on separate lines for display.
   Images: put them in `assets/posts/<short-title>/` and use
   `{% include figure.html src="/assets/posts/<short-title>/fig.png" caption="..." %}`.
4. Push. The post is live in about a minute.

Drafts go to `_drafts/` (no date in the file name); they are never published.

## Interactive posts

A post with figures that are drawn in the browser is an HTML file with `layout: interactive`
(`_posts/2026-12-10-diffusion-and-optimization.html`). The site gives it the header, the footer and a wider glass;
everything else is the post's own:

| what | where |
|---|---|
| text | the post file itself (HTML). Numbers are not typed: `<x-n k="...">` takes its value from the data file when the page opens |
| stylesheets | listed in the front matter under `styles`; the post's own is `assets/posts/<short-title>/post.css` |
| data behind every number and figure | `assets/posts/<short-title>/data/bundle.js` |
| figures and filled-in sentences | `assets/posts/<short-title>/js/article.js` (charts: `js/charts.js`) |
| pictures | `assets/posts/<short-title>/img/` |

## Edit the About page

| what | where |
|---|---|
| name, role, links, email, portrait, CV path | `_config.yml` → `author` |
| Bio text, research interests | `about.md` |
| updates | `_data/news.yml` |
| publications | `_data/publications.yml` |
| projects | `_data/projects.yml` |
| portrait | `assets/img/profile.jpg` (square); hidden if the file is missing |
| CV | `assets/cv.pdf`; the CV link appears only when the file exists |

The home page is the list of posts; it needs no editing.

## Preview locally

Requires Ruby ≥ 3.0.

```sh
bundle install
bundle exec jekyll serve --livereload --drafts
```

## Notes

- KaTeX is served from this repo; the site loads nothing from third-party servers.
- Logo and browser icons: `assets/img/logo.png`, `favicon.ico`, `assets/img/favicon-32.png`, `assets/img/icon-192.png`, `assets/img/apple-touch-icon.png`.
- Post URLs: `/YYYY/short-title/`.
- Page background: `assets/img/bg-2400.jpg` and `bg-1280.jpg` (phones), exported without EXIF/GPS. To change it, replace both files.
- Font: Nunito Sans, self-hosted in `assets/fonts/` (Latin + Cyrillic), so the site looks the same on every system.
