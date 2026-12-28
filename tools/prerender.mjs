#!/usr/bin/env node
/* ============================================================
   يولّد المحتوى الثابت لملف index.html + sitemap.xml
   من assets/content.js، عشان محركات البحث تلاقي النص في HTML
   نفسه من غير ما تشغّل JavaScript.

   الاستخدام بعد أي تعديل في المحتوى:
       node tools/prerender.mjs
   ============================================================ */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://mohammad-samir-mesbah.github.io/";

/* ------------------------------------------------ تحميل المحتوى */
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(readFileSync(resolve(ROOT, "assets/content.js"), "utf8"), sandbox, {
  filename: "assets/content.js"
});
const C = sandbox.window.SITE_CONTENT;
if (!C) throw new Error("SITE_CONTENT مش موجود في assets/content.js");

/* ------------------------------------------------------ أدوات */
const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function safeUrl(url) {
  if (!url) return "";
  const u = String(url).trim();
  if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(u)) return u;
  if (/^[a-z0-9._\/-]+$/i.test(u) && u.indexOf("..") === -1) return u;
  return "";
}

const abs = (u) => (safeUrl(u) ? new URL(safeUrl(u), SITE).href : "");

const AR_MONTHS = {
  "يناير": 1, "فبراير": 2, "مارس": 3, "أبريل": 4, "ابريل": 4, "مايو": 5, "يونيو": 6,
  "يوليو": 7, "أغسطس": 8, "اغسطس": 8, "سبتمبر": 9, "أكتوبر": 10, "اكتوبر": 10,
  "نوفمبر": 11, "ديسمبر": 12
};

/* "ديسمبر 2015" -> "2015-12"؛ لو مفيش شهر معروف نرجّع السنة بس */
function isoDate(text) {
  const s = String(text || "");
  const year = /(19|20)\d{2}/.exec(s);
  if (!year) return null;
  const month = Object.keys(AR_MONTHS).find((m) => s.indexOf(m) !== -1);
  return month ? year[0] + "-" + String(AR_MONTHS[month]).padStart(2, "0") : year[0];
}

/* "4 يناير 2022" أو "٤ ديسمبر ٢٠١٢" أو "١–٢ يونيو ٢٠١١" -> "YYYY-MM-DD" */
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const toLatinDigits = (s) =>
  String(s || "").replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));

function isoDay(text) {
  const s = toLatinDigits(text);
  const year = /(19|20)\d{2}/.exec(s);
  const day = /(\d{1,2})/.exec(s);
  const month = Object.keys(AR_MONTHS).find((m) => s.indexOf(m) !== -1);
  if (!year || !day || !month) return null;
  return year[0] + "-" + String(AR_MONTHS[month]).padStart(2, "0") + "-" + String(day[1]).padStart(2, "0");
}

/* "YYYY-MM-DD" -> "Tue, 16 Dec 2026 00:00:00 +0200" (التاريخ يوم كامل، فالساعة منتصف ليل القاهرة) */
const RFC_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const RFC_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function rfc822(day) {
  if (!day) return "";
  const [y, m, d] = day.split("-").map(Number);
  const wd = RFC_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd}, ${String(d).padStart(2, "0")} ${RFC_MONTHS[m - 1]} ${y} 00:00:00 +0200`;
}

/* ---------------------------------------------------- الأقسام */
const meta = C.meta || {};
const about = C.about || {};

const aboutHtml = (about.paragraphs || [])
  .filter((p) => p && p.trim())
  .map((p) => `<p>${esc(p)}</p>`)
  .join("\n          ");

const factsHtml = (about.facts || [])
  .filter((f) => f && (f.label || f.value))
  .map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`)
  .join("\n          ");

