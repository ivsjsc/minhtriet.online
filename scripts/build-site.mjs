import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import vm from 'node:vm';

const root = process.cwd();
const sourceRoot = path.join(root, 'src', 'site');
const contentRoot = path.join(root, 'src', 'content');
const templateRoot = path.join(root, 'src', 'templates');
const outputRoot = path.join(root, 'public');

const CANONICAL_ORIGIN = 'https://minhtriet-online.pages.dev';
const ALL_LANGS = ['en', 'vi', 'de', 'es', 'fr', 'ja', 'ko', 'ru', 'th', 'zh'];
const OG_LOCALE_MAP = {
  en: 'en_US', vi: 'vi_VN', de: 'de_DE', es: 'es_ES', fr: 'fr_FR',
  ja: 'ja_JP', ko: 'ko_KR', ru: 'ru_RU', th: 'th_TH', zh: 'zh_CN'
};

const migrationAllowlist = JSON.parse(await fs.readFile(path.join(root, 'src', 'migration-allowlist.json'), 'utf8'));
const requiredSourceFiles = migrationAllowlist.required;
const i18nAll = JSON.parse(await fs.readFile(path.join(contentRoot, 'projects-i18n.json'), 'utf8'));

const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');
const escapeHtml = (value = '') => String(value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const replaceTokens = (template, values) => template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, key) => values[key] ?? '');

function minifyCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>+~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

function minifyJs(js) {
  return js
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('//'))
    .join('\n');
}

async function assertSourceAllowlist() {
  const missing = [];
  for (const relative of requiredSourceFiles) {
    try { await fs.access(path.join(sourceRoot, relative)); } catch { missing.push(relative); }
  }
  if (missing.length) throw new Error(`Migration allowlist is incomplete:\n- ${missing.join('\n- ')}`);
}

async function cleanOutput() {
  const resolved = path.resolve(outputRoot);
  if (path.dirname(resolved) !== path.resolve(root) || path.basename(resolved) !== 'public') {
    throw new Error(`Refusing to clean unexpected output path: ${resolved}`);
  }
  await fs.rm(resolved, { recursive: true, force: true });
  await fs.mkdir(resolved, { recursive: true });
}

function loadLangDict(lang, scriptText) {
  const sandbox = { window: {} };
  vm.runInNewContext(scriptText, sandbox);
  return sandbox.window[`translations_${lang}`] || {};
}

