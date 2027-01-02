#!/usr/bin/env node
/* ============================================================
   يولّد المحتوى الثابت لملف index.html + sitemap.xml
   من assets/content.js، عشان محركات البحث تلاقي النص في HTML
   نفسه من غير ما تشغّل JavaScript.

   الاستخدام بعد أي تعديل في المحتوى:
       node tools/prerender.mjs
   ============================================================ */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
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

/* مسار الملف على القرص من رابط داخلي أو مطلق على نفس الموقع */
function localFile(u) {
  const s = String(u || "").split("?")[0].split("#")[0];
  const rel = s.startsWith(SITE) ? s.slice(SITE.length) : s.replace(/^\//, "");
  return resolve(ROOT, rel);
}

/* نسخة أخف بنفس الاسم + لاحقة (مثلًا -400.webp) لو موجودة على القرص */
function sizedVariant(u, suffix, ext) {
  const s = String(u || "").split("?")[0].split("#")[0];
  const m = /^(.*)(\.[a-z0-9]+)$/i.exec(s);
  if (!m) return "";
  const candidate = m[1] + suffix + ext;
  return existsSync(localFile(candidate)) ? candidate : "";
}

/* صورة المشاركة الموحّدة: ختم الموقع على خلفية الموقع */
const SHARE_IMAGE = SITE + "assets/img/og-share.jpg";
const SHARE_IMAGE_ALT = "ختم محمد سمير مصباح على خلفية الموقع";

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
    /* نسخة WebP أخف (عرض ٤٠٠) مع صورة بديلة بنفس المقاس للمتصفحات القديمة */
    const coverWebp = coverSrc ? sizedVariant(coverSrc, "-400", ".webp") : "";
    const coverFallback = coverSrc ? sizedVariant(coverSrc, "-400", ".jpg") : "";
    const coverImgSrc = coverFallback || coverSrc;
    const coverTag = coverWebp
      ? `<picture><source type="image/webp" srcset="${esc(coverWebp)}"><img class="cover-img" src="${esc(
          coverImgSrc
        )}" alt="${esc(b.coverAlt || "غلاف " + b.title)}" loading="lazy" decoding="async" width="400" height="534"></picture>`
      : `<img class="cover-img" src="${esc(
          coverImgSrc
        )}" alt="${esc(b.coverAlt || "غلاف " + b.title)}" loading="lazy" decoding="async" width="400" height="534">`;
    const cover = coverSrc
      ? `<div class="book-cover book-cover--photo">${coverTag}</div>`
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
    /* صفحة الكتاب المستقلة على الموقع: بتتقدم على لينك الشراء */
    const bookPage = safeUrl(b.pageUrl);
    if (bookPage) links.unshift({ href: bookPage, label: b.pageLabel || "صفحة الكتاب", primary: true });
    const linksHtml = links.length
      ? `<div class="book-links">${links
          .map((l) =>
            l.primary
              ? `<a class="btn btn-primary" href="${esc(l.href)}">${esc(l.label)}</a>`
              : l.download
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

/* تسجيلات القصائد على ساوندكلاود (assets/audio.js) — مفتاحها slug القصيدة */
const audioSandbox = { window: {} };
vm.createContext(audioSandbox);
vm.runInContext(readFileSync(resolve(ROOT, "assets/audio.js"), "utf8"), audioSandbox, {
  filename: "assets/audio.js"
});
const audio = audioSandbox.window.SITE_AUDIO || {};
const audioFor = (p) => (p && audio[p.slug] && audio[p.slug].url ? audio[p.slug] : null);

/* تسجيلات تانية لقصائد مالهاش نص على الموقع (assets/audio.js → SITE_AUDIO_EXTRA) */
const audioExtra = (audioSandbox.window.SITE_AUDIO_EXTRA || [])
  .filter((a) => a && a.title && safeUrl(a.url))
  .map((a) => ({ title: a.title, url: a.url, kicker: "تسجيل صوتي" }));

/* التسجيلات اللي ليها قصيدة على الموقع، بترتيب assets/audio.js */
const audioLinked = Object.keys(audio)
  .map((slug) => {
    const a = audio[slug];
    const p = poems.filter((x) => x.slug === slug)[0];
    if (!a || !safeUrl(a.url) || !p) return null;
    return { title: p.title, url: a.url, slug: p.slug, kicker: "قصيدة على الموقع" };
  })
  .filter(Boolean);

/* كارت تسجيل: زر «اسمع» لينك عادي، وassets/audio-player.js بيحوله مشغل مدمج
   عند الضغط بس، فمفيش iframe ولا سكربت من ساوندكلاود قبل كده. */
function audioCardHtml(item, readHref) {
  const url = safeUrl(item.url);
  if (!url) return "";
  const read = readHref
    ? `<a class="audio-read" href="${esc(readHref)}">اقرأ القصيدة <span aria-hidden="true">←</span></a>`
    : "";
  const play = `<a class="audio-play" href="${esc(url)}" target="_blank" rel="noopener" data-sc="${esc(
    url
  )}">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>
              <span>اسمع</span>
            </a>`;
  const actions = [play, read].filter(Boolean).join("\n            ");
  return `        <article class="audio-card">
          <div>
            <p class="audio-card-kicker">${esc(item.kicker || "تسجيل صوتي")}</p>
            <h3 class="audio-card-title">${esc(item.title)}</h3>
          </div>
          <div class="audio-card-actions">
            ${actions}
          </div>
        </article>`;
}

const audioSectionHtml = audioExtra
  .map((it) => audioCardHtml(it, ""))
  .filter(Boolean)
  .join("\n");

/* المقالات الكاملة المنشورة على الموقع (assets/articles.js) */
const articlesSandbox = { window: {} };
vm.createContext(articlesSandbox);
vm.runInContext(readFileSync(resolve(ROOT, "assets/articles.js"), "utf8"), articlesSandbox, {
  filename: "assets/articles.js"
});
const siteArticles = (articlesSandbox.window.SITE_ARTICLES || []).filter(
  (a) => a && a.title && a.slug
);

/* --------------------------------- المقالات القديمة اللي مالها نص كامل على الموقع
   المقالات اللي عندها نص كامل هي siteArticles. باقي روابط المقالات في
   content.js محفوظ منها العنوان والناشر والتاريخ والمقتطف بس، فبيتولد لها
   صفحة بنفس البيانات + لينك المقال الأصلي، من غير أي نص متألف.
   الـslug مربوط بـ«الناشر|التاريخ» عشان يفضل ثابت لو ترتيب المقالات اتغيّر. */
const LEGACY_SLUGS = {
  "المنصة|2022-01-04": "cesare-pavese",
  "صحيفة الخليج|2019-10-26": "botzati-pop-art",
  "صحيفة الخليج|2019-11-23": "nelson-algren",
  "مجلة مصر المحروسة|2019-12-10": "salat-khasa",
  "مدى مصر|2019-11-17": "kids-books-5-aghani",
  "مدى مصر|2019-11-11": "kids-books-4-mickey",
  "مدى مصر|2019-11-03": "kids-books-3-not-all-dreams",
  "مدى مصر|2019-10-27": "kids-books-2-little-prince",
  "مدى مصر|2019-10-13": "kids-books-1-sadeeqi-allah"
};

/* الأيام اللي لها نص كامل على الموقع: أي رابط في content.js بنفس اليوم
   هو نفس المقال، فمش بنولّد له صفحة تانية. */
const fullTextDays = new Set(siteArticles.map((a) => isoDay(a.date)).filter(Boolean));

const legacyArticles = articles
  .map((a) => {
    const day = isoDay(a.date);
    if (day && fullTextDays.has(day)) return null;
    const slug = LEGACY_SLUGS[(a.outlet || "") + "|" + (day || "")] || (day ? "article-" + day : null);
    if (!slug) return null;
    return {
      kind: "legacy",
      slug,
      title: a.title,
      date: a.date || "",
      outlet: a.outlet || "",
      url: safeUrl(a.url),
      excerpt: a.excerpt || "",
      day: day || ""
    };
  })
  .filter(Boolean);

/* كل المقالات اللي لها صفحة على الموقع: النص الكامل الأول، وبعده القديمة،
   مرتبة من الأحدث للأقدم. */
const allArticles = [
  ...siteArticles.map((a) => ({ ...a, kind: "full", day: isoDay(a.date) || "" })),
  ...legacyArticles
].sort((a, b) => String(b.day || "").localeCompare(String(a.day || "")));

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

/* فهرس القصائد للرئيسية (قصيدة عشوائية / قصيدة اليوم) — بيانات بس، من غير تحميل poems.js */
fill("poem-index",
  `<script type="application/json" id="poemIndex">${JSON.stringify(
    poems.map((p) => ({ s: p.slug, t: p.title }))
  )}</script>`
);
fill("audio", audioSectionHtml);

/* ------------------------------------- صفحات المقالات الثابتة (لكل مقال صفحة) */
const NAME = meta.name || "محمد سمير مصباح";
/* ============================================================
   نصوص العناوين والأوصاف لكل صفحة (خطة SEO، ديسمبر ٢٠٢٦)
   مفتاحها slug الصفحة. لو مفيش مدخل، الكود بيرجع للوصف الافتراضي.
   ============================================================ */
const SEO_META = {
  "el-hozn": {
    "title": "«الحزن» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "الحزن في القصيدة مجرم بيدبح الحُب قصادك، وبيخبّي نفسه في الدموع ويقنعك إنه تراب طرف عينك، لحد ما تقرر تقتله بالشمس."
  },
  "allah-yesamhak-ya-damir": {
    "title": "«الله يسامحك يا ضمير» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "القصيدة عقد بين الشاعر وضميره: شرط جزائي كبير، وناس خلاص نسيوك، وسؤال مش لاقي إجابة: لسه معاك ليه؟"
  },
  "faragh": {
    "title": "«فراغ» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "راجل بيكتشف إنه بقى مجرد فراغ في حياة واحدة قررت ترتبط بغيره. قصيدة عن الحب من طرف واحد، من ديوان «من أسباب البكا». النص كامل واسمعها بصوته."
  },
  "men-asbab-el-boka": {
    "title": "«من أسباب البكا» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة بتبدأ من صوت تليفون واحد بيفضل مختلف عن كل الأصوات، وعن اللي بيفضل معلق في ودانك بعد ما الحكاية تخلص. النص كامل واسمعها بصوت الشاعر."
  },
  "ezaz": {
    "title": "«إزاز» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن اللي بيفضل يفتح الباب المقفول ويعيد الاتصال برقم مش بيرد. من ديوان «من أسباب البكا»، النص كامل واسمعها بصوت محمد سمير مصباح."
  },
  "el-shok-beyegrah": {
    "title": "«الشوك بيجرح إيدي بس» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن اللي بيكشط جرحه الناشف كل ما يشتكي، وعن الشوك اللي بيجرح إيد صاحبه. من ديوان «من أسباب البكا»، النص كامل واسمعها بصوته."
  },
  "nostalgia": {
    "title": "«نوستالجيا» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن طيارة بلاستيك واقفة على السلك، وطفل لسه واقف بيعيط عليها. من ديوان «من أسباب البكا»، النص كامل واسمعها بصوت الشاعر."
  },
  "el-donia": {
    "title": "«الدنيا» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن الدنيا اللي بتضيق لحد ما تخنق، وبتوسع تاني من غير مقدمات. من ديوان «من أسباب البكا»، النص كامل واسمعها بصوت محمد سمير مصباح."
  },
  "3an-el-ghorba": {
    "title": "«عن الغربة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن اللي مستني حد مسافر، وعن الوعد اللي بيعقده لوحده. من ديوان «من أسباب البكا» لمحمد سمير مصباح، النص كامل."
  },
  "3oshsha2-el-lashei2": {
    "title": "«عشاق اللاشيء» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة بتخاطب اللي بيحبوا اللاشيء: مفيش حاجة بتفضل من حاجة، والباقي معاك قلبك بس. من ديوان «من أسباب البكا»."
  },
  "ahwa-wel3ba": {
    "title": "«قهوة ولعبة واستاتس» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن القرب اللي بينسّيك احتمال البعد: قهوة ولعبة واستاتس، ووعد إن النهارده فرصة. من ديوان «من أسباب البكا»."
  },
  "akher-domou3": {
    "title": "«آخر دموع للكلام» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة على شكل حوار: حد بيقول «ولا يهمك هستحمل غيابك»، والتاني بيرد بـ«أنا آسفة». من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "ana-allazi": {
    "title": "«أنا الذي» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "بورتريه لراجل ضيّع عمره في الأوهام وابتسم، وحط قلبه في ققم وسبه. قصيدة من ديوان «من أسباب البكا»، النص كامل."
  },
  "asl-el-anwa3": {
    "title": "«أصل الأنواع» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن غرابة الناس عن بعض، وعن طريقتهم في التعامل اللي بتصعّب إن حد يفهم حد. من ديوان «من أسباب البكا»."
  },
  "balalin": {
    "title": "«بلالين» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "البالونة كمَثَل للحب: كل ما تملاه أكتر، كل ما الهوا يطلع منها. قصيدة من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "bawa2i-hayah": {
    "title": "«بواقي حياة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن اللي بيكفّن كبرياه عشان يعرف يعيش بعد اللي راحوا، ويلملم اللي فاضل. من ديوان «من أسباب البكا»."
  },
  "bel2eisty": {
    "title": "«بلقيستي» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة قصيرة، سطرين بس، عن الحكاية اللي بتبدأ بعد ما اللي سابك يسيبك. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "carbon": {
    "title": "«كربون» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن المواقف اللي بتتكرر زي ورق الكربون: نفس الأشخاص ونفس اللقطة، والدور ثابت عليك. من ديوان «من أسباب البكا»."
  },
  "egaba": {
    "title": "«إجابة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن الغرقان اللي بيدور على نجاة في قشاية، وعن الهروب من المجهول. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "el-3adouda": {
    "title": "«العدودة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "شاعر كئيب بيحاول يكتب عن الفرحة، ويسمّي النص «العدودة» على اسم أغاني الحداد. قصيدة عن السخرية من محاولة الفرح، من «من أسباب البكا»."
  },
  "el-dars-ebtada": {
    "title": "«الدرس ابتدا قيدوا الفوانيس» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة بتتحول لدرس: «اكتب» و«عن إيه؟» و«عن دم عيال متجوزة أرض». من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "el-forsa-bettetweled": {
    "title": "«الفرصة بتتولد ف الضلمة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن الفرح اللي بيقف في يوم حداد على حزن بيموت، وعن الفرصة اللي بتتولد من الخسارة. من ديوان «من أسباب البكا»."
  },
  "el-wahy": {
    "title": "«الوحي» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة قصيرة، سطرين، عن الوحي والشعر: الوحي مش بينزل على الشعرا. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "fatafit": {
    "title": "«فتافيت» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن الفتافيت الصغيرة اللي بنقيس بيها الناس: الألوان والأحجام والبشرة، وفي الآخر كلنا حبة رمل. من ديوان «من أسباب البكا»."
  },
  "fel-share3": {
    "title": "«ف الشارع» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن اللي قافل على نفسه في الشارع: مش عايز يفضفض ولا حد يبصله. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "hayah-bet2af": {
    "title": "«حياة بتقف ع الموت» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن راجل قاعد في قميص بدلة بيترزّر ومش حاسس بالخنقة، وحياة واقفة على الموت. من ديوان «من أسباب البكا»."
  },
  "helm-ba3d-el-mout": {
    "title": "«حلم بعد الموت» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن حلم بعد الموت: تراتيل ألم بتعمل مراسم لحياة جديدة. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "heyya-heyya": {
    "title": "«هيَّ هيَّ» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن صبح عادي مش جميل، وورد هادي مش خرافي، وناس عادية ومش عادية في نفس الوقت. من ديوان «من أسباب البكا»."
  },
  "kalam-3oyoun": {
    "title": "«كلام عيون» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن أول مرة تقرا كلام في عين حد، ومكان جديد خلّى الكلام ممكن. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "lessa-bentensa": {
    "title": "«لسه بنتنسى» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن اتنين لسه بيتنسوا بعض ما بين سطور مترصصة: هو الحروف وهي النقط. من ديوان «من أسباب البكا»."
  },
  "mahaddesh-ma3aya": {
    "title": "«محدش معايا» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن الوحدة في نفس البلوك: محدش بيسمع، ومحدش هيفضل معاك في ترابك. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "mi3ad-mota2akher": {
    "title": "«ميعاد متأخر للخوف» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن ميعاد متأخر للخوف: انعكاس النور على اللي ماشي وهو بيلم نفسه في الطريق. من ديوان «من أسباب البكا»."
  },
  "mohawalat-lel-hayah": {
    "title": "«محاولات للحياة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن المحاولات اللي بتتقلب على صاحبها: تبتسم فتبكي، وتحاول تعرف نفسك فتتوه. من ديوان «من أسباب البكا»."
  },
  "nos-hobb": {
    "title": "«نُص حُب» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن الحب الناقص: نص كلمة ونص إحساس، وحالة رافضة تكمل أركان الحب. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "rubbama": {
    "title": "«رُبما» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة على إيقاع «ربما»: تنسى وعودك وتحتاجها، وتعشق وجود حد وانت عارف إنه مش هيفضل. من ديوان «من أسباب البكا»."
  },
  "setta-kilo": {
    "title": "«٦ كيلو ف مفيش» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة مقسومة كيلوات: ستة كيلو في مفيش، ورحلة سؤال عن مكان الدنيا. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "share3": {
    "title": "«شارع» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة على شكل حوار في شارع: رايح وجاي، وحباك وطيب، وتايهين وخايفين. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "sheikhokha": {
    "title": "«شيخوخة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن الشيخوخة بغناية: ترابتاتيت ترابتاتوت، والشاعر شايب من دلوقتي. من ديوان «من أسباب البكا»."
  },
  "shozozefrinia": {
    "title": "«شذوذفرينيا» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة طويلة في مقاطع، بصوت داخلي بيطلب إذن إنه يخش. من ديوان «من أسباب البكا» لمحمد سمير مصباح، النص كامل."
  },
  "sisyf": {
    "title": "«سيزيف» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "سيزيف في نسخة مصرية: ممنوع من الموت والحياة، وبيعيد دوره وهو عارف، وجواه أمل. من ديوان «من أسباب البكا»."
  },
  "toub-baht": {
    "title": "«توب بهت» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن توب قديم مغسول بهت، وحد لقى في توب أيامه كلها انتهت. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "wa2e3": {
    "title": "«واقع» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن النهايات اللي محتاجة بداية، وعمر بيلف في عربية حوداية. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "wahashtini": {
    "title": "«وحشتيني» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة «وحشتيني»: حد بيفتكر اللي راح مع الصلوات وعلى البنشات، وحروف اسمه متعلّمة الهوى. من ديوان «من أسباب البكا»."
  },
  "wedn-otta": {
    "title": "«ودن قطة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة خفيفة عن قلب عامل ودن قطة، شايل مشكلات وزحمة وتعقيدات. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "za22a": {
    "title": "«زقة» — قصيدة عامية لمحمد سمير مصباح",
    "desc": "قصيدة عن زقة على المرجيحة: عايز يتمرجح دلوقتي، ويطلّع المرجيحة لفوق. من ديوان «من أسباب البكا» لمحمد سمير مصباح."
  },
  "cesare-pavese": {
    "title": "«تشيزاري بافيزي: أن تحيا والموت داخلك» — محمد سمير مصباح",
    "desc": "قراءة في حياة وموت تشيزاري بافيزي: أمّه، وحبّه، وسجنه، وكتاباته اللي عاشت بعده، ونهايته في غرفة فندق في تورينو سنة 1950. مقال محمد سمير مصباح على المنصة."
  },
  "botzati-pop-art": {
    "title": "«بوتزاتي.. روائي يعيد تفسير فن البوب» — محمد سمير مصباح",
    "desc": "دينو بوتزاتي، الروائي الإيطالي اللي أعاد تفسير فن البوب: من مقابلة تلفزيونية سنة 1962 لأعماله الفنية وقصيدته المصورة عن أورفي. مقال محمد سمير مصباح على الخليج."
  },
  "nelson-algren": {
    "title": "«نيلسون ألجرين.. الروائي ذو القلب الذهبي» — محمد سمير مصباح",
    "desc": "سيرة نيلسون ألجرين صاحب «الرجل ذو الذراع الذهبية»، والراجل اللي ناس كتير فاكراه طرف تاني في رسايل سيمون دي بوفوار، وليه ساب الكتابة. مقال في صحيفة الخليج."
  },
  "animal-farm": {
    "title": "«مزرعة الحيوان» لأورويل: لا تحلموا بعالم سعيد — محمد سمير مصباح",
    "desc": "قراءة في «مزرعة الحيوان»: ليه الحكايات اللي كنا بنام عليها طلعت سياسة، وليه أورويل ختمها بـ«لا تحلموا بعالم سعيد». الحلقة الأولى من «البطل حيوان»."
  },
  "golden-ass": {
    "title": "«الحمار الذهبي»: اتسعت الرؤية — محمد سمير مصباح",
    "desc": "قراءة في «الحمار الذهبي» لأبوليوس: من محاكمة السحر في صبراتة لحكاية لوكيوس اللي اتسعت رؤيته. الحلقة الثالثة من «البطل حيوان» في مدى مصر."
  },
  "jonathan-livingston": {
    "title": "«النورس جوناثان ليفنجستون».. اللانهائية وما بعدها — محمد سمير مصباح",
    "desc": "حياة جون ليفنجستون الحقيقية اللي ألهمت ريتشارد باخ، ومعنى اللانهائية في رواية «النورس جوناثان ليفنجستون». الحلقة التانية من «البطل حيوان»."
  },
  "kids-books-1-sadeeqi-allah": {
    "title": "كتب للأطفال يقرأها الكبار | 1- «صديقي الله» لزياد رحباني — محمد سمير مصباح",
    "desc": "زياد الرحباني كتب ديوانه الأول وهو عيّل، وبيتكلم فيه مع ربنا كإنه صاحبه: يلعب معاه ويعاتبه ويحاسبه. الحلقة الأولى من سلسلة «كتب للأطفال يقرأها الكبار»."
  },
  "kids-books-2-little-prince": {
    "title": "كتب للأطفال يقرأها الكبار | 2- «الأمير الصغير» — محمد سمير مصباح",
    "desc": "«الأمير الصغير»: طفل طلع من كوكب صغير وساب وراه وردة، وتعلّم من ثعلب إن الحاجة الحقيقية مش باينة للعين. الحلقة التانية من «كتب للأطفال يقرأها الكبار»."
  },
  "kids-books-3-not-all-dreams": {
    "title": "كتب للأطفال يقرأها الكبار | 3- «ليس كل الأحلام قصائد» — محمد سمير مصباح",
    "desc": "ديوان شعر كتبه أطفال في هولندا، ووصل لعبد الرحمن الماجدي هناك فترجمه للعربي. الحلقة التالتة من سلسلة «كتب للأطفال يقرأها الكبار» عن كتب تشدّ الكبار كمان."
  },
  "kids-books-4-mickey": {
    "title": "كتب للأطفال يقرأها الكبار | 4- مجلة ميكي — محمد سمير مصباح",
    "desc": "مجلة ميكي: ليه مدينة البط كانت أول مدرسة قراءة لكتير مننا، وليه العالم لسه بخير فيها، والحنين لعدد قديم. الحلقة الرابعة من «كتب للأطفال يقرأها الكبار»."
  },
  "kids-books-5-aghani": {
    "title": "كتب للأطفال يقرأها الكبار | 5- «أغنيات إلى الأشياء الجميلة» — محمد سمير مصباح",
    "desc": "«أغنيات إلى الأشياء الجميلة»: ديوان المسيري اللي كتبه لطفلته، برسومات صفاء نبعة اللي خدت عنها جائزة التميز في الرسم لأدب الطفل. الحلقة الخامسة والأخيرة."
  },
  "salat-khasa": {
    "title": "«صلاة خاصة» تكشف عورات الماضي والحاضر — محمد سمير مصباح",
    "desc": "قراءة في رواية «صلاة خاصة» لصبحي موسى: تاريخ الكنيسة المصرية وصراعاتها، وقصة حب بعد يناير 2011، ورفض الآخر بسبب الدين أو العرق. مقال في مجلة مصر المحروسة."
  }
};

const articleBlocks = (body) =>
  String(body || "")
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);

const SENTENCE_END = /[.،؛:؟!»"]/;

/* نص المقال زي ما هو: كل فقرة <p>، والعناوين الفرعية القصيرة <h2>،
   وسطر النشر «نُشر في …» بشكل ملاحظة. مفيش أي تغيير في الكلمات. */
function articleBodyHtml(body) {
  const blocks = articleBlocks(body);
  /* لو النص فيه عناوين مكتوبة صراحة بـ«### »، نعتمد عليها هي بس: أي فقرة
     تانية تفضل <p> زي ما هي، والسطور اللي جوه فقرة واحدة (سطر جديد مفرد)
     تفضل <br>. ده اللي بيخلّي أبيات الشعر تنزل سطر ورا سطر من غير ما
     تتحول لعناوين فرعية. */
  const explicit = blocks.some((p) => /^###\s+/.test(p));
  return blocks
    .map((p) => {
      const html = esc(p).replace(/\n/g, "<br>");
      if (/^نُشر في/.test(p)) return `<p class="a-note">${html}</p>`;
      if (explicit) {
        if (/^###\s+/.test(p)) return `<h2 class="a-sub">${esc(p.replace(/^###\s+/, ""))}</h2>`;
        return `<p>${html}</p>`;
      }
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

const articleListHtml = allArticles
  .map((a) => {
    const label = a.series || a.outlet || "";
    const series = label ? `<span class="a-series">${esc(label)}</span>` : "";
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
        <a href="../audio.html">اسمع بصوتي</a>
        <a href="../articles.html" aria-current="page">اقرأ المقالات</a>
        <a href="../index.html#articles">روابط المقالات</a>
        <a href="../index.html#contact">تواصل</a>
      </nav>
    </div>
  </header>`;

const ARTICLE_FOOTER = `  <footer class="site-footer">
    <div class="wrap footer-inner">
      <div class="footer-brand">
        <img class="footer-seal" src="../assets/img/logo-seal-round-400.webp" alt="ختم محمد سمير مصباح" width="64" height="64" loading="lazy" decoding="async">
        <p class="copyright">© <span id="year">2026</span> ${esc(NAME)}. جميع الحقوق محفوظة.</p>
      </div>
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
  .article-sign{max-width:38rem;margin:34px 0 0;padding-top:18px;border-top:1px solid var(--line);font-weight:700;color:var(--ink)}
  .a-lede{max-width:38rem;line-height:2.05;font-size:1.12rem;color:var(--ink-soft);margin:0 0 1.2em}
  .a-orig{max-width:38rem;margin:26px 0 0}
  .a-orig a{display:inline-block;padding:12px 22px;background:var(--terra);color:#fff;text-decoration:none;border-radius:var(--radius);font-weight:700}
  .a-orig a:hover{background:var(--terra-deep)}
  .a-credit{max-width:38rem;margin:34px 0 0;padding-top:18px;border-top:1px solid var(--line);color:var(--muted);font-size:.92rem;line-height:1.9}
  .a-credit a{color:var(--terra);text-decoration:none}
  .a-credit a:hover{text-decoration:underline}
  .a-more-link{max-width:38rem;margin:12px 0 0;font-size:.95rem}
  .a-more-link a{color:var(--terra);font-weight:700;text-decoration:none}
  .a-more-link a:hover{text-decoration:underline}
  .a-nav{max-width:38rem;margin:40px 0 0;padding-top:22px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between;font-size:.98rem}
  .a-nav a{color:var(--terra);text-decoration:none}
  .a-nav .lbl{display:block;color:var(--muted);font-size:.8rem;margin-bottom:2px}
  .a-more{max-width:38rem;margin:44px 0 0}
  .a-more h2{font-size:1.1rem;margin:0 0 12px}
  .a-more ul{list-style:none;padding:0;margin:0}
  .a-more li{padding:10px 0;border-bottom:1px solid var(--line)}
  .a-more a{color:var(--ink);text-decoration:none;font-weight:600}
  .a-more a:hover{color:var(--terra)}
  .a-more .r-date{color:var(--muted);font-size:.82rem;margin-inline-start:8px}`;

function articlePager(idx) {
  const prev = allArticles[idx - 1];
  const next = allArticles[idx + 1];
  const newer = prev
    ? `<a href="${esc(encodeURIComponent(prev.slug))}.html"><span class="lbl">المقال الأحدث</span>${esc(prev.title)}</a>`
    : `<span></span>`;
  const older = next
    ? `<a href="${esc(encodeURIComponent(next.slug))}.html"><span class="lbl">المقال الأقدم</span>${esc(next.title)}</a>`
    : `<span></span>`;
  const others = allArticles.filter((x) => x.slug !== (allArticles[idx] || {}).slug);
  const more = others.length
    ? `<section class="a-more">
        <h2>مقالات تانية</h2>
        <ul>
${others
  .map(
    (x) =>
      `          <li><a href="${esc(encodeURIComponent(x.slug))}.html">${esc(x.title)}</a>${
        x.date ? `<span class="r-date">${esc(x.date)}</span>` : ""
      }</li>`
  )
  .join("\n")}
        </ul>
      </section>`
    : "";
  return `<nav class="a-nav" aria-label="تنقل بين المقالات">
        ${older}
        ${newer}
      </nav>
      ${more}`;
}


/* لينك من المقال لقصيدة قريبة منه في المزاج */
const articlePoemHtml = (a) => {
  const p = poemBySlug(ARTICLE_POEM[a.slug]);
  if (!p) return "";
  return `<p class="a-orig">قصيدة قريبة من المقال: <a href="../poems/${esc(
    encodeURIComponent(p.slug)
  )}.html">«${esc(p.title)}»</a></p>`;
};

function articlePage(a, idx) {
  const day = isoDay(a.date);
  const url = SITE + "articles/" + encodeURIComponent(a.slug) + ".html";
  const seo = SEO_META[a.slug] || {};
  const pageTitle = seo.title || `${a.title} — ${NAME}`;
  const desc = seo.desc || (a.kind === "legacy" ? String(a.excerpt || a.title).trim() : articleExcerpt(a));
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    name: a.title,
    inLanguage: "ar",
    url: url,
    mainEntityOfPage: url,
    author: { "@type": "Person", name: NAME, url: SITE },
    publisher: { "@type": "Person", name: NAME, url: SITE }
  };
  if (day) ld.datePublished = day;
  if (a.series) ld.isPartOf = { "@type": "CreativeWorkSeries", name: a.series };
  if (a.url) ld.isBasedOn = a.url;
  if (safeUrl(a.image)) ld.image = abs(a.image);
  else ld.image = SHARE_IMAGE;
  const crumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "الرئيسية", item: SITE },
      { "@type": "ListItem", position: 2, name: "اقرأ المقالات", item: SITE + "articles.html" },
      { "@type": "ListItem", position: 3, name: a.title, item: url }
    ]
  };
  const ogDate = day ? `\n<meta property="article:published_time" content="${day}">` : "";
  /* صورة المشاركة: صورة المقال لو موجودة، وإلا الصورة الموحّدة (لازم صورة حقيقية بترجع 200) */
  const shareImage = safeUrl(a.image) ? abs(a.image) : SHARE_IMAGE;
  const shareAlt = safeUrl(a.image) ? a.imageAlt || a.title : SHARE_IMAGE_ALT;
  const shareW = safeUrl(a.image) && Number(a.imageW) > 0 ? Math.round(Number(a.imageW)) : 1200;
  const shareH = safeUrl(a.image) && Number(a.imageH) > 0 ? Math.round(Number(a.imageH)) : 630;
  const ogImage = `\n<meta property="og:image" content="${esc(shareImage)}">\n<meta property="og:image:alt" content="${esc(
    shareAlt
  )}">\n<meta property="og:image:width" content="${shareW}">\n<meta property="og:image:height" content="${shareH}">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="${esc(pageTitle)}">\n<meta name="twitter:description" content="${esc(
    desc
  )}">\n<meta name="twitter:image" content="${esc(shareImage)}">\n<meta name="twitter:image:alt" content="${esc(shareAlt)}">`;
  const seriesLabel = a.series || a.outlet || "";
  const series = seriesLabel ? `\n        <p class="a-series">${esc(seriesLabel)}</p>` : "";
  /* سطر المصدر: المقال اتنشر أول مرة في المنشور الأصلي، مع لينك الأصل،
     ولينك لصفحة المقالات. */
  const creditHtml =
    a.kind !== "legacy" && a.outlet
      ? `<p class="a-credit">نُشر هذا المقال أول مرة في ${
          a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.outlet)}</a>` : esc(a.outlet)
        }${a.date ? ` في ${esc(a.date)}` : ""}.</p>
      <p class="a-more-link"><a href="../articles.html">اقرأ المزيد في صفحة المقالات</a></p>`
      : "";
  /* المقالات القديمة مالها نص محفوظ: المقتطف + لينك المقال الأصلي، من غير أي نص متألف */
  const bodyHtml =
    a.kind === "legacy"
      ? `<p class="a-lede">${esc(a.excerpt)}</p>
      ${a.url ? `<p class="a-orig"><a href="${esc(a.url)}" target="_blank" rel="noopener">اقرأ المقال كامل على ${esc(a.outlet || "الموقع الأصلي")} ↗</a></p>` : ""}`
      : `<div class="article-text">
          ${articleBodyHtml(a.body)}
      </div>`;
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
<!-- عدّاد الزوار: GoatCounter، من غير كوكيز ولا تتبع شخصي -->
<script data-goatcounter="https://mohamedsamirmesbah.goatcounter.com/count"
        async src="https://gc.zgo.at/count.js"></script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<meta property="og:type" content="article">
<meta property="og:locale" content="ar_EG">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">${ogDate}${ogImage}
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="../favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="../assets/img/icon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="../assets/img/icon-192.png">
<link rel="icon" type="image/png" sizes="512x512" href="../assets/img/icon-512.png">
<link rel="apple-touch-icon" sizes="180x180" href="../assets/img/apple-touch-icon.png">
<link rel="stylesheet" href="../assets/fonts/fonts.css">
<link rel="stylesheet" href="../assets/css/styles.css">
<style>
${ARTICLE_STYLE}
</style>
<script type="application/ld+json">
${JSON.stringify(ld, null, 2)}
</script>
<script type="application/ld+json">
${JSON.stringify(crumb, null, 2)}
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
      ${bodyHtml}
      ${a.kind === "legacy" ? "" : `<p class="article-sign">${esc(NAME)}</p>`}
      ${creditHtml}
      <p class="seal"><img src="../assets/img/logo-seal-round-400.webp" alt="ختم محمد سمير مصباح" width="44" height="44" loading="lazy" decoding="async"></p>
      ${articlePoemHtml(a)}
      ${articlePager(idx)}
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


/* ============================================================
   اللينكات الداخلية: قصايد قريبة من بعضها بالحالة، ومقال ← قصيدة
   ============================================================ */
const RELATED_POEMS = {
  "faragh": [
    "nos-hobb",
    "rubbama",
    "wahashtini"
  ],
  "nos-hobb": [
    "rubbama",
    "wahashtini",
    "lessa-bentensa"
  ],
  "rubbama": [
    "wahashtini",
    "lessa-bentensa",
    "kalam-3oyoun"
  ],
  "wahashtini": [
    "lessa-bentensa",
    "kalam-3oyoun",
    "el-shok-beyegrah"
  ],
  "lessa-bentensa": [
    "kalam-3oyoun",
    "el-shok-beyegrah",
    "akher-domou3"
  ],
  "kalam-3oyoun": [
    "el-shok-beyegrah",
    "akher-domou3",
    "ahwa-wel3ba"
  ],
  "el-shok-beyegrah": [
    "akher-domou3",
    "ahwa-wel3ba",
    "ezaz"
  ],
  "akher-domou3": [
    "ahwa-wel3ba",
    "ezaz",
    "mi3ad-mota2akher"
  ],
  "ahwa-wel3ba": [
    "ezaz",
    "mi3ad-mota2akher",
    "nostalgia"
  ],
  "ezaz": [
    "mi3ad-mota2akher",
    "nostalgia",
    "faragh"
  ],
  "mi3ad-mota2akher": [
    "nostalgia",
    "faragh",
    "nos-hobb"
  ],
  "nostalgia": [
    "faragh",
    "nos-hobb",
    "rubbama"
  ],
  "mahaddesh-ma3aya": [
    "3an-el-ghorba",
    "bawa2i-hayah",
    "toub-baht"
  ],
  "3an-el-ghorba": [
    "bawa2i-hayah",
    "toub-baht",
    "helm-ba3d-el-mout"
  ],
  "bawa2i-hayah": [
    "toub-baht",
    "helm-ba3d-el-mout",
    "sisyf"
  ],
  "toub-baht": [
    "helm-ba3d-el-mout",
    "sisyf",
    "mohawalat-lel-hayah"
  ],
  "helm-ba3d-el-mout": [
    "sisyf",
    "mohawalat-lel-hayah",
    "men-asbab-el-boka"
  ],
  "sisyf": [
    "mohawalat-lel-hayah",
    "men-asbab-el-boka",
    "hayah-bet2af"
  ],
  "mohawalat-lel-hayah": [
    "men-asbab-el-boka",
    "hayah-bet2af",
    "el-donia"
  ],
  "men-asbab-el-boka": [
    "hayah-bet2af",
    "el-donia",
    "mahaddesh-ma3aya"
  ],
  "hayah-bet2af": [
    "el-donia",
    "mahaddesh-ma3aya",
    "3an-el-ghorba"
  ],
  "el-donia": [
    "mahaddesh-ma3aya",
    "3an-el-ghorba",
    "bawa2i-hayah"
  ],
  "share3": [
    "fel-share3",
    "za22a",
    "carbon"
  ],
  "fel-share3": [
    "za22a",
    "carbon",
    "el-3adouda"
  ],
  "za22a": [
    "carbon",
    "el-3adouda",
    "el-dars-ebtada"
  ],
  "carbon": [
    "el-3adouda",
    "el-dars-ebtada",
    "setta-kilo"
  ],
  "el-3adouda": [
    "el-dars-ebtada",
    "setta-kilo",
    "heyya-heyya"
  ],
  "el-dars-ebtada": [
    "setta-kilo",
    "heyya-heyya",
    "wa2e3"
  ],
  "setta-kilo": [
    "heyya-heyya",
    "wa2e3",
    "egaba"
  ],
  "heyya-heyya": [
    "wa2e3",
    "egaba",
    "share3"
  ],
  "wa2e3": [
    "egaba",
    "share3",
    "fel-share3"
  ],
  "egaba": [
    "share3",
    "fel-share3",
    "za22a"
  ],
  "ana-allazi": [
    "bel2eisty",
    "sheikhokha",
    "wedn-otta"
  ],
  "bel2eisty": [
    "sheikhokha",
    "wedn-otta",
    "shozozefrinia"
  ],
  "sheikhokha": [
    "wedn-otta",
    "shozozefrinia",
    "balalin"
  ],
  "wedn-otta": [
    "shozozefrinia",
    "balalin",
    "3oshsha2-el-lashei2"
  ],
  "shozozefrinia": [
    "balalin",
    "3oshsha2-el-lashei2",
    "el-wahy"
  ],
  "balalin": [
    "3oshsha2-el-lashei2",
    "el-wahy",
    "asl-el-anwa3"
  ],
  "3oshsha2-el-lashei2": [
    "el-wahy",
    "asl-el-anwa3",
    "fatafit"
  ],
  "el-wahy": [
    "asl-el-anwa3",
    "fatafit",
    "el-forsa-bettetweled"
  ],
  "asl-el-anwa3": [
    "fatafit",
    "el-forsa-bettetweled",
    "ana-allazi"
  ],
  "fatafit": [
    "el-forsa-bettetweled",
    "ana-allazi",
    "bel2eisty"
  ],
  "el-forsa-bettetweled": [
    "ana-allazi",
    "bel2eisty",
    "sheikhokha"
  ]
};

const ARTICLE_POEM = {
  "cesare-pavese": "helm-ba3d-el-mout",
  "botzati-pop-art": "shozozefrinia",
  "nelson-algren": "share3",
  "animal-farm": "el-dars-ebtada",
  "golden-ass": "asl-el-anwa3",
  "jonathan-livingston": "sisyf",
  "kids-books-1-sadeeqi-allah": "el-wahy",
  "kids-books-2-little-prince": "wahashtini",
  "kids-books-3-not-all-dreams": "balalin",
  "kids-books-4-mickey": "nostalgia",
  "kids-books-5-aghani": "fatafit",
  "salat-khasa": "mahaddesh-ma3aya"
};

/* المقالات المرتبطة بكل قصيدة (عكس الخريطة) */
const poemArticles = (slug) =>
  Object.keys(ARTICLE_POEM).filter((k) => ARTICLE_POEM[k] === slug);

const poemBySlug = (slug) => poems.filter((p) => p.slug === slug)[0] || null;

/* بلوك «قصايد قريبة» في صفحة القصيدة */
const relatedPoemsHtml = (p) => {
  const list = (RELATED_POEMS[p.slug] || []).map(poemBySlug).filter(Boolean);
  const arts = poemArticles(p.slug).map((slug) => allArticles.filter((a) => a.slug === slug)[0]).filter(Boolean);
  if (!list.length && !arts.length) return "";
  const items = list
    .map(
      (x) =>
        `          <li><a href="${esc(encodeURIComponent(x.slug))}.html">${esc(x.title)}</a>${
          x.date ? `<span class="r-date">${esc(x.date)}</span>` : ""
        }</li>`
    )
    .join("\n");
  const artHtml = arts.length
    ? `<p class="a-orig">مقال قريب: ${arts
        .map((a) => `<a href="../articles/${esc(encodeURIComponent(a.slug))}.html">${esc(a.title)}</a>`)
        .join(" · ")}</p>`
    : "";
  return `      <section class="a-more">
        <h2>قصايد قريبة</h2>
        <ul>