const books = (C.books || []).filter((b) => b && b.title);
const worksHtml = books
  .map((b) => {
    const coverSrc = safeUrl(b.cover);
    const cover = coverSrc
      ? `<div class="book-cover book-cover--photo"><img class="cover-img" src="${esc(
          coverSrc
        )}" alt="${esc(b.coverAlt || "غلاف " + b.title)}" loading="lazy" decoding="async" width="600" height="804"></div>`
      : `<div class="book-cover" aria-hidden="true"><span class="cover-title">${esc(
          b.title
        )}</span><span class="cover-pub">${esc(b.publisher || "")}</span></div>`;
    const metaLine = [b.publisher, b.date].filter(Boolean).join(" · ");
    const links = [];
    const download = safeUrl(b.downloadUrl);
    if (download) links.push({ href: download, label: b.downloadLabel || "تحميل الكتاب", download: true });
    const url = safeUrl(b.url);
    if (url) links.push({ href: url, label: b.urlLabel || "تفاصيل الكتاب" });
    const buy = safeUrl(b.buyUrl);
    if (buy) links.push({ href: buy, label: b.buyLabel || "للشراء" });
    const linksHtml = links.length
      ? `<div class="book-links">${links
          .map(
            (l) =>
              l.download
                ? `<a class="btn btn-primary" href="${esc(l.href)}" target="_blank" rel="noopener"><span aria-hidden="true">⤓</span>${esc(l.label)}</a>`
                : `<a class="book-link" href="${esc(l.href)}" target="_blank" rel="noopener">${esc(
                    l.label
                  )}<span aria-hidden="true">↗</span></a>`
          )
          .join("")}</div>`
      : "";
    const desc = b.description ? `<p class="book-desc">${esc(b.description)}</p>` : "";
    return `        <article class="book">
          ${cover}
          <div class="book-body">
            <h3>${esc(b.title)}</h3>
            <p class="book-meta">${esc(metaLine)}</p>
            ${desc}
            ${linksHtml}
          </div>
        </article>`;
  })
  .join("\n");

const articles = (C.articles || []).filter((a) => a && a.title);

/* القصائد المنشورة على الموقع (assets/poems.js) */
const poemsSandbox = { window: {} };
vm.createContext(poemsSandbox);
vm.runInContext(readFileSync(resolve(ROOT, "assets/poems.js"), "utf8"), poemsSandbox, {
  filename: "assets/poems.js"
});
const poems = (poemsSandbox.window.SITE_POEMS || []).filter((p) => p && p.title && p.slug);