async function copyTree(from, to) {
  await fs.mkdir(to, { recursive: true });
  const entries = (await fs.readdir(from, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const source = path.join(from, entry.name);
    const destination = path.join(to, entry.name);
    const relative = path.relative(sourceRoot, source).replaceAll('\\', '/');
    if (relative === 'css/site.css' || relative === 'js/site.js' || relative === 'sitemap.xml' || relative === 'sitemap-multilingual.xml' || relative.startsWith('sections/')) continue;
    if (entry.isDirectory()) await copyTree(source, destination);
    else if (relative === 'index.html') {
      let content = await fs.readFile(source, 'utf8');
      const sectionsDir = path.join(sourceRoot, 'sections');
      const sectionFiles = ['hero.html', 'about.html', 'strengths.html', 'experience.html', 'ventures.html', 'products.html', 'education.html', 'contact.html'];
      for (const sectionFile of sectionFiles) {
        const sectionPath = path.join(sectionsDir, sectionFile);
        try {
          const sectionHtml = await fs.readFile(sectionPath, 'utf8');
          const placeholder = `<!-- SECTION: ${sectionFile.replace('.html', '').toUpperCase()} -->`;
          content = content.replace(placeholder, sectionHtml);
        } catch {}
      }
      await fs.writeFile(destination, content);
    } else {
      await fs.copyFile(source, destination);
    }
  }
}

function statusBadgeClass(status) {
  if (status === 'Operational') return 'status-badge--prod';
  if (status === 'Publicly Available' || status === 'Completed') return 'status-badge--live';
  if (status === 'Prototype' || status === 'Research / Concept') return 'status-badge--proto';
  return 'status-badge--active';
}

function renderHomeSelectedProjects(projectsData, lang) {
  const t = i18nAll[lang] || i18nAll.en;
  const catMap = new Map(projectsData.categories.map((c) => [c.id, c]));
  const selected = projectsData.projects.filter((p) => p.featuredOnHome).slice(0, 6);
  const projectsBase = `/${lang}/projects/`;
  return selected.map((p) => {
    const catName = t.categories?.[p.category]?.name || catMap.get(p.category)?.name || p.category;
    const statusLabel = t.statuses?.[p.status] || p.status;
    const shortDesc = t.projects?.[p.id] || p.shortDescription;
    const roleText = (lang === 'vi' ? p.roleSummary?.vi : p.roleSummary?.en) || (p.myRole || []).join(' · ');
    const media = p.coverImage
      ? `<div class="project-card-media"><img src="${escapeHtml(p.coverImage)}" alt="${escapeHtml(p.name)}" width="1600" height="900" loading="lazy"></div>`
      : '';
    const tags = (p.technologies || []).slice(0, 4).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
    const actions = [];
    if (p.hasDetailPage) actions.push(`<a class="btn btn-secondary btn-sm" href="${projectsBase}${escapeHtml(p.slug)}/">${escapeHtml(t.viewProject || 'View Project')}</a>`);
    if (p.liveUrl) {
      const ext = p.liveUrl.startsWith('http');
      actions.push(`<a class="btn btn-primary btn-sm" href="${escapeHtml(p.liveUrl)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(t.visitWebsite || 'Visit Website ↗')}</a>`);
    } else if (p.playStoreUrl) {
      actions.push(`<a class="btn btn-primary btn-sm" href="${escapeHtml(p.playStoreUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t.googlePlay || 'Google Play ↗')}</a>`);
    }
    return `<article class="card home-project-card">${media}<div class="project-card-body"><div class="project-card-meta"><span class="project-card-category">${escapeHtml(catName)}</span><span class="status-badge ${statusBadgeClass(p.status)}">${escapeHtml(statusLabel)}</span></div><h3>${escapeHtml(p.name)}</h3><p>${escapeHtml(shortDesc)}</p><p class="project-role-line"><strong>${escapeHtml(t.roleLabel || 'Role')}:</strong> ${escapeHtml(roleText)}</p><div class="tag-list">${tags}</div><div class="project-card-actions">${actions.join('')}</div></div></article>`;
  }).join('');
}

function renderHomeLiveProducts(projectsData, lang) {
  const t = i18nAll[lang] || i18nAll.en;
  const projectsBase = `/${lang}/projects/`;
  const androidApps = projectsData.projects.filter((p) => Boolean(p.playStoreUrl && p.packageId));
  const androidHtml = androidApps.map((p) => {
    const shortDesc = t.projects?.[p.id] || p.shortDescription;
    const statusLabel = t.statuses?.[p.status] || p.status;
    return `<article class="card android-release-card"><div class="android-release-head"><div><span class="status-badge ${statusBadgeClass(p.status)}">${escapeHtml(statusLabel)}</span><h3>${escapeHtml(p.name)}</h3><p class="project-card-package"><code>${escapeHtml(p.packageId)}</code>${p.lastUpdated ? ` · ${escapeHtml(t.updatedLabel || 'Updated')} ${escapeHtml(p.lastUpdated)}` : ''}</p></div></div><p>${escapeHtml(shortDesc)}</p><div class="project-card-actions"><a class="btn btn-primary btn-sm" href="${escapeHtml(p.playStoreUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t.googlePlay || 'Google Play ↗')}</a><a class="btn btn-secondary btn-sm" href="${projectsBase}${escapeHtml(p.slug)}/">${escapeHtml(t.viewProject || 'View Project')}</a></div></article>`;
  }).join('');

  const liveWeb = projectsData.projects.filter((p) => p.showInCvLiveApps && p.liveUrl);
  const webHtml = liveWeb.map((p) => {
    const sub = (lang === 'vi' ? p.cvSubtitle?.vi : p.cvSubtitle?.en) || p.subcategory;
    return `<a class="live-web-pill" href="${escapeHtml(p.liveUrl)}" target="_blank" rel="noopener noreferrer"><span><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(sub)}</small></span><span aria-hidden="true">↗</span></a>`;
  }).join('');

  return `<div class="android-releases-grid">${androidHtml}</div><div class="live-web-strip">${webHtml}</div>`;
}

async function renderHomePages(projectsData) {
  const rootIndex = path.join(outputRoot, 'index.html');
  const baseHtml = await fs.readFile(rootIndex, 'utf8');
  const enScript = await fs.readFile(path.join(sourceRoot, 'lang', 'en.js'), 'utf8');
  const enDict = loadLangDict('en', enScript);

  const hydrateHome = (html, lang, dict) => {
    const title = dict.page_title || enDict.page_title || 'Nguyen Minh Triet | Business, Product & Digital Systems';
    const desc = dict.meta_description || enDict.meta_description || '';
    const ogLocale = OG_LOCALE_MAP[lang] || 'en_US';
    return html
      .replace(/<html lang="[^"]*">/, `<html lang="${lang}">`)
      .replace(/<body data-page-type="home" data-page-lang="[^"]*">/, `<body data-page-type="home" data-page-lang="${lang}">`)
      .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
      .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${escapeHtml(desc)}">`)
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${escapeHtml(title)}">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${escapeHtml(desc)}">`)
      .replace(/<meta property="og:locale" content="[^"]*">/, `<meta property="og:locale" content="${ogLocale}">`)
      .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${escapeHtml(title)}">`)
      .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${escapeHtml(desc)}">`)
      .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${CANONICAL_ORIGIN}/${lang}/">`)
      .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${CANONICAL_ORIGIN}/${lang}/">`)
      .replace(/<script src="\/lang\/en\.js" data-lang-script><\/script>/, `<script src="/lang/${lang}.js" data-lang-script></script>`)
      .replace('<!-- DYNAMIC: HOME_SELECTED_PROJECTS -->', renderHomeSelectedProjects(projectsData, lang))
      .replace('<!-- DYNAMIC: HOME_LIVE_PRODUCTS -->', renderHomeLiveProducts(projectsData, lang))
      .replaceAll('href="/projects/"', `href="/${lang}/projects/"`)
      .replaceAll('href="/en/updates/"', `href="/${lang}/updates/"`);
  };

  // Write root index.html (EN)
  await fs.writeFile(rootIndex, hydrateHome(baseHtml, 'en', enDict));

  for (const lang of ALL_LANGS) {
    const langScript = await fs.readFile(path.join(sourceRoot, 'lang', `${lang}.js`), 'utf8');
    const dict = loadLangDict(lang, langScript);
    const localized = hydrateHome(baseHtml, lang, dict);
    const outPath = path.join(outputRoot, lang, 'index.html');
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, localized);
  }
}

async function fingerprintAssets() {
  const rawCss = await fs.readFile(path.join(sourceRoot, 'css', 'site.css'), 'utf8');
  const rawJs = await fs.readFile(path.join(sourceRoot, 'js', 'site.js'), 'utf8');
  const css = Buffer.from(minifyCss(rawCss), 'utf8');
  const js = Buffer.from(minifyJs(rawJs), 'utf8');
  const cssName = `site.${sha(css).slice(0, 12)}.css`;
  const jsName = `site.${sha(js).slice(0, 12)}.js`;
  await fs.mkdir(path.join(outputRoot, 'assets'), { recursive: true });
  await fs.writeFile(path.join(outputRoot, 'assets', cssName), css);
  await fs.writeFile(path.join(outputRoot, 'assets', jsName), js);
  return { css: `/assets/${cssName}`, js: `/assets/${jsName}` };
}