${items}
        </ul>
        ${artHtml}
      </section>
`;
};

/* ----------------------------------------- صفحات القصائد الثابتة */
/* وصف نظيف لصفحة القصيدة بدل أول حروف من النص (اللي فيه _ و=) */
const poemShareDesc = (p) => `قصيدة «${p.title}» لمحمد سمير مصباح من ديوان من أسباب البكا.`;

const poemExcerpt = (p) => {
  const s = String(p.body || "").replace(/\s+/g, " ").trim();
  return s.length > 155 ? s.slice(0, 155).replace(/\s+\S*$/, "") + "…" : s;
};

/* قايمة القصائد: من الأحدث للأقدم، واللي مالهوش تاريخ في الآخر */
const poemsByDate = poems
  .map((p, i) => ({ p, i }))
  .sort((a, b) => {
    const da = a.p.day || "";
    const db = b.p.day || "";
    if (da && db && da !== db) return db.localeCompare(da);
    if (da && !db) return -1;
    if (!da && db) return 1;
    return a.i - b.i;
  })
  .map((x) => x.p);

/* عدد سطور القصيدة — السطور الفاضية مش محسوبة */
const toArabicDigits = (s) => String(s).replace(/[0-9]/g, (d) => AR_DIGITS[+d]);
const poemLines = (p) => String(p.body || "").split("\n").filter((l) => l.trim()).length;
const poemLinesLabel = (p) => {
  const n = poemLines(p);
  return n ? toArabicDigits(n) + " سطر" : "";
};

const poemListHtml = poemsByDate
  .map(
    (p) =>
      `        <li><a href="poems/${encodeURIComponent(p.slug)}.html"><span class="p-title">${esc(
        p.title
      )}</span><span class="p-meta"><span class="p-date">${esc(
        p.date || ""
      )}</span><span class="p-lines">${poemLinesLabel(p)}</span></span></a></li>`
  )
  .join("\n");

const POEM_HEADER = `  <header class="site-header" id="top">
    <div class="wrap header-inner">
      <a class="brand" href="../index.html">${esc(NAME)}</a>
      <button class="nav-toggle" id="navToggle" aria-expanded="false" aria-controls="siteNav" aria-label="القائمة">
        <span></span><span></span><span></span>
      </button>
      <nav class="site-nav" id="siteNav" aria-label="التنقل الرئيسي">
        <a href="../index.html">الرئيسية</a>
        <a href="../index.html#about">عن الكاتب</a>
        <a href="../index.html#works">الإصدارات</a>
        <a href="../poems.html" aria-current="page">قصائد</a>
        <a href="../audio.html">اسمع بصوتي</a>
        <a href="../articles.html">اقرأ المقالات</a>
        <a href="../index.html#articles">روابط المقالات</a>
        <a href="../index.html#contact">تواصل</a>
      </nav>
    </div>
  </header>`;

const POEM_STYLE = `  .poem-page{padding-block:48px 80px}
  .poem-page .back{display:inline-block;margin-bottom:22px;color:var(--terra);text-decoration:none;font-size:.95rem}
  .poem-page h1{font-size:clamp(1.6rem,4vw,2.4rem);margin:0 0 6px;line-height:1.45}
  .poem-page .p-date{color:var(--muted);font-size:.95rem;margin:0 0 28px}
  .poem-text{white-space:pre-line;line-height:2.1;font-size:1.08rem;color:var(--ink-soft);max-width:38rem}
  .poem-sign{max-width:38rem;margin:34px 0 0;padding-top:18px;border-top:1px solid var(--line);font-weight:700;color:var(--ink)}
  .poem-note{max-width:38rem;margin:16px 0 0;font-size:.85rem;line-height:1.9;color:var(--muted);white-space:pre-line}
  .a-nav{max-width:38rem;margin:40px 0 0;padding-top:22px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between;font-size:.98rem}
  .a-nav a{color:var(--terra);text-decoration:none}
  .a-nav .lbl{display:block;color:var(--muted);font-size:.8rem;margin-bottom:2px}
  .a-more{max-width:38rem;margin:44px 0 0}
  .a-more h2{font-size:1.1rem;margin:0 0 12px}
  .a-more ul{list-style:none;padding:0;margin:0}
  .a-more li{padding:10px 0;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between}
  .a-more a{color:var(--ink);text-decoration:none;font-weight:600}
  .a-more a:hover{color:var(--terra)}
  .a-more .r-date{color:var(--muted);font-size:.82rem}
  .poem-audio{margin:0 0 26px}
  .poem-listen{display:inline-flex;align-items:center;gap:.5rem;padding:.58rem 1.1rem;border:1px solid var(--line-strong);border-radius:999px;background:transparent;color:var(--ink);font:inherit;font-size:.92rem;font-weight:600;line-height:1.4;text-decoration:none;cursor:pointer;transition:border-color .2s var(--ease),color .2s var(--ease)}
  .poem-listen:hover{border-color:var(--terra);color:var(--terra-deep)}
  .poem-listen svg{flex:0 0 auto}
  .poem-player{max-width:38rem}
  .poem-player iframe{display:block;width:100%;height:166px;border:0;border-radius:var(--radius);background:var(--card)}
  .poem-share{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin:22px 0 0;max-width:38rem}
  .share-btn{display:inline-flex;align-items:center;gap:.35rem;padding:.34rem .8rem;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--muted);font:inherit;font-size:.8rem;font-weight:600;line-height:1.7;text-decoration:none;cursor:pointer;transition:border-color .2s var(--ease),color .2s var(--ease),background .2s var(--ease)}
  .share-btn:hover,.share-btn:focus-visible{border-color:var(--terra-soft);color:var(--terra-deep);background:var(--card)}`;

/* زر «اسمع القصيدة»: لينك عادي يفتح ساوندكلاود، والجافاسكريبت بيحوّله مشغل مدمج */
const poemAudioHtml = (p) => {
  const a = audioFor(p);
  if (!a) return "";
  const url = safeUrl(a.url);
  if (!url) return "";
  return `      <div class="poem-audio">
        <a class="poem-listen" href="${esc(url)}" target="_blank" rel="noopener" data-sc="${esc(
    url
  )}">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M4 14a3 3 0 0 1 3-3v9H4zm5-1a4 4 0 0 1 4 4v3H9zm6-6a6 6 0 0 1 6 6 4 4 0 0 1-4 4h-1V7z" fill="currentColor"/></svg>
          <span>اسمع القصيدة</span>
        </a>
      </div>