/* المقالات الكاملة المنشورة على الموقع (assets/articles.js) */
const articlesSandbox = { window: {} };
vm.createContext(articlesSandbox);
vm.runInContext(readFileSync(resolve(ROOT, "assets/articles.js"), "utf8"), articlesSandbox, {
  filename: "assets/articles.js"
});
const siteArticles = (articlesSandbox.window.SITE_ARTICLES || []).filter(
  (a) => a && a.title && a.slug
);
const articlesHtml = articles
  .map((a) => {
    const url = safeUrl(a.url);
    const title = url
      ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(a.title)}</a>`
      : `<span>${esc(a.title)}</span>`;
    const metaBits = [
      a.outlet ? `<span class="card-outlet">${esc(a.outlet)}</span>` : "",
      a.date ? `<span>${esc(a.date)}</span>` : ""
    ]
      .filter(Boolean)
      .join("");
    const excerpt = a.excerpt ? `<p class="card-excerpt">${esc(a.excerpt)}</p>` : "";
    return `        <article class="card">
          <div class="card-meta">${metaBits}</div>
          <h3 class="card-title">${title}</h3>
          ${excerpt}
          <span class="card-more">اقرأ المقال<span aria-hidden="true">←</span></span>
        </article>`;
  })
  .join("\n");

const links = (C.links || []).filter((l) => l && l.label && safeUrl(l.url));
const socialHtml = links
  .map(
    (l) =>
      `<li><a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`
  )
  .join("\n          ");
const footerHtml = links
  .map(
    (l) => `<a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.label)}</a>`
  )
  .join("\n      ");

/* --------------------------------------------- البيانات المنظمة */
const personId = SITE + "#person";
const siteId = SITE + "#website";
const pageId = SITE + "#webpage";

const graph = [
  {
    "@type": "WebSite",
    "@id": siteId,
    url: SITE,
    name: meta.name || "محمد سمير مصباح",
    inLanguage: "ar",
    publisher: { "@id": personId }
  },
  {
    "@type": "WebPage",
    "@id": pageId,
    url: SITE,
    name: "محمد سمير مصباح — شاعر عامية وصحفي ثقافي",
    isPartOf: { "@id": siteId },
    inLanguage: "ar",
    about: { "@id": personId },
    primaryImageOfPage: { "@type": "ImageObject", url: abs("assets/img/portrait.jpg") }
  },
  {
    "@type": "Person",
    "@id": personId,
    name: meta.name || "محمد سمير مصباح",
    alternateName: "Mohamed Samir Mesbah",
    url: SITE,
    image: abs("assets/img/portrait-square.jpg"),
    jobTitle: "مدير مشاريع بيانات الذكاء الاصطناعي",
    description: (meta.role ? meta.role + ". " : "") + (meta.tagline || ""),
    email: "mailto:" + (meta.email || ""),
    knowsLanguage: ["ar", "en"],
    nationality: { "@type": "Country", name: "مصر" },
    address: { "@type": "PostalAddress", addressLocality: "القاهرة", addressCountry: "EG" },
    alumniOf: { "@type": "CollegeOrUniversity", name: "جامعة المنصورة" },
    worksFor: { "@type": "Organization", name: "CNTXT AI" },
    sameAs: (C.links || []).map((l) => safeUrl(l.url)).filter((u) => /^https?:/.test(u))
  }
];

books.forEach((b, i) => {
  const node = {
    "@type": "Book",
    "@id": SITE + "#book-" + (i + 1),
    name: b.title,
    author: { "@id": personId },
    inLanguage: "ar",
    description: b.description || "",
    url: safeUrl(b.url) || SITE + "#works"
  };
  if (b.publisher) node.publisher = { "@type": "Organization", name: b.publisher };
  const iso = isoDate(b.date);
  if (iso) node.datePublished = iso;
  const pages = /(\d+)\s*صفحة/.exec(b.date || "");
  if (pages) node.numberOfPages = Number(pages[1]);
  if (b.cover) node.image = abs(b.cover);
  if (safeUrl(b.url) && /^https?:/.test(safeUrl(b.url))) node.sameAs = safeUrl(b.url);
  graph.push(node);
});

if (articles.length) {
  graph.push({
    "@type": "ItemList",
    "@id": SITE + "#articles",
    name: "روابط المقالات",
    numberOfItems: articles.length,
    itemListElement: articles.map((a, i) => {
      const item = {
        "@type": "Article",
        headline: a.title,
        url: safeUrl(a.url),
        inLanguage: "ar",
        author: { "@id": personId }
      };
      const day = isoDay(a.date);
      if (day) item.datePublished = day;
      if (a.excerpt) item.description = a.excerpt;
      if (a.outlet) item.publisher = { "@type": "Organization", name: a.outlet };
      return { "@type": "ListItem", position: i + 1, item };
    })
  });
}

const jsonld = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2);

/* ------------------------------------------- ملء المناطق في HTML */
let html = readFileSync(resolve(ROOT, "index.html"), "utf8");

function fill(name, content) {
  const re = new RegExp(
    "(<!--prerender:" + name + "-->)[\\s\\S]*?(<!--/prerender:" + name + "-->)"
  );
  if (!re.test(html)) throw new Error("علامة ناقصة في index.html: prerender:" + name);
  html = html.replace(re, (m, open, close) => open + content + close);
}

fill("eyebrow", esc(meta.eyebrow || ""));
fill("role", esc(meta.role || ""));
fill("tagline", esc(meta.tagline || ""));
fill("about", aboutHtml);
fill("facts", factsHtml);
fill("works", worksHtml);
fill("articles", articlesHtml);
fill("social", socialHtml);
fill("footer", footerHtml);
fill(
  "mail",
  `<a id="mailLink" href="mailto:${esc(meta.email || "")}">${esc(meta.email || "")}</a>`
);
fill("jsonld", `<script type="application/ld+json">\n${jsonld}\n</script>`);

/* ------------------------------------- صفحات المقالات الثابتة (لكل مقال صفحة) */
const NAME = meta.name || "محمد سمير مصباح";

const articleBlocks = (body) =>
  String(body || "")
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);

const SENTENCE_END = /[.،؛:؟!»"]/;

/* نص المقال زي ما هو: كل فقرة <p>، والعناوين الفرعية القصيرة <h2>،
   وسطر النشر «نُشر في …» بشكل ملاحظة. مفيش أي تغيير في الكلمات. */
function articleBodyHtml(body) {
  return articleBlocks(body)
    .map((p) => {
      const html = esc(p).replace(/\n/g, "<br>");
      if (/^نُشر في/.test(p)) return `<p class="a-note">${html}</p>`;
      if (p.length <= 45 && !SENTENCE_END.test(p)) return `<h2 class="a-sub">${html}</h2>`;
      return `<p>${html}</p>`;
    })
    .join("\n          ");
}

function articleExcerpt(a) {
  const first = articleBlocks(a.body)[0] || a.title;
  const s = first.replace(/\s+/g, " ").trim();
  return s.length > 155 ? s.slice(0, 155).replace(/\s+\S*$/, "") + "…" : s;
}

const articleListHtml = siteArticles
  .map((a) => {
    const series = a.series ? `<span class="a-series">${esc(a.series)}</span>` : "";
    const date = a.date ? `<span class="a-date">${esc(a.date)}</span>` : "";
    return `        <li data-slug="${esc(a.slug)}" data-title="${esc(
      a.title
    )}"><a href="articles/${encodeURIComponent(a.slug)}.html"><span class="a-title">${series}${esc(
      a.title
    )}</span>${date}</a></li>`;
  })
  .join("\n");

const ARTICLE_HEADER = `  <header class="site-header" id="top">
    <div class="wrap header-inner">
      <a class="brand" href="../index.html">${esc(NAME)}</a>
      <button class="nav-toggle" id="navToggle" aria-expanded="false" aria-controls="siteNav" aria-label="القائمة">
        <span></span><span></span><span></span>
      </button>
      <nav class="site-nav" id="siteNav" aria-label="التنقل الرئيسي">
        <a href="../index.html">الرئيسية</a>
        <a href="../index.html#about">عن الكاتب</a>
        <a href="../index.html#works">الإصدارات</a>
        <a href="../poems.html">قصائد</a>
        <a href="../articles.html" aria-current="page">اقرأ المقالات</a>
        <a href="../index.html#articles">روابط المقالات</a>
        <a href="../index.html#contact">تواصل</a>
      </nav>
    </div>
  </header>`;

const ARTICLE_FOOTER = `  <footer class="site-footer">
    <div class="wrap footer-inner">
      <p class="copyright">© <span id="year">2026</span> ${esc(NAME)}. جميع الحقوق محفوظة.</p>
      <p class="footer-links">
        <a href="https://soundcloud.com/mohamed-samir-7/sets/mopqysjwh3vt" target="_blank" rel="noopener">ساوند كلاود</a>
        <a href="https://www.goodreads.com/mohamedsamir" target="_blank" rel="noopener">جودريدز</a>
        <a href="https://www.linkedin.com/in/mohamed-samir-pm/" target="_blank" rel="noopener">لينكد إن</a>
        <a href="https://x.com/M_SamirMosbah" target="_blank" rel="noopener">إكس</a>
        <a href="https://www.youtube.com/@mohamed3samir" target="_blank" rel="noopener">يوتيوب</a>
      </p>
    </div>
  </footer>`;

const ARTICLE_STYLE = `  .article-page{padding-block:48px 80px}
  .article-page .back{display:inline-block;margin-bottom:22px;color:var(--terra);text-decoration:none;font-size:.95rem}
  .article-page h1{font-size:clamp(1.6rem,4vw,2.4rem);margin:0 0 8px;line-height:1.45}
  .article-page .a-series{color:var(--terra);font-size:.95rem;margin:0 0 8px}
  .article-page .a-date{color:var(--muted);font-size:.95rem;margin:0 0 30px}
  .article-figure{max-width:38rem;margin:0 0 34px}
  .article-figure img{display:block;width:100%;max-width:100%;height:auto}
  .article-text{max-width:38rem;line-height:2.05;font-size:1.08rem;color:var(--ink-soft)}
  .article-text p{margin:0 0 1.15em}
  .article-text .a-sub{font-size:1.22rem;color:var(--ink);margin:1.9em 0 .7em;line-height:1.6}
  .article-text .a-note{color:var(--muted);font-size:.92rem;margin:1.8em 0 0}
  .article-sign{max-width:38rem;margin:34px 0 0;padding-top:18px;border-top:1px solid var(--line);font-weight:700;color:var(--ink)}`;

function articlePage(a) {
  const day = isoDay(a.date);
  const url = SITE + "articles/" + encodeURIComponent(a.slug) + ".html";
  const desc = articleExcerpt(a);
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    inLanguage: "ar",
    url: url,
    mainEntityOfPage: url,
    author: { "@type": "Person", name: NAME, url: SITE },
    publisher: { "@type": "Person", name: NAME, url: SITE }
  };
  if (day) ld.datePublished = day;
  if (a.series) ld.isPartOf = { "@type": "CreativeWorkSeries", name: a.series };
  if (safeUrl(a.image)) ld.image = abs(a.image);
  const ogDate = day ? `\n<meta property="article:published_time" content="${day}">` : "";
  const ogImage = safeUrl(a.image)
    ? `\n<meta property="og:image" content="${esc(abs(a.image))}">\n<meta property="og:image:alt" content="${esc(a.imageAlt || a.title)}">`
    : "";
  const series = a.series ? `\n        <p class="a-series">${esc(a.series)}</p>` : "";
  /* صورة المقال: عرضها الطبيعي بحد أقصى (imageMax)، من غير تمديد ولا قص */
  const figMax = Number(a.imageMax) > 0 ? ` style="max-width:${Math.round(Number(a.imageMax))}px"` : "";
  const figDims =
    Number(a.imageW) > 0 && Number(a.imageH) > 0
      ? ` width="${Math.round(Number(a.imageW))}" height="${Math.round(Number(a.imageH))}"`
      : "";
  const figure = safeUrl(a.image)
    ? `<figure class="article-figure"${figMax}>
        <img src="../${esc(safeUrl(a.image))}" alt="${esc(a.imageAlt || a.title)}"${figDims} decoding="async">
      </figure>`
    : "";
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-VKTZ52ZCX4"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-VKTZ52ZCX4');
</script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a.title)} — ${esc(NAME)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<meta property="og:type" content="article">
<meta property="og:locale" content="ar_EG">
<meta property="og:title" content="${esc(a.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">${ogDate}${ogImage}
<link rel="canonical" href="${esc(url)}">
<link rel="stylesheet" href="../assets/fonts/fonts.css">
<link rel="stylesheet" href="../assets/css/styles.css">
<style>
${ARTICLE_STYLE}
</style>
<script type="application/ld+json">
${JSON.stringify(ld, null, 2)}
</script>
</head>
<body>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
${ARTICLE_HEADER}

<main id="main" class="section">
  <div class="wrap article-page">
    <a class="back" href="../articles.html">→ كل المقالات</a>
    <article>
      <h1>${esc(a.title)}</h1>${series}
      ${a.date ? `<p class="a-date">${esc(a.date)}</p>` : ""}
      ${figure}
      <div class="article-text">
          ${articleBodyHtml(a.body)}
      </div>
      <p class="article-sign">${esc(NAME)}</p>
    </article>
  </div>
</main>

${ARTICLE_FOOTER}

<script>
(function(){
  document.getElementById('year').textContent = new Date().getFullYear();
  var toggle = document.getElementById('navToggle');
  var nav = document.getElementById('siteNav');
  if (toggle && nav){
    toggle.addEventListener('click', function(){
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.addEventListener('click', function(ev){
      if (ev.target.tagName === 'A'){
        nav.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }
})();
</script>
</body>
</html>
`;
}