function header(lang) {
  const t = i18nAll[lang] || i18nAll.en;
  const vi = lang === 'vi';
  const options = [
    { value: 'en', label: 'English' },
    { value: 'vi', label: 'Tiếng Việt' },
    { value: 'de', label: 'Deutsch' },
    { value: 'es', label: 'Español' },
    { value: 'fr', label: 'Français' },
    { value: 'ja', label: '日本語' },
    { value: 'ko', label: '한국어' },
    { value: 'ru', label: 'Русский' },
    { value: 'th', label: 'ไทย' },
    { value: 'zh', label: '中文' }
  ].map((opt) => `<option value="${opt.value}"${opt.value === lang ? ' selected' : ''}>${opt.label}</option>`).join('');

  return `<header class="site-header"><div class="wrap header-inner">
    <a class="brand" href="/${lang}/" aria-label="${vi ? 'Trang chủ Nguyễn Minh Triết' : 'Nguyen Minh Triet home'}"><img src="/images/logo/nmt-logo.png" alt="NMT" width="34" height="34"><span><small>minhtriet.online</small><strong>${vi ? 'Nguyễn Minh Triết' : 'Nguyen Minh Triet'}</strong></span></a>
    <nav class="desktop-nav" aria-label="${vi ? 'Điều hướng chính' : 'Primary navigation'}"><a href="/${lang}/#about">${escapeHtml(t.navAbout)}</a><a href="/${lang}/#skills">${escapeHtml(t.navCapabilities)}</a><a href="/${lang}/projects/">${escapeHtml(t.navProjects)}</a><a href="/${lang}/#experience">${escapeHtml(t.navExperience)}</a><a href="/${lang}/updates/">${escapeHtml(t.navUpdates)}</a><a href="/${lang}/#contact">${escapeHtml(t.navContact)}</a></nav>
    <div class="header-controls"><a class="btn btn-primary btn-sm header-cv-btn" href="/cv-online.html">CV</a><label class="sr-only" for="theme-select">Theme</label><select class="control-select" id="theme-select" data-theme-select aria-label="Theme"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select><label class="sr-only" for="language-select">Language</label><select class="control-select language-select" id="language-select" data-language-select aria-label="Language">${options}</select><button class="menu-button" type="button" aria-label="${vi ? 'Mở điều hướng' : 'Open navigation'}" aria-expanded="false" aria-controls="mobile-nav" data-menu-button><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button></div>
  </div><nav class="wrap mobile-nav" id="mobile-nav" aria-label="Mobile navigation" data-mobile-nav><a href="/${lang}/#about">${escapeHtml(t.navAbout)}</a><a href="/${lang}/#skills">${escapeHtml(t.navCapabilities)}</a><a href="/${lang}/projects/">${escapeHtml(t.navProjects)}</a><a href="/${lang}/#experience">${escapeHtml(t.navExperience)}</a><a href="/${lang}/updates/">${escapeHtml(t.navUpdates)}</a><a href="/${lang}/#contact">${escapeHtml(t.navContact)}</a><a href="/cv-online.html">Online CV</a></nav></header>`;
}

function footer(lang) {
  const t = i18nAll[lang] || i18nAll.en;
  return `<footer class="site-footer"><div class="wrap footer-inner"><p>${escapeHtml(t.footerTagline)}</p><nav class="footer-links" aria-label="Footer navigation"><a href="/${lang}/">${escapeHtml(t.homeLabel)}</a><a href="/${lang}/projects/">${escapeHtml(t.navProjects)}</a><a href="/${lang}/updates/">${escapeHtml(t.navUpdates)}</a><a href="/cv-online.html">Online CV</a><a href="https://www.linkedin.com/in/mtrietng/" target="_blank" rel="noopener noreferrer">LinkedIn</a></nav></div></footer>`;
}

function buildHreflangLinks(suffix) {
  const lines = ALL_LANGS.map((l) => `  <link rel="alternate" hreflang="${l}" href="${CANONICAL_ORIGIN}/${l}${suffix}">`);
  lines.push(`  <link rel="alternate" hreflang="x-default" href="${CANONICAL_ORIGIN}/en${suffix}">`);
  return lines.join('\n');
}

async function loadUpdates() {
  const directory = path.join(contentRoot, 'updates');
  const files = (await fs.readdir(directory)).filter((name) => name.endsWith('.json')).sort();
  const updates = [];
  for (const file of files) updates.push(JSON.parse(await fs.readFile(path.join(directory, file), 'utf8')));
  return updates.sort((a, b) => a.slug.localeCompare(b.slug));
}

function articleSchema(item, lang) {
  const vi = lang === 'vi';
  const content = item[lang] || (vi ? item.vi : item.en);
  const url = `${CANONICAL_ORIGIN}/${lang}/updates/${item.slug}/`;
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Person', '@id': `${CANONICAL_ORIGIN}/#person`, name: 'Nguyen Minh Triet',
        url: `${CANONICAL_ORIGIN}/`, jobTitle: 'Business Strategy, Product Management & Digital Transformation'
      },
      {
        '@type': 'Article', '@id': `${url}#article`, headline: content.title, description: content.description,
        image: `${CANONICAL_ORIGIN}${item.coverOg}`, inLanguage: lang,
        mainEntityOfPage: url, author: { '@id': `${CANONICAL_ORIGIN}/#person` },
        about: { '@type': 'Thing', name: content.eyebrow.split(' · ')[0] }
      }
    ]
  };
  if (item.datePublished) schema['@graph'][1].datePublished = item.datePublished;
  if (item.dateModified) schema['@graph'][1].dateModified = item.dateModified;
  return JSON.stringify(schema).replaceAll('<', '\\u003c');
}

function collectionSchema(lang, updates) {
  const vi = lang === 'vi';
  const url = `${CANONICAL_ORIGIN}/${lang}/updates/`;
  return JSON.stringify({
    '@context': 'https://schema.org', '@graph': [
      { '@type': 'Person', '@id': `${CANONICAL_ORIGIN}/#person`, name: 'Nguyen Minh Triet', url: `${CANONICAL_ORIGIN}/` },
      { '@type': 'CollectionPage', '@id': `${url}#page`, url, name: vi ? 'Cập nhật' : 'Updates', about: { '@id': `${CANONICAL_ORIGIN}/#person` },
        mainEntity: { '@type': 'ItemList', itemListElement: updates.map((item, index) => ({ '@type': 'ListItem', position: index + 1, url: `${CANONICAL_ORIGIN}/${lang}/updates/${item.slug}/`, name: (item[lang] || (vi ? item.vi : item.en)).title })) } }
    ]
  }).replaceAll('<', '\\u003c');
}

