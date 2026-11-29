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
      const value = selected[key] ?? english[key];
      if (typeof value === 'string') el.textContent = value;
    });
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      const key = el.dataset.i18nAlt;
      const value = selected[key] ?? english[key];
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

  /* 7. Projects Hub Multi-Filter, Search & Query Param Sync (/projects) */
  const filterCards = document.querySelectorAll('[data-filterable-card="true"]');
  if (filterCards.length) {
    const searchInput = document.querySelector('[data-project-search]');
    const statusSel = document.querySelector('[data-project-status-select]');
    const platformSel = document.querySelector('[data-project-platform-select]');
    const catBtns = document.querySelectorAll('[data-project-category-filter]');
    const quickPlatformBtns = document.querySelectorAll('[data-quick-platform]');
    const resetBtns = document.querySelectorAll('[data-project-reset]');
    const sections = document.querySelectorAll('[data-project-section]');
    const featuredSection = document.querySelector('[data-featured-section]');
    const emptyState = document.querySelector('[data-project-empty]');
    const countNum = document.querySelector('[data-project-count-num]');

    const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const state = { category: 'all', status: 'all', platform: 'all', q: '' };

    const readParams = () => {
      const sp = new URLSearchParams(location.search);
      if (sp.get('category')) state.category = sp.get('category');
      if (sp.get('status')) state.status = sp.get('status');
      if (sp.get('platform')) state.platform = sp.get('platform');
      if (sp.get('q')) state.q = sp.get('q');
      if (searchInput) searchInput.value = state.q;
      if (statusSel) statusSel.value = state.status;
      if (platformSel) platformSel.value = state.platform;
      catBtns.forEach((b) => b.classList.toggle('active', b.dataset.projectCategoryFilter === state.category));
    };

    const syncUrl = () => {
      const sp = new URLSearchParams();
      if (state.category !== 'all') sp.set('category', state.category);
      if (state.status !== 'all') sp.set('status', state.status);
      if (state.platform !== 'all') sp.set('platform', state.platform);
      if (state.q.trim()) sp.set('q', state.q.trim());
      const qs = sp.toString();
      history.replaceState(null, '', qs ? `${location.pathname}?${qs}` : location.pathname);
    };

    const applyFilters = () => {
      const qFold = fold(state.q.trim());
      const isFiltered = state.category !== 'all' || state.status !== 'all' || state.platform !== 'all' || Boolean(qFold);
      let visibleCount = 0;

      filterCards.forEach((card) => {
        const catOk = state.category === 'all' || card.dataset.projectCategory === state.category;
        const statusOk = state.status === 'all' || card.dataset.projectStatus === state.status;
        const plats = (card.dataset.projectPlatforms || '').split(',');
        const platOk = state.platform === 'all' || plats.includes(state.platform);
        const searchOk = !qFold || fold(card.dataset.projectSearch).includes(qFold);
        const show = catOk && statusOk && platOk && searchOk;
        card.classList.toggle('hidden', !show);
        if (show) visibleCount += 1;
      });

      sections.forEach((sec) => {
        const hasVisible = sec.querySelectorAll('[data-filterable-card="true"]:not(.hidden)').length > 0;
        sec.classList.toggle('hidden', !hasVisible);
      });
      if (featuredSection) featuredSection.classList.toggle('hidden', isFiltered);
      if (emptyState) emptyState.classList.toggle('hidden', visibleCount > 0);
      if (countNum) countNum.textContent = String(visibleCount);
      resetBtns.forEach((b) => b.classList.toggle('hidden', !isFiltered));
      syncUrl();
    };

    catBtns.forEach((btn) => btn.addEventListener('click', () => {
      state.category = btn.dataset.projectCategoryFilter;
      catBtns.forEach((b) => b.classList.toggle('active', b === btn));
      applyFilters();
    }));
    statusSel?.addEventListener('change', (e) => { state.status = e.target.value; applyFilters(); });
    platformSel?.addEventListener('change', (e) => { state.platform = e.target.value; applyFilters(); });
    searchInput?.addEventListener('input', (e) => { state.q = e.target.value; applyFilters(); });
    quickPlatformBtns.forEach((btn) => btn.addEventListener('click', () => {
      state.platform = btn.dataset.quickPlatform;
      if (platformSel) platformSel.value = state.platform;
      applyFilters();
      document.getElementById('projects-catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    resetBtns.forEach((btn) => btn.addEventListener('click', () => {
      state.category = 'all'; state.status = 'all'; state.platform = 'all'; state.q = '';
      if (searchInput) searchInput.value = '';
      if (statusSel) statusSel.value = 'all';
      if (platformSel) platformSel.value = 'all';
      catBtns.forEach((b) => b.classList.toggle('active', b.dataset.projectCategoryFilter === 'all'));
      applyFilters();
    }));

    readParams();
    applyFilters();
  }

  /* 9. Service Worker */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
})();