/* articles.html: قايمة المقالات ثابتة في HTML */
let articlesHtmlFile = readFileSync(resolve(ROOT, "articles.html"), "utf8");
{
  const re = /(<!--prerender:article-list-->)[\s\S]*?(<!--\/prerender:article-list-->)/;
  if (!re.test(articlesHtmlFile)) throw new Error("علامة ناقصة في articles.html: prerender:article-list");
  articlesHtmlFile = articlesHtmlFile.replace(
    re,
    (m, open, close) => open + (siteArticles.length ? "\n" + articleListHtml + "\n      " : "") + close
  );
  writeFileSync(resolve(ROOT, "articles.html"), articlesHtmlFile, "utf8");
  mkdirSync(resolve(ROOT, "articles"), { recursive: true });
  siteArticles.forEach((a) => {
    writeFileSync(resolve(ROOT, "articles", a.slug + ".html"), articlePage(a), "utf8");
  });
}


/* ------------------------------------------------- sitemap.xml */
const today = new Date().toISOString().slice(0, 10);
const images = [
  ["assets/img/portrait.jpg", "صورة محمد سمير مصباح"],
  ["assets/img/hashashat-alwai-cover.jpg", books[1] ? books[1].coverAlt || "" : ""]
]
  .map(
    ([src, caption]) =>
      `    <image:image>\n      <image:loc>${abs(src)}</image:loc>\n` +
      (caption ? `      <image:caption>${esc(caption)}</image:caption>\n` : "") +
      `    </image:image>`
  )
  .join("\n");

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${SITE}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
${images}
  </url>
  <url>
    <loc>${SITE}poems.html</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${SITE}articles.html</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