`;
};

/* هامش تحت القصيدة (زي ما الشاعر كتبه: ملاحظة أو توقيع وتاريخ) */
const poemNoteHtml = (p) =>
  p.footnote
    ? `      <div class="poem-note">${esc(p.footnote)}</div>\n`
    : "";

/* أزرار المشاركة: روابط مباشرة من غير أي سكربتات تتبع */
const poemShareHtml = (p, url) => {
  const text = `قصيدة «${p.title}» — ${NAME}`;
  const wa = "https://wa.me/?text=" + encodeURIComponent(text + "\n" + url);
  const tg =
    "https://t.me/share/url?url=" +
    encodeURIComponent(url) +
    "&text=" +
    encodeURIComponent(text);
  return `      <div class="poem-share">
        <a class="share-btn" href="${esc(wa)}" target="_blank" rel="noopener nofollow">واتساب</a>
        <a class="share-btn" href="${esc(tg)}" target="_blank" rel="noopener nofollow">تلجرام</a>
        <button class="share-btn" type="button" data-copy="${esc(url)}">انسخ اللينك</button>
      </div>
`;
};

function poemPage(p, i) {
  const url = SITE + "poems/" + encodeURIComponent(p.slug) + ".html";
  const seo = SEO_META[p.slug] || {};
  const pageTitle = seo.title || `${p.title} — قصيدة لـ${NAME}`;
  const desc = seo.desc || poemShareDesc(p);
  const day = p.day || isoDay(p.date);
  const ld = {
    "@context": "https://schema.org",
    "@type": ["Poem", "CreativeWork"],
    headline: p.title,
    name: p.title,
    inLanguage: "ar",
    genre: "شعر عامية",
    url: url,
    mainEntityOfPage: url,
    author: { "@type": "Person", name: NAME, url: SITE },
    copyrightHolder: { "@type": "Person", name: NAME, url: SITE },
    text: String(p.body || "") + (p.footnote ? "\n\n" + String(p.footnote) : "")
  };
  if (day) ld.datePublished = day;
  ld.description = desc;
  const crumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "الرئيسية", item: SITE },
      { "@type": "ListItem", position: 2, name: "قصائد", item: SITE + "poems.html" },
      { "@type": "ListItem", position: 3, name: p.title, item: url }
    ]
  };
  const prev = poems[i - 1];
  const next = poems[i + 1];
  const prevHtml = prev
    ? `<a href="${esc(encodeURIComponent(prev.slug))}.html"><span class="lbl">القصيدة السابقة</span>${esc(prev.title)}</a>`
    : `<span></span>`;
  const nextHtml = next
    ? `<a href="${esc(encodeURIComponent(next.slug))}.html"><span class="lbl">القصيدة التالية</span>${esc(next.title)}</a>`
    : `<span></span>`;
  const others = poems.filter((x) => x.slug !== p.slug);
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
<!-- عدّاد الزوار: GoatCounter، من غير كوكيز ولا تتبع شخصي -->
<script data-goatcounter="https://mohamedsamirmesbah.goatcounter.com/count"
        async src="https://gc.zgo.at/count.js"></script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<meta property="og:type" content="article">
<meta property="og:locale" content="ar_EG">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(SHARE_IMAGE)}">
<meta property="og:image:alt" content="${esc(SHARE_IMAGE_ALT)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(pageTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(SHARE_IMAGE)}">
<meta name="twitter:image:alt" content="${esc(SHARE_IMAGE_ALT)}">${day ? `\n<meta property="article:published_time" content="${day}">` : ""}
<meta name="author" content="${esc(NAME)}">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="../favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="../assets/img/icon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="../assets/img/icon-192.png">
<link rel="icon" type="image/png" sizes="512x512" href="../assets/img/icon-512.png">
<link rel="apple-touch-icon" sizes="180x180" href="../assets/img/apple-touch-icon.png">
<link rel="stylesheet" href="../assets/fonts/fonts.css">
<link rel="stylesheet" href="../assets/css/styles.css">
<style>
${POEM_STYLE}
</style>
<script type="application/ld+json">
${JSON.stringify(ld, null, 2)}
</script>
<script type="application/ld+json">
${JSON.stringify(crumb, null, 2)}
</script>
</head>
<body>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
${POEM_HEADER}

<main id="main" class="section">
  <div class="wrap poem-page">
    <a class="back" href="../poems.html">→ كل القصائد</a>
    <article>
      <h1>${esc(p.title)}</h1>
      ${p.date ? `<p class="p-date">${esc(p.date)}</p>` : ""}
${poemAudioHtml(p)}      <div class="poem-text">${esc(p.body)}</div>
      <p class="poem-sign">${esc(NAME)}</p>
      <p class="seal"><img src="../assets/img/logo-seal-round-400.webp" alt="ختم محمد سمير مصباح" width="44" height="44" loading="lazy" decoding="async"></p>
${poemNoteHtml(p)}${poemShareHtml(p, url)}
      <nav class="a-nav" aria-label="تنقل بين القصائد">
        ${nextHtml}
        ${prevHtml}
      </nav>
${relatedPoemsHtml(p)}      <section class="a-more">
        <h2>قصائد تانية</h2>
        <ul>
${others
  .map(
    (x) =>
      `          <li><a href="${esc(encodeURIComponent(x.slug))}.html">${esc(x.title)}</a>${
        x.date ? `<span class="r-date">${esc(x.date)}</span>` : ""
      }</li>`
  )
  .join("\n")}
        </ul>
      </section>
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
<script>
(function(){
  /* اسمع القصيدة: بنحوّل اللينك لمشغل ساوندكلاود مدمج عند الضغط بس،
     عشان الصفحة تفضل خفيفة وما تتحمّلش سكربتات ساوندكلاود غير لما حد يسمع */
  var listen = document.querySelector('.poem-listen');
  if (listen){
    listen.addEventListener('click', function(ev){
      var track = listen.getAttribute('data-sc');
      if (!track) return;
      ev.preventDefault();
      var wrap = document.createElement('div');
      wrap.className = 'poem-player';
      var frame = document.createElement('iframe');
      frame.src = 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(track) +
        '&color=%23a9502f&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false';
      frame.title = 'تسجيل صوتي للقصيدة';
      frame.allow = 'autoplay';
      frame.setAttribute('scrolling', 'no');
      frame.setAttribute('frameborder', 'no');
      wrap.appendChild(frame);
      listen.parentNode.replaceChild(wrap, listen);
    });
  }

  /* انسخ اللينك */
  var copyBtn = document.querySelector('[data-copy]');
  if (copyBtn){
    var label = copyBtn.textContent;
    var done = function(){
      copyBtn.textContent = 'اتنسخ ✓';
      setTimeout(function(){ copyBtn.textContent = label; }, 2000);
    };
    var fallbackCopy = function(value){
      var t = document.createElement('textarea');
      t.value = value;
      t.setAttribute('readonly', '');
      t.style.position = 'fixed';
      t.style.top = '-1000px';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      try { document.execCommand('copy'); done(); } catch (e) {}
      document.body.removeChild(t);
    };
    copyBtn.addEventListener('click', function(){
      var value = copyBtn.getAttribute('data-copy') || location.href;
      if (navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(value).then(done, function(){ fallbackCopy(value); });
      } else {
        fallbackCopy(value);
      }
    });
  }
})();
</script>
</body>
</html>
`;
}