async function renderUpdates(assets, updates) {
  const indexTemplate = await fs.readFile(path.join(templateRoot, 'updates-index.html'), 'utf8');
  const articleTemplate = await fs.readFile(path.join(templateRoot, 'update-article.html'), 'utf8');
  for (const lang of ALL_LANGS) {
    const vi = lang === 'vi';
    const hasPublished = updates.some((item) => Boolean(item.datePublished));
    const cards = updates.map((item) => {
      const content = item[lang] || (vi ? item.vi : item.en);
      return `<article class="card update-card"><img src="${item.cover}" alt="${escapeHtml(content.title)}" width="1600" height="900" loading="lazy"><div class="update-card-body"><span class="draft-label">${item.datePublished ? escapeHtml(item.datePublished) : (vi ? 'Bản nháp để duyệt' : 'Draft for preview')}</span><h3>${escapeHtml(content.title)}</h3><p>${escapeHtml(content.description)}</p><a class="text-link" href="/${lang}/updates/${item.slug}/">${vi ? 'Đọc cập nhật →' : 'Read update →'}</a></div></article>`;
    }).join('');
    const indexValues = {
      LANG: lang, OG_LOCALE: OG_LOCALE_MAP[lang] || 'en_US', OG_ALT_LOCALE: vi ? 'en_US' : 'vi_VN',
      ROBOTS: hasPublished ? 'index,follow,max-image-preview:large' : 'noindex,follow,max-image-preview:large',
      TITLE: vi ? 'Cập nhật | Nguyễn Minh Triết' : 'Updates | Nguyen Minh Triet',
      DESCRIPTION: vi ? 'Các bài viết về chiến lược giáo dục, sản phẩm số và vận hành thực tế.' : 'Long-form notes on education strategy, digital products, and practical operations.',
      CANONICAL: `${CANONICAL_ORIGIN}/${lang}/updates/`,
      SCHEMA: collectionSchema(lang, updates), SITE_CSS: assets.css, SITE_JS: assets.js,
      SKIP: vi ? 'Chuyển đến nội dung chính' : 'Skip to content', HEADER: header(lang), FOOTER: footer(lang),
      EYEBROW: vi ? 'Ghi chép từ công việc đang thực hiện' : 'Notes from work in progress',
      HEADING: vi ? 'Cập nhật' : 'Updates',
      INTRO: vi ? 'Các bài viết ghi lại bối cảnh, quyết định và cách tiếp cận phía sau sản phẩm và dự án.' : 'Long-form notes documenting the context, decisions, and approaches behind products and ventures.',
      LIST_LABEL: vi ? 'Danh sách cập nhật' : 'Update list', CARDS: cards
    };
    const indexOutput = path.join(outputRoot, lang, 'updates', 'index.html');
    await fs.mkdir(path.dirname(indexOutput), { recursive: true });
    await fs.writeFile(indexOutput, replaceTokens(indexTemplate, indexValues));

    for (const item of updates) {
      const content = item[lang] || (vi ? item.vi : item.en);
      const enUrl = `${CANONICAL_ORIGIN}/en/updates/${item.slug}/`;
      const viUrl = `${CANONICAL_ORIGIN}/vi/updates/${item.slug}/`;
      const canonical = `${CANONICAL_ORIGIN}/${lang}/updates/${item.slug}/`;
      const articleBody = content.sections.map((section) => `<section><h2>${escapeHtml(section.heading)}</h2>${section.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('')}</section>`).join('');
      const utm = new URL(item.ventureUrl);
      utm.searchParams.set('utm_source', 'minhtriet-online.pages.dev'); utm.searchParams.set('utm_medium', 'portfolio');
      utm.searchParams.set('utm_campaign', 'ivs_ecosystem'); utm.searchParams.set('utm_content', item.utmContent);
      const dateLabel = item.datePublished ? escapeHtml(item.datePublished) : (vi ? 'Bản nháp · Chưa có ngày công bố' : 'Draft · Publication date pending');
      const articleMeta = [item.datePublished ? `<meta property="article:published_time" content="${escapeHtml(item.datePublished)}">` : '', item.dateModified ? `<meta property="article:modified_time" content="${escapeHtml(item.dateModified)}">` : ''].filter(Boolean).join('\n  ');
      const values = {
        LANG: lang, SLUG: item.slug, ROBOTS: item.datePublished ? 'index,follow,max-image-preview:large' : 'noindex,follow,max-image-preview:large',
        DESCRIPTION: escapeHtml(content.description), CANONICAL: canonical, TITLE: escapeHtml(content.title),
        OG_IMAGE: `${CANONICAL_ORIGIN}${item.coverOg}`, OG_LOCALE: OG_LOCALE_MAP[lang] || 'en_US', OG_ALT_LOCALE: vi ? 'en_US' : 'vi_VN', ARTICLE_META: articleMeta,
        EN_URL: enUrl, VI_URL: viUrl, SITE_CSS: assets.css, SITE_JS: assets.js, SCHEMA: articleSchema(item, lang),
        SKIP: vi ? 'Chuyển đến nội dung chính' : 'Skip to content', HEADER: header(lang), FOOTER: footer(lang),
        HOME_LABEL: vi ? 'Trang chủ' : 'Home', UPDATES_LABEL: vi ? 'Cập nhật' : 'Updates', BREADCRUMB_CURRENT: escapeHtml(content.title),
        EYEBROW: escapeHtml(content.eyebrow), READING_TIME: escapeHtml(content.readingTime), DATE_LABEL: dateLabel,
        COVER: item.cover, COVER_ALT: escapeHtml(content.title), ARTICLE_BODY: articleBody,
        TAGS: item.tags.map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join(''), VENTURE_URL: escapeHtml(utm.toString()), CTA: escapeHtml(content.cta),
        BACK_TO_UPDATES: vi ? 'Quay lại trang Cập nhật' : 'Back to Updates'
      };
      const output = path.join(outputRoot, lang, 'updates', item.slug, 'index.html');
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.writeFile(output, replaceTokens(articleTemplate, values));
    }
  }
}