${siteArticles
  .map(
    (a) => `  <url>
    <loc>${SITE}articles/${encodeURIComponent(a.slug)}.html</loc>
    <lastmod>${isoDay(a.date) || today}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.7</priority>
  </url>`
  )
  .join("\n")}
  <url>
    <loc>${SITE}feed.xml</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.5</priority>
  </url>
</urlset>
`;

/* -------------------------------------------------------- feed.xml */
const feedEntries = [];

articles.forEach((a) => {
  const link = safeUrl(a.url);
  if (!/^https?:/i.test(link)) return;
  feedEntries.push({
    title: a.title,
    link,
    day: isoDay(a.date),
    category: a.outlet || "",
    description: a.excerpt || ""
  });
});

poems.forEach((p) => {
  const body = String(p.body || "").replace(/\s+/g, " ").trim();
  feedEntries.push({
    title: p.title,
    link: SITE + "poems.html#" + encodeURIComponent(p.slug),
    day: isoDay(p.date),
    category: "شعر",
    description: body.length > 240 ? body.slice(0, 240).trim() + "…" : body
  });
});

siteArticles.forEach((a) => {
  const body = String(a.body || "").replace(/\s+/g, " ").trim();
  feedEntries.push({
    title: a.title,
    link: SITE + "articles/" + encodeURIComponent(a.slug) + ".html",
    day: isoDay(a.date),
    category: "مقالات",
    description: body.length > 240 ? body.slice(0, 240).trim() + "…" : body
  });
});

feedEntries.sort((a, b) => String(b.day || "").localeCompare(String(a.day || "")));

const feedItemsXml = feedEntries
  .map((e) => {
    const parts = [
      `      <title>${esc(e.title)}</title>`,
      `      <link>${esc(e.link)}</link>`,
      `      <guid isPermaLink="true">${esc(e.link)}</guid>`
    ];
    if (e.day) parts.push(`      <pubDate>${rfc822(e.day)}</pubDate>`);
    if (e.category) parts.push(`      <category>${esc(e.category)}</category>`);
    if (e.description) parts.push(`      <description>${esc(e.description)}</description>`);
    return `    <item>\n${parts.join("\n")}\n    </item>`;
  })
  .join("\n");


const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc((meta.name || "محمد سمير مصباح") + " — مقالات وقصائد")}</title>
    <link>${SITE}</link>
    <atom:link href="${SITE}feed.xml" rel="self" type="application/rss+xml" />
    <description>${esc("مقالات وقصائد " + (meta.name || "محمد سمير مصباح") + " المنشورة.")}</description>
    <language>ar-eg</language>
    <lastBuildDate>${rfc822(today)}</lastBuildDate>
${feedItemsXml}
  </channel>
</rss>
`;

writeFileSync(resolve(ROOT, "index.html"), html, "utf8");
writeFileSync(resolve(ROOT, "sitemap.xml"), sitemap, "utf8");
writeFileSync(resolve(ROOT, "feed.xml"), feed, "utf8");

console.log(
  `تم: ${books.length} كتاب، ${articles.length} رابط مقال، ${siteArticles.length} مقال على الموقع، ${poems.length} قصيدة، ${links.length} رابط، ${feedEntries.length} عنصر في feed.xml. sitemap lastmod=${today}`
);