/* JSON-LD لصفحات القوائم: CollectionPage + ItemList + BreadcrumbList */
function collectionLd({ url, name, desc, items, crumbName, about }) {
  const page = {
    "@type": "CollectionPage",
    "@id": url + "#page",
    url,
    name,
    description: desc,
    inLanguage: "ar",
    isPartOf: { "@type": "WebSite", name: NAME, url: SITE },
    about
  };
  const list = {
    "@type": "ItemList",
    "@id": url + "#list",
    numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: it.url,
      name: it.name
    }))
  };
  const crumb = {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "الرئيسية", item: SITE },
      { "@type": "ListItem", position: 2, name: crumbName, item: url }
    ]
  };
  return `<script type="application/ld+json">\n${JSON.stringify(
    { "@context": "https://schema.org", "@graph": [page, list, crumb] },
    null,
    2
  )}\n</script>`;
}

/* articles.html: قايمة المقالات ثابتة في HTML */
let articlesHtmlFile = readFileSync(resolve(ROOT, "articles.html"), "utf8");
{
  const re = /(<!--prerender:article-list-->)[\s\S]*?(<!--\/prerender:article-list-->)/;
  if (!re.test(articlesHtmlFile)) throw new Error("علامة ناقصة في articles.html: prerender:article-list");
  articlesHtmlFile = articlesHtmlFile.replace(
    re,
    (m, open, close) => open + (allArticles.length ? "\n" + articleListHtml + "\n      " : "") + close
  );
  articlesHtmlFile = articlesHtmlFile.replace(
    /(<!--prerender:collection-jsonld-->)[\s\S]*?(<!--\/prerender:collection-jsonld-->)/,
    (m, open, close) =>
      open +
      collectionLd({
        url: SITE + "articles.html",
        name: "مقالات محمد سمير مصباح — ١٢ مقالًا",
        desc: "١٢ مقالًا لمحمد سمير مصباح: قراءات في الرواية العالمية وأدب الأطفال، منشورة في مدى مصر والمنصة والخليج ومصر المحروسة.",
        crumbName: "اقرأ المقالات",
        about: { "@type": "Person", name: NAME, url: SITE },
        items: allArticles.map((a) => ({
          url: SITE + "articles/" + encodeURIComponent(a.slug) + ".html",
          name: a.title
        }))
      }) +
      close
  );
  writeFileSync(resolve(ROOT, "articles.html"), articlesHtmlFile, "utf8");
  mkdirSync(resolve(ROOT, "articles"), { recursive: true });
  allArticles.forEach((a, i) => {
    writeFileSync(resolve(ROOT, "articles", a.slug + ".html"), articlePage(a, i), "utf8");
  });
}