async function replaceAssetTokens(assets) {
  async function visit(directory) {
    for (const entry of (await fs.readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.name.endsWith('.html')) {
        const text = await fs.readFile(full, 'utf8');
        await fs.writeFile(full, replaceTokens(text, { SITE_CSS: assets.css, SITE_JS: assets.js }));
      }
    }
  }
  await visit(outputRoot);
}

async function loadProjects() {
  const raw = JSON.parse(await fs.readFile(path.join(contentRoot, 'projects-master.json'), 'utf8'));
  const seenIds = new Set();
  const seenSlugs = new Set();
  const visible = [];
  for (const project of raw.projects || []) {
    if (seenIds.has(project.id)) throw new Error(`Duplicate project id: ${project.id}`);
    if (seenSlugs.has(project.slug)) throw new Error(`Duplicate project slug: ${project.slug}`);
    seenIds.add(project.id);
    seenSlugs.add(project.slug);
    if (project.visibility === 'Hidden') continue;
    visible.push(project);
  }
  return { categories: raw.categories || [], projects: visible };
}

function hostFromUrl(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

function renderProjectCard(project, categoryMap, t, lang, projectsBase, options = {}) {
  const categoryName = t.categories?.[project.category]?.name || categoryMap.get(project.category)?.name || project.category;
  const statusLabel = t.statuses?.[project.status] || project.status;
  const shortDesc = t.projects?.[project.id] || project.shortDescription;
  const roleShort = (project.myRole || []).join(' · ');
  const archetype = options.archetype || project.cardArchetype || 'standard';
  const platformsStr = (project.platforms || []).join(',');
  const searchBlob = [project.name, shortDesc, categoryName, project.subcategory, roleShort, ...(project.technologies || []), ...(project.tags || []), project.packageId || ''].join(' ').toLowerCase();

  const tags = (project.technologies || []).slice(0, archetype === 'prototype' ? 2 : 4).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
  const actions = [];
  if (project.hasDetailPage) {
    actions.push(`<a class="btn btn-secondary btn-sm" href="${projectsBase}${escapeHtml(project.slug)}/">${escapeHtml(t.viewProject || 'View Project')}</a>`);
  }
  if (project.liveUrl) {
    const isExternal = project.liveUrl.startsWith('http');
    actions.push(`<a class="btn btn-primary btn-sm" href="${escapeHtml(project.liveUrl)}"${isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(t.visitWebsite || 'Visit Website ↗')}</a>`);
  }
  if (project.playStoreUrl) {
    actions.push(`<a class="btn btn-primary btn-sm" href="${escapeHtml(project.playStoreUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t.googlePlay || 'Google Play ↗')}</a>`);
  }

  let headerVisual = '';
  if (archetype === 'featured' && project.coverImage) {
    headerVisual = `<div class="project-card-media"><img src="${escapeHtml(project.coverImage)}" alt="${escapeHtml(project.name)}" width="1600" height="900" loading="lazy"></div>`;
  } else if (archetype === 'website' && project.liveUrl) {
    headerVisual = `<div class="project-browser-bar"><span class="browser-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="browser-domain">${escapeHtml(hostFromUrl(project.liveUrl))}</span></div>`;
  }

  const pkgLine = project.packageId
    ? `<p class="project-card-package"><code>${escapeHtml(project.packageId)}</code>${project.lastUpdated ? ` · ${escapeHtml(t.updatedLabel || 'Updated')} ${escapeHtml(project.lastUpdated)}` : ''}</p>`
    : '';

  const roleLine = archetype !== 'prototype' && roleShort
    ? `<p class="project-role-line"><strong>${escapeHtml(t.roleLabel || 'Role')}:</strong> ${escapeHtml(roleShort)}</p>`
    : '';

  const filterAttr = options.isSpotlight ? '' : ` data-filterable-card="true"`;

  return `<article class="card project-card project-card--${escapeHtml(archetype)}" id="${options.isSpotlight ? `feat-${escapeHtml(project.slug)}` : escapeHtml(project.slug)}"${filterAttr} data-project-category="${escapeHtml(project.category)}" data-project-status="${escapeHtml(project.status)}" data-project-platforms="${escapeHtml(platformsStr)}" data-project-search="${escapeHtml(searchBlob)}">
    ${headerVisual}
    <div class="project-card-body">
      <div class="project-card-meta">
        <span class="project-card-category">${escapeHtml(categoryName)}</span>
        <span class="status-badge ${statusBadgeClass(project.status)}">${escapeHtml(statusLabel)}</span>
      </div>
      <h3>${escapeHtml(project.name)}</h3>
      <p>${escapeHtml(shortDesc)}</p>
      ${pkgLine}
      ${roleLine}
      <div class="tag-list">${tags}</div>
      ${actions.length ? `<div class="project-card-actions">${actions.join('')}</div>` : ''}
    </div>
  </article>`;
}

function projectsCollectionSchema(projects, canonicalUrl) {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Person', '@id': `${CANONICAL_ORIGIN}/#person`, name: 'Nguyen Minh Triet', url: `${CANONICAL_ORIGIN}/` },
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#page`,
        url: canonicalUrl,
        name: 'Projects & Products | Minh Triết',
        about: { '@id': `${CANONICAL_ORIGIN}/#person` },
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: projects.filter((p) => p.hasDetailPage).map((p, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: `${CANONICAL_ORIGIN}/projects/${p.slug}/`,
            name: p.name
          }))
        }
      }
    ]
  }).replaceAll('<', '\\u003c');
}

function projectDetailSchema(project, canonicalUrl) {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Person', '@id': `${CANONICAL_ORIGIN}/#person`, name: 'Nguyen Minh Triet', url: `${CANONICAL_ORIGIN}/` },
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#page`,
        url: canonicalUrl,
        name: `${project.name} | Minh Triết`,
        description: project.shortDescription,
        about: { '@id': `${CANONICAL_ORIGIN}/#person` },
        author: { '@id': `${CANONICAL_ORIGIN}/#person` }
      }
    ]
  }).replaceAll('<', '\\u003c');
}

