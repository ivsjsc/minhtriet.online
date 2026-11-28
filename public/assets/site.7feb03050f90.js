(() => {
  const CANONICAL_ORIGIN = 'https://minhtriet-online.pages.dev';
  const supported = ['en', 'vi', 'de', 'es', 'fr', 'ja', 'ko', 'ru', 'th', 'zh'];
  const htmlLangMap = { zh: 'zh-Hans' };
  const rootEl = document.documentElement;

  /* 1. Adaptive Theme Controller (System / Light / Dark) */
  const THEME_KEY = 'mt_theme';
  const themeSelects = document.querySelectorAll('[data-theme-select]');
  const mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  const readStoredTheme = () => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return ['system', 'light', 'dark'].includes(saved) ? saved : 'light';
    } catch { return 'light'; }
  };

  const applyTheme = (mode, persist = false) => {
    const valid = ['system', 'light', 'dark'].includes(mode) ? mode : 'light';
    const resolved = valid === 'system' ? (mediaDark?.matches ? 'dark' : 'light') : valid;
    rootEl.dataset.theme = resolved;
    rootEl.dataset.themeMode = valid;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', resolved === 'dark' ? '#1b1f23' : '#0a66c2');
    themeSelects.forEach((sel) => { sel.value = valid; });
    if (persist) {
      try { localStorage.setItem(THEME_KEY, valid); } catch {}
    }
  };

  applyTheme(readStoredTheme(), false);
  themeSelects.forEach((sel) => sel.addEventListener('change', (e) => applyTheme(e.target.value, true)));
  if (mediaDark) {
    const onSystemChange = () => {
      if ((rootEl.dataset.themeMode || 'system') === 'system') applyTheme('system', false);
    };
    if (mediaDark.addEventListener) mediaDark.addEventListener('change', onSystemChange);
    else if (mediaDark.addListener) mediaDark.addListener(onSystemChange);
  }

  /* 2. Floating Action Buttons & Scroll-to-Top */
  const scrollTopBtn = document.getElementById('scrollTopBtn');
  const contactFab = document.getElementById('contactFab');
  const fabActions = contactFab?.closest('.fab-actions');
  if (contactFab && fabActions) {
    contactFab.addEventListener('click', () => {
      const open = fabActions.classList.toggle('is-open');
      contactFab.setAttribute('aria-expanded', String(open));
      contactFab.setAttribute('aria-label', open ? 'Close social links' : 'Open social links');
    });
    fabActions.querySelectorAll('.fab-social-link').forEach((link) => link.addEventListener('click', () => {
      fabActions.classList.remove('is-open');
      contactFab.setAttribute('aria-expanded', 'false');
    }));
  }
  if (scrollTopBtn) {
    const onScroll = () => scrollTopBtn.classList.toggle('is-visible', window.scrollY > 300);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    scrollTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  /* 3. Localization & Language Switcher (Isolated from Theme) */
  const firstSegment = () => location.pathname.split('/').filter(Boolean)[0] || 'en';
  const currentLang = supported.includes(firstSegment())
    ? firstSegment()
    : (supported.includes(document.body.dataset.pageLang) ? document.body.dataset.pageLang : 'en');

  const targetForLanguage = (lang) => {
    const type = document.body.dataset.pageType;
    const slug = document.body.dataset.pageSlug;
    if (type === 'update-article' && slug) return `/${lang}/updates/${slug}/`;
    if (type === 'updates-index') return `/${lang}/updates/`;
    if (type === 'project-detail' && slug) return `/${lang}/projects/${slug}/`;
    if (type === 'projects-index') return `/${lang}/projects/`;
    return `/${lang}/`;
  };

  const loadDictionary = (lang) => {
    if (window[`translations_${lang}`]) return Promise.resolve(window[`translations_${lang}`]);
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `/lang/${lang}.js`;
      script.onload = () => resolve(window[`translations_${lang}`] || {});
      script.onerror = reject;
      document.head.appendChild(script);
    });
  };

  const applyHomeLanguage = async (lang) => {
    if (document.body.dataset.pageType !== 'home') return;
    const english = await loadDictionary('en');
    const selected = lang === 'en' ? english : await loadDictionary(lang).catch(() => ({}));
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      const enOnly = lang !== 'en' && lang !== 'vi' && el.closest('[data-en-vi-content]');
      const value = enOnly ? english[key] : (selected[key] ?? english[key]);
      if (typeof value === 'string') el.textContent = value;
    });
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      const key = el.dataset.i18nAlt;
      const enOnly = lang !== 'en' && lang !== 'vi' && el.closest('[data-en-vi-content]');
      const value = enOnly ? english[key] : (selected[key] ?? english[key]);
      if (typeof value === 'string') el.setAttribute('alt', value);
    });
    const title = selected.page_title ?? english.page_title;
    const desc = selected.meta_description ?? english.meta_description;
    if (title) document.title = title;
    if (desc) {
      document.querySelector('meta[name="description"]')?.setAttribute('content', desc);
      document.querySelector('meta[property="og:description"]')?.setAttribute('content', desc);
    }
    const localizedUrl = `${CANONICAL_ORIGIN}/${lang}/`;
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', localizedUrl);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', localizedUrl);
    document.querySelectorAll('[data-localized-update]').forEach((link) => {
      link.href = `/${lang}/updates/${link.dataset.localizedUpdate}/`;
    });
    document.querySelectorAll('[data-localized-updates-index]').forEach((link) => {
      link.href = `/${lang}/updates/`;
    });
  };

  const languageSelect = document.querySelector('[data-language-select]');
  if (languageSelect) {
    languageSelect.value = currentLang;
    languageSelect.addEventListener('change', (e) => {
      const next = e.target.value;
      try { localStorage.setItem('site_lang', next); } catch {}
      location.assign(targetForLanguage(next));
    });
  }

  /* 4. Mobile Navigation */
  const menuButton = document.querySelector('[data-menu-button]');
  const mobileNav = document.querySelector('[data-mobile-nav]');
  if (menuButton && mobileNav) {
    menuButton.addEventListener('click', () => {
      const open = menuButton.getAttribute('aria-expanded') === 'true';
      menuButton.setAttribute('aria-expanded', String(!open));
      mobileNav.classList.toggle('is-open', !open);
    });
    mobileNav.addEventListener('click', (e) => {
      if (!e.target.closest('a')) return;
      menuButton.setAttribute('aria-expanded', 'false');
      mobileNav.classList.remove('is-open');
    });
  }

  rootEl.lang = htmlLangMap[currentLang] || currentLang;
  applyHomeLanguage(currentLang).catch(() => {});

  /* 5. CV Dropdown */
  const closeAllDropdowns = () => {
    document.querySelectorAll('.cv-dropdown.is-open').forEach((dd) => {
      dd.classList.remove('is-open');
      dd.querySelector('.btn-cv-dropdown')?.setAttribute('aria-expanded', 'false');
    });
  };
  document.querySelectorAll('.cv-dropdown').forEach((dd) => {
    const btn = dd.querySelector('.btn-cv-dropdown');
    if (!btn) return;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = dd.classList.contains('is-open');
      closeAllDropdowns();
      dd.classList.toggle('is-open', !wasOpen);
      btn.setAttribute('aria-expanded', String(!wasOpen));
    });
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.cv-dropdown')) closeAllDropdowns(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllDropdowns(); });

  /* 6. Experience Timeline Accordion */
  const expCards = document.querySelectorAll('[data-exp-card]');
  const toggleAllExpBtn = document.getElementById('toggleAllExpBtn');
  if (expCards.length) {
    const isVi = () => rootEl.lang.startsWith('vi') || currentLang === 'vi';
    const labelFor = (key) => {
      const vi = isVi();
      const dict = (vi ? window.translations_vi : window.translations_en) || {};
      const fb = {
        exp_expand: vi ? 'Mở rộng' : 'Expand',
        exp_collapse: vi ? 'Thu gọn' : 'Collapse',
        exp_expand_all: vi ? 'Mở rộng tất cả' : 'Expand all',
        exp_collapse_all: vi ? 'Thu gọn tất cả' : 'Collapse all'
      };
      return dict[key] || fb[key] || '';
    };
    const updateAllBtn = () => {
      if (!toggleAllExpBtn) return;
      const allOpen = [...expCards].every((c) => c.classList.contains('is-expanded'));
      toggleAllExpBtn.setAttribute('aria-expanded', String(allOpen));
      const span = toggleAllExpBtn.querySelector('.toggle-all-text');
      if (span) span.textContent = labelFor(allOpen ? 'exp_collapse_all' : 'exp_expand_all');
    };
    const toggleCard = (card, force) => {
      const open = force !== undefined ? force : !card.classList.contains('is-expanded');
      card.classList.toggle('is-expanded', open);
      card.querySelector('.timeline-card-header')?.setAttribute('aria-expanded', String(open));
      card.querySelector('.btn-exp-toggle')?.setAttribute('aria-expanded', String(open));
      card.querySelector('.timeline-details')?.setAttribute('aria-hidden', String(!open));
      const span = card.querySelector('.exp-toggle-label');
      if (span) span.textContent = labelFor(open ? 'exp_collapse' : 'exp_expand');
      updateAllBtn();
    };
    expCards.forEach((card) => {
      const hdr = card.querySelector('.timeline-card-header');
      if (!hdr) return;
      hdr.addEventListener('click', () => toggleCard(card));
      hdr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCard(card); }
      });
    });
    toggleAllExpBtn?.addEventListener('click', () => {
      const allOpen = [...expCards].every((c) => c.classList.contains('is-expanded'));
      expCards.forEach((c) => toggleCard(c, !allOpen));
    });
  }

  /* 7. Master Product Portfolio Dynamic Filtering */
  const portfolioBox = document.getElementById('portfolioContainer');
  if (portfolioBox) {
    (async () => {
      let data = [];
      try {
        const res = await fetch('/content/PROJECT_PORTFOLIO_MASTER.json');
        if (res.ok) data = await res.json();
      } catch {}
      if (!data.length) return;

      let tier = 'featured';
      let category = 'all';
      const tabBtns = document.querySelectorAll('[data-portfolio-tab]');
      const catFilter = document.getElementById('portfolioCategoryFilter');
      const catBtns = document.querySelectorAll('[data-category]');
      const getLang = () => (rootEl.lang.startsWith('vi') || currentLang === 'vi') ? 'vi' : 'en';

      const render = () => {
        const lang = getLang();
        let list = data.filter((item) => item.tier === tier);
        if (tier === 'full' && category !== 'all') {
          list = data.filter((item) => item.category === category);
        }
        catFilter?.classList.toggle('hidden', tier !== 'full');
        if (!list.length) {
          portfolioBox.innerHTML = `<p style="grid-column:1/-1;text-align:center;color:var(--color-text-secondary);padding:20px">${lang === 'vi' ? 'Không có dự án phù hợp.' : 'No matching projects.'}</p>`;
          return;
        }
        portfolioBox.innerHTML = list.map((item, idx) => {
          const title = lang === 'vi' ? item.title_vi : item.title_en;
          const desc = lang === 'vi' ? item.desc_vi : item.desc_en;
          const role = lang === 'vi' ? item.role_vi : item.role_en;
          const contrib = lang === 'vi' ? item.contributions_vi : item.contributions_en;
          const badgeCls = item.tier === 'business' ? 'badge-status-business' : (item.tier === 'labs' ? 'badge-status-prototype' : '');
          const tags = (item.tags || []).map((t) => `<span class="tag">${t}</span>`).join('');
          const metric = item.highlight_metric ? `<div class="portfolio-highlight-metric">${item.highlight_metric}</div>` : '';
          const gh = item.github_repo ? `<a class="portfolio-link-btn" href="https://github.com/${item.github_repo}" target="_blank" rel="noopener noreferrer">Code</a>` : '';
          const live = item.live_url ? `<a class="portfolio-link-btn" href="${item.live_url}" target="_blank" rel="noopener noreferrer">Live ↗</a>` : '';
          return `<article class="portfolio-item-card">
            <div class="portfolio-card-header"><span class="card-index">${String(idx + 1).padStart(2, '0')}</span><span class="portfolio-badge-status ${badgeCls}">${item.status || 'Active'}</span></div>
            <h3>${title}</h3>
            <p class="eyebrow" style="margin:4px 0 6px">${item.category} · ${item.subcategory}</p>
            <p style="font-size:13px;color:var(--color-text-secondary);line-height:1.5">${desc}</p>
            <div class="role-block"><strong>${lang === 'vi' ? 'Vai trò:' : 'Role:'}</strong><span style="color:var(--color-text-secondary)">${role} — ${contrib}</span></div>
            ${metric}
            <div class="tag-list">${tags}</div>
            <div class="portfolio-footer-meta"><span>${item.period || '2024'}</span><div class="portfolio-links">${gh}${live}</div></div>
          </article>`;
        }).join('');
      };

      tabBtns.forEach((btn) => btn.addEventListener('click', () => {
        tabBtns.forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        tier = btn.dataset.portfolioTab;
        render();
      }));
      catBtns.forEach((btn) => btn.addEventListener('click', () => {
        catBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        category = btn.dataset.category;
        render();
      }));
      render();
    })();
  }

  /* 8. Projects Status Filter (/projects) */
  const statusFilterBtns = document.querySelectorAll('[data-project-status-filter]');
  if (statusFilterBtns.length) {
    const cards = document.querySelectorAll('.project-card[data-project-status]');
    const sections = document.querySelectorAll('[data-project-section]');
    statusFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.projectStatusFilter;
        statusFilterBtns.forEach((b) => b.classList.toggle('active', b === btn));
        cards.forEach((card) => {
          const match = target === 'all' || card.dataset.projectStatus === target;
          card.classList.toggle('hidden', !match);
        });
        sections.forEach((sec) => {
          const visibleCards = sec.querySelectorAll('.project-card:not(.hidden)');
          sec.classList.toggle('hidden', target !== 'all' && visibleCards.length === 0);
        });
      });
    });
  }

  /* 9. Service Worker */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
})();