/* poems.html: قايمة القصائد ثابتة في HTML، وكل قصيدة ليها صفحة */
let poemsHtmlFile = readFileSync(resolve(ROOT, "poems.html"), "utf8");
{
  const re = /(<!--prerender:poem-list-->)[\s\S]*?(<!--\/prerender:poem-list-->)/;
  if (!re.test(poemsHtmlFile)) throw new Error("علامة ناقصة في poems.html: prerender:poem-list");
  poemsHtmlFile = poemsHtmlFile.replace(
    re,
    (m, open, close) => open + (poems.length ? "\n" + poemListHtml + "\n      " : "") + close
  );
  poemsHtmlFile = poemsHtmlFile.replace(
    /(<!--prerender:collection-jsonld-->)[\s\S]*?(<!--\/prerender:collection-jsonld-->)/,
    (m, open, close) =>
      open +
      collectionLd({
        url: SITE + "poems.html",
        name: "قصائد عامية لمحمد سمير مصباح — ٤٥ قصيدة",
        desc: "٤٥ قصيدة عامية لمحمد سمير مصباح: النصوص كاملة، وست قصايد منها مسموعة بصوته.",
        crumbName: "قصائد",
        about: { "@type": "Book", name: "من أسباب البكا", inLanguage: "ar", author: { "@type": "Person", name: NAME, url: SITE } },
        items: poems.map((p) => ({
          url: SITE + "poems/" + encodeURIComponent(p.slug) + ".html",
          name: p.title
        }))
      }) +
      close
  );
  writeFileSync(resolve(ROOT, "poems.html"), poemsHtmlFile, "utf8");
  mkdirSync(resolve(ROOT, "poems"), { recursive: true });
  poems.forEach((p, i) => {
    writeFileSync(resolve(ROOT, "poems", p.slug + ".html"), poemPage(p, i), "utf8");
  });
}