async function renderProjects(assets, projectsData) {
  const indexTemplate = await fs.readFile(path.join(templateRoot, 'projects-index.html'), 'utf8');
  const detailTemplate = await fs.readFile(path.join(templateRoot, 'project-detail.html'), 'utf8');
  const { categories, projects } = projectsData;
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const featuredProjects = projects.filter((p) => p.featuredOnHome);
  const primaryProjects = projects.filter((p) => p.category !== 'websites-client-projects' && p.category !== 'prototypes-internal-systems');
  const websiteProjects = projects.filter((p) => p.category === 'websites-client-projects');
  const prototypeProjects = projects.filter((p) => p.category === 'prototypes-internal-systems');
  const detailProjects = projects.filter((p) => p.hasDetailPage);

  const targets = [
    { lang: 'en', outBase: path.join(outputRoot, 'projects'), projectsBase: '/projects/', canonicalIndex: `${CANONICAL_ORIGIN}/projects/` },
    ...ALL_LANGS.map((lang) => ({ lang, outBase: path.join(outputRoot, lang, 'projects'), projectsBase: `/${lang}/projects/`, canonicalIndex: `${CANONICAL_ORIGIN}/${lang}/projects/` }))
  ];

  for (const target of targets) {
    const { lang, outBase, projectsBase, canonicalIndex } = target;
    const t = i18nAll[lang] || i18nAll.en;
    const ogLocale = OG_LOCALE_MAP[lang] || 'en_US';

    const categoryFilterButtons = categories
      .map((c) => `<button class="category-btn" type="button" data-project-category-filter="${escapeHtml(c.id)}">${escapeHtml(t.categories?.[c.id]?.name || c.name)}</button>`)
      .join('');

    const indexValues = {
      LANG: lang,
      OG_LOCALE: ogLocale,
      TITLE: escapeHtml(t.pageTitle),
      DESCRIPTION: escapeHtml(t.metaDescription),
      CANONICAL: canonicalIndex,
      HREFLANG_LINKS: buildHreflangLinks('/projects/'),
      SCHEMA: projectsCollectionSchema(projects, canonicalIndex),
      SITE_CSS: assets.css,
      SITE_JS: assets.js,
      HEADER: header(lang),
      FOOTER: footer(lang),
      SKIP: escapeHtml(t.skip),
      EYEBROW: escapeHtml(t.eyebrow),
      HERO_TITLE: escapeHtml(t.heroTitle),
      HERO_DESC: escapeHtml(t.heroDesc),
      ANDROID_SPOTLIGHT_LABEL: escapeHtml(t.androidSpotlightLabel),
      FILTER_ANDROID_BTN: escapeHtml(t.filterAndroidBtn),
      SEARCH_LABEL: escapeHtml(t.searchLabel),
      SEARCH_PLACEHOLDER: escapeHtml(t.searchPlaceholder),
      ALL_CATEGORIES: escapeHtml(t.allCategories),
      ALL_STATUSES: escapeHtml(t.allStatuses),
      ALL_PLATFORMS: escapeHtml(t.allPlatforms),
      STATUS_OPERATIONAL: escapeHtml(t.statuses?.Operational || 'Operational'),
      STATUS_PUBLIC: escapeHtml(t.statuses?.['Publicly Available'] || 'Publicly Available'),
      STATUS_IN_DEV: escapeHtml(t.statuses?.['In Development'] || 'In Development'),
      STATUS_PROTOTYPE: escapeHtml(t.statuses?.Prototype || 'Prototype'),
      STATUS_INTERNAL: escapeHtml(t.statuses?.Internal || 'Internal'),
      CATEGORY_FILTER_BUTTONS: categoryFilterButtons,
      SHOWING_COUNT: escapeHtml(t.showingCount),
      TOTAL_COUNT: String(projects.length),
      OF_COUNT: escapeHtml(t.ofCount),
      RESET_FILTERS: escapeHtml(t.resetFilters),
      HIGHLIGHTS_KICKER: escapeHtml(t.highlightsKicker),
      FEATURED_TITLE: escapeHtml(t.featuredTitle),
      FEATURED_INTRO: escapeHtml(t.featuredIntro),
      CATALOG_KICKER: escapeHtml(t.primaryCatalogKicker),
      CATALOG_TITLE: escapeHtml(t.primaryCatalogTitle),
      CATALOG_INTRO: escapeHtml(t.primaryCatalogIntro),
      WEBSITES_KICKER: escapeHtml(t.websitesKicker),
      WEBSITES_TITLE: escapeHtml(t.websitesTitle),
      WEBSITES_INTRO: escapeHtml(t.websitesIntro),
      EXPERIMENTS_KICKER: escapeHtml(t.experimentsKicker),
      EXPERIMENTS_TITLE: escapeHtml(t.experimentsTitle),
      EXPERIMENTS_INTRO: escapeHtml(t.experimentsIntro),
      EMPTY_TITLE: escapeHtml(t.emptyTitle),
      EMPTY_DESC: escapeHtml(t.emptyDesc),
      CONTACT_TITLE: escapeHtml(t.contactTitle),
      CONTACT_DESC: escapeHtml(t.contactDesc),
      CONTACT_BTN: escapeHtml(t.contactBtn),
      FEATURED_CARDS: featuredProjects.map((p) => renderProjectCard(p, categoryMap, t, lang, projectsBase, { archetype: 'featured', isSpotlight: true })).join(''),
      PRIMARY_CARDS: primaryProjects.map((p) => renderProjectCard(p, categoryMap, t, lang, projectsBase, { archetype: p.packageId ? 'android' : 'standard' })).join(''),
      WEBSITE_CARDS: websiteProjects.map((p) => renderProjectCard(p, categoryMap, t, lang, projectsBase, { archetype: 'website' })).join(''),
      PROTOTYPE_CARDS: prototypeProjects.map((p) => renderProjectCard(p, categoryMap, t, lang, projectsBase, { archetype: p.status === 'Internal' ? 'internal' : 'prototype' })).join('')
    };

    const projectsIndexOut = path.join(outBase, 'index.html');
    await fs.mkdir(path.dirname(projectsIndexOut), { recursive: true });
    await fs.writeFile(projectsIndexOut, replaceTokens(indexTemplate, indexValues));

    for (const project of detailProjects) {
      const categoryName = t.categories?.[project.category]?.name || categoryMap.get(project.category)?.name || project.category;
      const statusLabel = t.statuses?.[project.status] || project.status;
      const d = (project.details && (project.details[lang] || project.details.en)) || {};
      const roleDesc = (lang === 'vi' ? project.roleSummary?.vi : project.roleSummary?.en) || (project.myRole || []).join(' · ');
      const sections = [];

      if (d.overview) sections.push(`<section><h2>${escapeHtml(t.overviewHeading)}</h2><p>${escapeHtml(d.overview)}</p></section>`);
      if (d.context) sections.push(`<section><h2>${escapeHtml(t.contextHeading)}</h2><p>${escapeHtml(d.context)}</p></section>`);
      if (d.problem) sections.push(`<section><h2>${escapeHtml(t.problemHeading)}</h2><p>${escapeHtml(d.problem)}</p></section>`);
      if (Array.isArray(d.objectives) && d.objectives.length) {
        sections.push(`<section><h2>${escapeHtml(t.objectivesHeading)}</h2><ul class="project-detail-list">${d.objectives.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul></section>`);
      }
      if (roleDesc) {
        sections.push(`<section><h2>${escapeHtml(t.roleHeading)}</h2><p>${escapeHtml(roleDesc)}</p></section>`);
      }
      if (d.solution) sections.push(`<section><h2>${escapeHtml(t.solutionHeading)}</h2><p>${escapeHtml(d.solution)}</p></section>`);
      if (Array.isArray(d.features) && d.features.length) {
        sections.push(`<section><h2>${escapeHtml(t.featuresHeading)}</h2><ul class="project-detail-list">${d.features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul></section>`);
      }
      if (d.architecture || (project.technologies && project.technologies.length)) {
        const archText = d.architecture ? `<p>${escapeHtml(d.architecture)}</p>` : '';
        const techText = project.technologies?.length ? `<p><strong>${escapeHtml(t.technologiesLabel)}:</strong> ${escapeHtml(project.technologies.join(', '))}</p>` : '';
        sections.push(`<section><h2>${escapeHtml(t.techHeading)}</h2>${archText}${techText}</section>`);
      }
      if (d.implementation) {
        sections.push(`<section><h2>${escapeHtml(t.implementationHeading)}</h2><p>${escapeHtml(d.implementation)}</p></section>`);
      }
      sections.push(`<section><h2>${escapeHtml(t.statusHeading)}</h2><p>${escapeHtml(t.currentStatusPrefix)} <strong>${escapeHtml(statusLabel)}</strong> (${escapeHtml(project.projectType)}).${project.lastUpdated ? ` ${escapeHtml(t.lastUpdatedPrefix)} ${escapeHtml(project.lastUpdated)}.` : ''}</p></section>`);
      if (Array.isArray(project.evidence) && project.evidence.length) {
        sections.push(`<section><h2>${escapeHtml(t.evidenceHeading)}</h2><ul class="project-detail-list">${project.evidence.map((ev) => `<li>${escapeHtml(ev)}</li>`).join('')}</ul></section>`);
      }

      const facts = [];
      facts.push(`<span><strong>${escapeHtml(t.typeLabel)}:</strong> ${escapeHtml(project.projectType)}</span>`);
      if (project.myRole?.length) facts.push(`<span><strong>${escapeHtml(t.roleLabel)}:</strong> ${escapeHtml(project.myRole.join(', '))}</span>`);
      if (project.teamContext) facts.push(`<span><strong>${escapeHtml(t.teamContextLabel)}:</strong> ${escapeHtml(project.teamContext)}</span>`);
      if (project.platforms?.length) facts.push(`<span><strong>${escapeHtml(t.platformsLabel)}:</strong> ${escapeHtml(project.platforms.join(', '))}</span>`);
      if (project.packageId) facts.push(`<span><strong>${escapeHtml(t.packageLabel)}:</strong> <code>${escapeHtml(project.packageId)}</code></span>`);

      const actionLinks = [];
      if (project.liveUrl) {
        const isExt = project.liveUrl.startsWith('http');
        actionLinks.push(`<a class="btn btn-primary" href="${escapeHtml(project.liveUrl)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(t.visitWebsite)}</a>`);
      }
      if (project.playStoreUrl) {
        actionLinks.push(`<a class="btn btn-primary" href="${escapeHtml(project.playStoreUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t.googlePlay)}</a>`);
      }
      if (project.caseStudyUrl) {
        const csUrl = project.caseStudyUrl.replace(/^\/en\//, `/${lang}/`);
        actionLinks.push(`<a class="btn btn-secondary" href="${escapeHtml(csUrl)}">${escapeHtml(t.readCaseStudy)}</a>`);
      }
      if (project.githubUrl) {
        actionLinks.push(`<a class="btn btn-ghost" href="${escapeHtml(project.githubUrl)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>`);
      }

      const related = detailProjects
        .filter((other) => other.id !== project.id && (other.category === project.category || (other.tags || []).some((tg) => (project.tags || []).includes(tg))))
        .slice(0, 3);
      const relatedSection = related.length
        ? `<section class="section section-surface" aria-labelledby="related-projects-title"><div class="wrap"><div class="section-heading"><div><h2 id="related-projects-title">${escapeHtml(t.relatedHeading)}</h2></div></div><div class="projects-grid projects-grid--3">${related.map((r) => renderProjectCard(r, categoryMap, t, lang, projectsBase, { archetype: 'standard', isSpotlight: true })).join('')}</div></div></section>`
        : '';

      const coverHtml = project.coverImage
        ? `<figure class="article-cover wrap"><img src="${escapeHtml(project.coverImage)}" alt="${escapeHtml(project.name)}" width="1600" height="900" decoding="async" fetchpriority="high"></figure>`
        : '';
      const ogImage = project.coverImage
        ? `${CANONICAL_ORIGIN}${project.coverImage}`
        : `${CANONICAL_ORIGIN}/images/ventures/portfolio-og.webp`;

      const shortDesc = t.projects?.[project.id] || project.shortDescription;
      const canonicalDetail = `${CANONICAL_ORIGIN}${projectsBase}${project.slug}/`;
      const detailValues = {
        LANG: lang,
        OG_LOCALE: ogLocale,
        SLUG: project.slug,
        TITLE: `${escapeHtml(project.name)} | Minh Triết`,
        DESCRIPTION: escapeHtml(shortDesc),
        CANONICAL: canonicalDetail,
        HREFLANG_LINKS: buildHreflangLinks(`/projects/${project.slug}/`),
        OG_IMAGE: ogImage,
        SCHEMA: projectDetailSchema(project, canonicalDetail),
        SITE_CSS: assets.css,
        SITE_JS: assets.js,
        HEADER: header(lang),
        FOOTER: footer(lang),
        SKIP: escapeHtml(t.skip),
        HOME_LABEL: escapeHtml(t.homeLabel),
        PROJECTS_LABEL: escapeHtml(t.projectsLabel),
        PROJECTS_BASE: projectsBase,
        PROJECT_NAME: escapeHtml(project.name),
        CATEGORY_NAME: escapeHtml(categoryName),
        STATUS_LABEL: escapeHtml(statusLabel),
        STATUS_CLASS: statusBadgeClass(project.status),
        SHORT_DESCRIPTION: escapeHtml(shortDesc),
        FACTS_HTML: facts.join(''),
        COVER_HTML: coverHtml,
        DETAIL_SECTIONS: sections.join(''),
        TAGS: (project.technologies || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join(''),
        ACTION_LINKS: actionLinks.join(''),
        BACK_TO_PROJECTS: escapeHtml(t.backToProjects),
        RELATED_SECTION: relatedSection
      };

      const detailOut = path.join(outBase, project.slug, 'index.html');
      await fs.mkdir(path.dirname(detailOut), { recursive: true });
      await fs.writeFile(detailOut, replaceTokens(detailTemplate, detailValues));
    }
  }
  return detailProjects;
}

async function writeSitemaps(updates, projectsData, detailProjects) {
  const staticUrls = ALL_LANGS.map((lang) => [`/${lang}/`, '1.0'])
    .concat([['/projects/', '0.9'], ['/cv-online.html', '0.8'], ['/ivs-aitool.html', '0.7']])
    .concat(ALL_LANGS.map((lang) => [`/${lang}/projects/`, '0.9']));
  const published = updates.filter((item) => item.datePublished);
  const urls = [...staticUrls.map(([url, priority]) => ({ url, priority, lastmod: null }))];
  for (const project of detailProjects) {
    urls.push({ url: `/projects/${project.slug}/`, priority: '0.8', lastmod: project.lastUpdated || null });
    for (const lang of ALL_LANGS) urls.push({ url: `/${lang}/projects/${project.slug}/`, priority: '0.8', lastmod: project.lastUpdated || null });
  }
  for (const item of published) for (const lang of ALL_LANGS) urls.push({ url: `/${lang}/updates/${item.slug}/`, priority: '0.8', lastmod: item.dateModified || item.datePublished });
  if (published.length) for (const lang of ALL_LANGS) urls.push({ url: `/${lang}/updates/`, priority: '0.9', lastmod: published.map((item) => item.dateModified || item.datePublished).sort().at(-1) });
  const body = urls.map((entry) => `  <url>\n    <loc>${CANONICAL_ORIGIN}${entry.url}</loc>${entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : ''}\n    <priority>${entry.priority}</priority>\n  </url>`).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  await fs.writeFile(path.join(outputRoot, 'sitemap.xml'), xml);
  await fs.writeFile(path.join(outputRoot, 'sitemap-multilingual.xml'), xml);
}

async function writeRedirects() {
  const redirects = [
    '/updates /en/updates/ 301',
    '/updates/ /en/updates/ 301',
    '/updates/:slug /en/updates/:slug/ 301',
    '/updates/:slug/ /en/updates/:slug/ 301',
    ...ALL_LANGS.map((lang) => `/${lang} /${lang}/ 301`)
  ].join('\n') + '\n';
  await fs.writeFile(path.join(outputRoot, '_redirects'), redirects);
}

async function writeManifest() {
  const records = [];
  async function visit(directory) {
    for (const entry of (await fs.readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.name !== 'build-manifest.json') {
        const data = await fs.readFile(full);
        records.push({ path: path.relative(outputRoot, full).replaceAll('\\', '/'), bytes: data.length, sha256: sha(data) });
      }
    }
  }
  await visit(outputRoot);
  await fs.writeFile(path.join(outputRoot, 'build-manifest.json'), `${JSON.stringify({ version: 1, files: records }, null, 2)}\n`);
}

await assertSourceAllowlist();
await cleanOutput();
await copyTree(sourceRoot, outputRoot);
const projectsData = await loadProjects();
await renderHomePages(projectsData);
await fs.cp(contentRoot, path.join(outputRoot, 'content'), { recursive: true });
const assets = await fingerprintAssets();

const updates = await loadUpdates();
await renderUpdates(assets, updates);
const detailProjects = await renderProjects(assets, projectsData);
await replaceAssetTokens(assets);
await writeSitemaps(updates, projectsData, detailProjects);
await writeRedirects();
await writeManifest();

const validation = spawnSync(process.execPath, [path.join(root, 'scripts', 'validate-site.mjs')], { stdio: 'inherit' });
if (validation.status !== 0) process.exit(validation.status || 1);
console.log(`Built ${updates.length} multilingual updates and ${detailProjects.length} project detail pages into ${path.relative(root, outputRoot)}.`);