/* ------------------------------------------ صفحة الصوت audio.html */
const ROOT_FOOTER = ARTICLE_FOOTER.replace(/\.\.\/assets\//g, "assets/");

function audioPage() {
  const url = SITE + "audio.html";
  const items = [...audioLinked, ...audioExtra];
  const pageTitle = `اسمع بصوتي — ${toArabicDigits(items.length)} قصيدة بصوت ${NAME}`;
  const desc = `${toArabicDigits(items.length)} تسجيلًا بصوت ${NAME} من قصايده العامية، ${toArabicDigits(
    audioLinked.length
  )} منها بنصوصها الكاملة على الموقع.`;
  const cards = items
    .map((it) =>
      audioCardHtml(it, it.slug ? "poems/" + encodeURIComponent(it.slug) + ".html" : "")
    )
    .join("\n");
  const ld = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "اسمع بصوتي",
    url: url,
    inLanguage: "ar",
    description: desc,
    isPartOf: { "@type": "WebSite", name: NAME, url: SITE },
    about: { "@type": "Person", name: NAME, url: SITE },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((it, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "AudioObject",
          name: it.title,
          url: safeUrl(it.url),
          inLanguage: "ar"
        }
      }))
    }
  };
  const crumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "الرئيسية", item: SITE },
      { "@type": "ListItem", position: 2, name: "اسمع بصوتي", item: url }
    ]
  };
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
<!-- عدّاد الزوار: GoatCounter، من غير كوكيز ولا تتبع شخصي -->
<script data-goatcounter="https://mohamedsamirmesbah.goatcounter.com/count"
        async src="https://gc.zgo.at/count.js"></script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="author" content="${esc(NAME)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<meta property="og:type" content="website">
<meta property="og:locale" content="ar_EG">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(SHARE_IMAGE)}">
<meta property="og:image:alt" content="${esc(SHARE_IMAGE_ALT)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(pageTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(SHARE_IMAGE)}">
<meta name="twitter:image:alt" content="${esc(SHARE_IMAGE_ALT)}">
<link rel="canonical" href="${esc(url)}">
<link rel="alternate" type="application/rss+xml" title="${esc(NAME)} — مقالات وقصائد" href="feed.xml">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="assets/img/icon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="assets/img/icon-192.png">
<link rel="icon" type="image/png" sizes="512x512" href="assets/img/icon-512.png">
<link rel="apple-touch-icon" sizes="180x180" href="assets/img/apple-touch-icon.png">
<link rel="stylesheet" href="assets/fonts/fonts.css">
<link rel="stylesheet" href="assets/css/styles.css">
<script type="application/ld+json">
${JSON.stringify(ld, null, 2)}
</script>
<script type="application/ld+json">
${JSON.stringify(crumb, null, 2)}
</script>
</head>
<body>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
${AUDIO_HEADER}

<main id="main" class="section">
  <div class="wrap audio-page">
    <header class="section-head audio-head">
      <div>
        <p class="eyebrow">صوت</p>
        <h1 class="section-title">اسمع بصوتي</h1>
        <p class="audio-lead">تسجيلاتي بصوتي على ساوندكلاود. اللي ليها نص على الموقع الأول، وبعدها تسجيلات لقصايد مالهاش نص مكتوب هنا.</p>
      </div>
      <a class="audio-all" href="poems.html">كل القصائد <span aria-hidden="true">←</span></a>
    </header>
    <div class="audio-grid">
${cards}
    </div>
    <p class="seal"><img src="assets/img/logo-seal-round-400.webp" alt="ختم محمد سمير مصباح" width="44" height="44" loading="lazy" decoding="async"></p>
    <p class="audio-source"><a href="https://soundcloud.com/mohamed-samir-7" target="_blank" rel="noopener">كل التسجيلات على ساوندكلاود ↗</a></p>
  </div>
</main>

${ROOT_FOOTER}

<script src="assets/audio-player.js" defer></script>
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

const AUDIO_HEADER = `  <header class="site-header" id="top">
    <div class="wrap header-inner">
      <a class="brand" href="index.html">${esc(NAME)}</a>
      <button class="nav-toggle" id="navToggle" aria-expanded="false" aria-controls="siteNav" aria-label="القائمة">
        <span></span><span></span><span></span>
      </button>
      <nav class="site-nav" id="siteNav" aria-label="التنقل الرئيسي">
        <a href="index.html">الرئيسية</a>
        <a href="index.html#about">عن الكاتب</a>
        <a href="index.html#works">الإصدارات</a>
        <a href="poems.html">قصائد</a>
        <a href="audio.html" aria-current="page">اسمع بصوتي</a>
        <a href="articles.html">اقرأ المقالات</a>
        <a href="index.html#articles">روابط المقالات</a>
        <a href="index.html#contact">تواصل</a>
      </nav>
    </div>
  </header>`;

/* صفحات منشورة خارج المولّد ده (صفحات كتاب «هشاشة الوعي») — بتتسجل في الخريطة
   عشان ما تختفيش لما المولّد يشتغل من جديد. متتشالش من غير ما تتأكد. */
const EXTRA_SITEMAP_PAGES = [
  { url: "hashashat-alwai/order/", changefreq: "monthly", priority: "0.8" },
  { url: "hashashat-alwai/check/", changefreq: "monthly", priority: "0.7" }
];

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
${(C.pages || [])
  .map(
    (p) => `  <url>
    <loc>${SITE}${String(p.url || "").replace(/^\//, "")}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq || "monthly"}</changefreq>
    <priority>${p.priority || "0.8"}</priority>
  </url>`
  )
  .join("\n")}
${EXTRA_SITEMAP_PAGES.map(
    (p) => `  <url>
    <loc>${SITE}${p.url}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`
  ).join("\n")}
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
  <url>
    <loc>${SITE}audio.html</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
${allArticles
  .map(
    (a) => `  <url>
    <loc>${SITE}articles/${encodeURIComponent(a.slug)}.html</loc>
    <lastmod>${a.kind === "full" ? isoDay(a.date) || today : today}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.7</priority>
  </url>`
  )
  .join("\n")}
${poems
  .map(
    (p) => `  <url>
    <loc>${SITE}poems/${encodeURIComponent(p.slug)}.html</loc>
    <lastmod>${p.day || today}</lastmod>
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
    link: SITE + "poems/" + encodeURIComponent(p.slug) + ".html",
    day: p.day || isoDay(p.date),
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

/* صفحة الصوت: صفحة مش عنصر بتاريخ، فبتنزل آخر الـfeed */
feedEntries.push({
  title: "اسمع بصوتي — تسجيلات القصائد",
  link: SITE + "audio.html",
  day: "",
  category: "صوت",
  description: "تسجيلات شعر محمد سمير مصباح بصوته على ساوندكلاود."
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
writeFileSync(resolve(ROOT, "audio.html"), audioPage(), "utf8");
writeFileSync(resolve(ROOT, "sitemap.xml"), sitemap, "utf8");
writeFileSync(resolve(ROOT, "feed.xml"), feed, "utf8");

console.log(
  `تم: ${books.length} كتاب، ${articles.length} رابط مقال، ${siteArticles.length} مقال على الموقع، ${poems.length} قصيدة، ${audioLinked.length + audioExtra.length} تسجيل صوتي، ${links.length} رابط، ${feedEntries.length} عنصر في feed.xml. sitemap lastmod=${today}`
);
