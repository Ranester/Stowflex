#!/usr/bin/env node
// Zero-dependency static blog builder.
//
// Reads Markdown posts from content/blog/*.md (edited via the Decap CMS at
// /admin, which commits straight to this folder) and generates:
//   - blog/<slug>.html   one real static page per post (good for SEO + link
//                        previews on LinkedIn/WhatsApp/etc.)
//   - blog.html          the listing page
//   - feed.xml           an RSS feed
//   - sitemap.xml         regenerated to include every post
//
// Runs on Netlify's build servers (`node build-blog.js`), not locally — no
// npm install required since it only uses Node's built-in `fs`/`path`.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const POSTS_DIR = path.join(ROOT, 'content', 'blog');
const BLOG_OUT_DIR = path.join(ROOT, 'blog');
const SITE_URL = 'https://www.stowflex.com';
const SITE_NAME = 'StowFlex by StowNest';

// ---------------------------------------------------------------------------
// Markdown / frontmatter parsing (pure regex, no dependencies)
// ---------------------------------------------------------------------------

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) return { data: {}, body: raw };
  const yaml = m[1];
  const body = m[2];
  const data = {};
  yaml.split(/\r?\n/).forEach((line) => {
    if (!line.trim()) return;
    const idx = line.indexOf(':');
    if (idx === -1) return;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      data[key] = val.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    } else {
      data[key] = val.replace(/^["']|["']$/g, '');
    }
  });
  return { data, body };
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inline(text) {
  text = escapeHtml(text);
  text = text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" loading="lazy">');
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
  return text;
}

function markdownToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { html.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`); i++; continue; }

    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^>\s?/, '')); i++; }
      html.push(`<blockquote><p>${inline(quote.join(' '))}</p></blockquote>`);
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) { items.push(lines[i].replace(/^[-*]\s+/, '')); i++; }
      html.push(`<ul>${items.map((it) => `<li>${inline(it)}</li>`).join('')}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\d+\.\s+/, '')); i++; }
      html.push(`<ol>${items.map((it) => `<li>${inline(it)}</li>`).join('')}</ol>`);
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s|^[-*]\s|^\d+\.\s|^>\s?/.test(lines[i])) { para.push(lines[i]); i++; }
    html.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return html.join('\n');
}

function readingTime(md) {
  const words = md.trim().split(/\s+/).length;
  return Math.max(1, Math.round(words / 200));
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' });
}

// ---------------------------------------------------------------------------
// Shared page chrome (kept in sync with index.html / about.html / etc.)
// ---------------------------------------------------------------------------

function headerHtml(current) {
  return `<header class="site-header">
  <div class="nav-row">
    <a class="brand" href="../index.html" aria-label="StowFlex home">
      <img src="../assets/img/logo.png" alt="StowFlex by StowNest" width="132" height="39">
    </a>
    <nav class="primary-nav" aria-label="Primary">
      <a href="../index.html"${current === 'home' ? ' aria-current="page"' : ''}>Home</a>
      <a href="../about.html"${current === 'about' ? ' aria-current="page"' : ''}>About Us</a>
      <div class="nav-dropdown">
        <a href="../services.html"${current === 'services' ? ' aria-current="page"' : ''}>Services</a>
        <div class="nav-dropdown-menu">
          <a href="../services-ecommerce-fulfillment.html">E-commerce Fulfillment Services</a>
          <a href="../services-warehousing-distribution.html">Warehousing &amp; Distribution Services</a>
          <a href="../services-logistics.html">3PL Logistics Services (FTL/PTL)</a>
          <a href="../services-asset-storage.html">Asset Storage Solutions (Non-Performing Assets)</a>
        </div>
      </div>
      <a href="../case-studies.html"${current === 'case-studies' ? ' aria-current="page"' : ''}>Case Studies</a>
      <a href="../blog.html"${current === 'blog' ? ' aria-current="page"' : ''}>Blog</a>
      <a href="../faq.html"${current === 'faq' ? ' aria-current="page"' : ''}>FAQ</a>
      <a href="../faq.html#contact-form"${current === 'contact' ? ' aria-current="page"' : ''}>Contact Us</a>
    </nav>
    <div class="header-actions">
      <a class="btn btn-primary header-cta" data-lead-modal-trigger href="../faq.html#contact-form">Get Free Consultation</a>
      <button class="nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-menu">
        <svg class="icon" aria-hidden="true"><use href="#i-menu"></use></svg>
      </button>
    </div>
  </div>
  <div class="mobile-drawer" id="mobile-menu">
    <nav aria-label="Mobile">
      <a href="../index.html">Home</a>
      <a href="../about.html">About Us</a>
      <a href="../services.html">Services</a>
      <a class="mobile-subnav" href="../services-ecommerce-fulfillment.html">E-commerce Fulfillment</a>
      <a class="mobile-subnav" href="../services-warehousing-distribution.html">Warehousing &amp; Distribution</a>
      <a class="mobile-subnav" href="../services-logistics.html">3PL Logistics (FTL/PTL)</a>
      <a class="mobile-subnav" href="../services-asset-storage.html">Asset Storage Solutions</a>
      <a href="../case-studies.html">Case Studies</a>
      <a href="../blog.html">Blog</a>
      <a href="../faq.html">FAQ</a>
      <a href="../faq.html#contact-form">Contact Us</a>
      <a class="btn btn-primary btn-block" data-lead-modal-trigger href="../faq.html#contact-form">Get Free Consultation</a>
    </nav>
  </div>
</header>`;
}

function footerHtml() {
  return `<footer class="site-footer">
  <div class="container footer-grid">
    <div>
      <img class="footer-logo" src="../assets/img/logo.png" alt="StowFlex by StowNest" width="120" height="35">
      <p style="margin-top:var(--sp-sm)">Intelligent warehousing and logistics solutions for the modern enterprise.</p>
    </div>
    <div>
      <h4>Company</h4>
      <nav><a href="../privacy-policy.html">Privacy Policy</a><a href="../terms-of-service.html">Terms of Service</a></nav>
    </div>
    <div>
      <h4>Contact</h4>
      <nav class="footer-contact">
        <a href="tel:+918088887750"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-phone"></use></svg> +91 80888 87750</a>
        <a href="mailto:orders@stownest.com"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-mail"></use></svg> orders@stownest.com</a>
        <a href="https://maps.app.goo.gl/LbSx1tEgiRTieB6C6" target="_blank" rel="noopener"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-pin"></use></svg> #31, 1st A Main Road, Yelahanka Satellite Town, Bangalore - 560064</a>
      </nav>
    </div>
    <div>
      <h4>Stay Connected</h4>
      <div class="footer-social">
        <a href="https://www.linkedin.com/company/stowflex/" target="_blank" rel="noopener" aria-label="LinkedIn"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-linkedin"></use></svg></a>
        <a href="https://x.com/stowflex" target="_blank" rel="noopener" aria-label="X (Twitter)"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-x"></use></svg></a>
        <a href="https://www.instagram.com/stowflex/" target="_blank" rel="noopener" aria-label="Instagram"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-instagram"></use></svg></a>
      </div>
    </div>
  </div>
  <p class="footer-bottom">&copy; <span id="copyright-year">2024</span> StowFlex by StowNest. All rights reserved.</p>
</footer>`;
}

function iconSpriteHtml() {
  return `<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">
<defs>
<symbol id="i-menu" viewBox="0 0 24 24"><path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17"/></symbol>
<symbol id="i-close" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19"/></symbol>
<symbol id="i-globe" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.8 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.8-3.8-9S9.5 5.6 12 3Z"/></symbol>
<symbol id="i-share" viewBox="0 0 24 24"><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="5.5" r="2.6"/><circle cx="18" cy="18.5" r="2.6"/><path d="m8.3 10.8 7.4-4.1M8.3 13.2l7.4 4.1"/></symbol>
<symbol id="i-chevron-right" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></symbol>
<symbol id="i-arrow-left" viewBox="0 0 24 24"><path d="M20 12H4M10 6l-6 6 6 6"/></symbol>
<symbol id="i-mail" viewBox="0 0 24 24"><rect x="2.5" y="4.5" width="19" height="15" rx="1.5"/><path d="m3 6 9 7 9-7"/></symbol>
<symbol id="i-file" viewBox="0 0 24 24"><path d="M6 2.5h9L20 7.5V21.5H6z"/><path d="M15 2.5V8h5"/><path d="M9 13h6M9 17h6"/></symbol>
<symbol id="i-link" viewBox="0 0 24 24"><path d="M9 15l6-6M8 12l-2.5 2.5a3.5 3.5 0 0 0 5 5L13 17M16 12l2.5-2.5a3.5 3.5 0 0 0-5-5L11 7"/></symbol>
<symbol id="i-chevron-down" viewBox="0 0 24 24"><path d="m5 8.5 7 7 7-7"/></symbol>
<symbol id="i-check-circle" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8.3 12.3 2.4 2.4 5-5.2"/></symbol>
<symbol id="i-phone" viewBox="0 0 24 24"><path d="M5 3h3.5l1.5 5-2.3 1.7a12 12 0 0 0 6.6 6.6L15.5 14l5 1.5V19a2 2 0 0 1-2.2 2C10 20.5 3.5 14 3 5.2A2 2 0 0 1 5 3Z"/></symbol>
<symbol id="i-pin" viewBox="0 0 24 24"><path d="M12 21s7-6.3 7-11.5A7 7 0 0 0 5 9.5C5 14.7 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.4"/></symbol>
<symbol id="i-linkedin" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M4.98 3.5a2 2 0 1 0 .02 4 2 2 0 0 0-.02-4zM3.5 8.75h3v11.75h-3V8.75zM9.5 8.75h2.88v1.6h.04c.4-.76 1.38-1.6 2.85-1.6 3.05 0 3.61 2 3.61 4.6v6.9h-3v-6.12c0-1.46-.03-3.34-2.04-3.34-2.04 0-2.35 1.6-2.35 3.24v6.22h-3V8.75z"/></symbol>
<symbol id="i-x" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M17.53 3h3.2l-7 8 8.24 10h-6.45l-5.05-6.6L4.5 21H1.3l7.5-8.55L1 3h6.6l4.56 6.02L17.53 3zm-1.12 16.17h1.77L7.7 4.73H5.8l10.6 14.44z"/></symbol>
<symbol id="i-instagram" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none"/></symbol>
</defs>
</svg>`;
}

function leadModalHtml() {
  return `<div class="lead-modal-overlay" id="lead-modal" role="dialog" aria-modal="true" aria-labelledby="lead-modal-title" hidden>
  <div class="lead-modal">
    <button class="lead-modal-close" type="button" aria-label="Close"><svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg></button>
    <div class="lead-modal-header">
      <div class="lead-modal-icon"><svg class="icon" aria-hidden="true"><use href="#i-check-circle"></use></svg></div>
      <h2 id="lead-modal-title">Get a Free Consultation</h2>
      <p>Tell us what you need &mdash; our team responds within 1 business day.</p>
    </div>
    <div class="lead-modal-body">
      <form data-lead-form name="quick-consultation" method="POST" action="/thank-you.html" data-netlify="true" data-netlify-honeypot="bot-field" novalidate>
        <input type="hidden" name="form-name" value="quick-consultation">
        <p class="visually-hidden"><label>Leave this field blank: <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>
        <div class="field-row cols-2">
          <div class="field">
            <label for="modal-name">Full Name</label>
            <input id="modal-name" name="name" type="text" placeholder="John Doe" required>
            <span class="field-error"></span>
          </div>
          <div class="field">
            <label for="modal-email">Work Email</label>
            <input id="modal-email" name="email" type="email" placeholder="john@company.com" required>
            <span class="field-error"></span>
          </div>
        </div>
        <div class="field-row cols-2">
          <div class="field">
            <label for="modal-phone">Phone</label>
            <input id="modal-phone" name="phone" type="tel" placeholder="+91 98765 43210" required>
            <span class="field-error"></span>
          </div>
          <div class="field">
            <label for="modal-service">Service Interest</label>
            <div class="select-wrap">
              <select id="modal-service" name="service">
                <option>E-commerce Fulfillment</option>
                <option>Warehousing &amp; Distribution</option>
                <option>3PL Logistics Services (FTL/PTL)</option>
                <option>Asset Storage Solutions (Non-Performing Assets)</option>
                <option>General Inquiry</option>
              </select>
              <svg class="icon" aria-hidden="true"><use href="#i-chevron-down"></use></svg>
            </div>
          </div>
        </div>
        <button class="btn btn-secondary btn-block btn-lg" type="submit">Request Consultation</button>
        <p class="form-msg" role="status"></p>
        <p class="trust-note"><svg class="icon" aria-hidden="true"><use href="#i-check-circle"></use></svg> No spam. We respond within 1 business day.</p>
      </form>
    </div>
  </div>
</div>`;
}

function footScripts(extra) {
  return `<a class="whatsapp-fab" href="https://wa.me/918088887750?text=Hi%20StowFlex%2C%20I%27d%20like%20to%20know%20more%20about%20your%20logistics%20services." target="_blank" rel="noopener" aria-label="Chat with StowFlex on WhatsApp">
  <svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.38 5.07L2 22l5.09-1.34C8.53 21.5 10.22 22 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2zm5.2 14.3c-.22.62-1.28 1.18-1.77 1.24-.45.06-1.02.08-1.65-.1-.38-.11-.87-.28-1.5-.55-2.64-1.14-4.36-3.8-4.5-3.98-.13-.18-1.08-1.43-1.08-2.73s.68-1.93.92-2.2c.24-.26.53-.33.7-.33.18 0 .35 0 .5.01.16.01.38-.06.6.46.22.53.75 1.83.82 1.96.07.13.11.29.02.47-.09.18-.14.29-.27.44-.13.16-.28.35-.4.47-.13.13-.27.27-.12.53.16.26.7 1.15 1.5 1.87 1.03.92 1.9 1.2 2.16 1.34.26.13.42.11.57-.07.16-.18.66-.77.84-1.03.18-.26.35-.22.6-.13.24.09 1.55.73 1.81.87.27.13.44.2.51.31.07.11.07.62-.15 1.24z"/></svg>
</a>

<div class="mobile-call-bar" role="navigation" aria-label="Quick contact">
  <a class="call-link" href="tel:+918088887750"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-phone"></use></svg> Call Now</a>
  <button type="button" class="quote-link" data-lead-modal-trigger><svg class="icon icon-sm" aria-hidden="true"><use href="#i-file"></use></svg> Get Quote</button>
</div>

${leadModalHtml()}

<div class="cookie-banner" id="cookie-banner" role="dialog" aria-live="polite" aria-label="Cookie consent">
  <p>We use cookies to understand site traffic and improve your experience. See our <a href="../cookie-policy.html">Cookie Policy</a>.</p>
  <div class="cookie-actions">
    <button class="btn btn-outline" id="cookie-decline" type="button">Decline</button>
    <button class="btn btn-primary" id="cookie-accept" type="button">Accept</button>
  </div>
</div>

<script src="../assets/js/main.js?v=3" defer></script>
<script src="../assets/js/forms.js" defer></script>
<script src="../assets/js/lead-modal.js" defer></script>
${extra || ''}<script src="../assets/js/consent.js" defer></script>
<script src="../assets/js/analytics.js" defer></script>`;
}

// ---------------------------------------------------------------------------
// Page templates
// ---------------------------------------------------------------------------

function postPage(post, related) {
  const url = `${SITE_URL}/blog/${post.slug}.html`;
  const tagsHtml = (post.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
  const relatedHtml = related.map((r) => `
        <a class="blog-card" href="${r.slug}.html">
          <img src="..${r.image}" alt="" width="1200" height="630" loading="lazy">
          <div class="body">
            <div class="meta">${escapeHtml(formatDate(r.date))}</div>
            <h3>${escapeHtml(r.title)}</h3>
            <p>${escapeHtml(r.excerpt)}</p>
          </div>
        </a>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(post.title)} | StowFlex Blog</title>
<meta name="description" content="${escapeHtml(post.excerpt)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:title" content="${escapeHtml(post.title)}">
<meta property="og:description" content="${escapeHtml(post.excerpt)}">
<meta property="og:image" content="${SITE_URL}${post.image}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="../assets/img/favicon.svg">
<link rel="preload" href="../assets/fonts/inter-latin-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="../assets/css/style.min.css?v=17">
<script type="application/ld+json">
${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'BlogPosting',
  headline: post.title,
  description: post.excerpt,
  image: `${SITE_URL}${post.image}`,
  datePublished: post.date,
  author: { '@type': 'Organization', name: post.author || SITE_NAME },
  publisher: { '@type': 'Organization', name: SITE_NAME, logo: { '@type': 'ImageObject', url: `${SITE_URL}/assets/img/logo.png` } },
  mainEntityOfPage: url
})}
</script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>

${headerHtml('blog')}

<main id="main">
  <section class="article-hero">
    <div class="container" style="max-width:820px">
      <a class="link-cta" href="../blog.html"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-arrow-left"></use></svg> Back to Blog</a>
      <h1 style="margin-top:12px">${escapeHtml(post.title)}</h1>
      <div class="meta">
        <span>${escapeHtml(formatDate(post.date))}</span>
        <span>&middot;</span>
        <span>${post.readingTime} min read</span>
        <span>&middot;</span>
        <span>By ${escapeHtml(post.author || SITE_NAME)}</span>
        ${tagsHtml}
      </div>
    </div>
  </section>

  <section class="section-tight">
    <div class="container">
      <div class="article-cover"><img src="..${post.image}" alt="" width="1200" height="514"></div>
      <article class="article-body">
        ${post.contentHtml}

        <div class="article-share">
          <span class="text-muted" style="font-weight:600">Share:</span>
          <a href="https://wa.me/?text=${encodeURIComponent(post.title + ' ' + url)}" target="_blank" rel="noopener" aria-label="Share on WhatsApp">
            <svg class="icon icon-sm" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.38 5.07L2 22l5.09-1.34C8.53 21.5 10.22 22 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2z"/></svg>
          </a>
          <a href="mailto:?subject=${encodeURIComponent(post.title)}&amp;body=${encodeURIComponent(url)}" aria-label="Share by email">
            <svg class="icon icon-sm" aria-hidden="true"><use href="#i-mail"></use></svg>
          </a>
        </div>
      </article>

      <div class="article-cta">
        <h3>Talk to our logistics team</h3>
        <p>See how StowFlex can bring this kind of thinking into your own fulfillment operation.</p>
        <a class="btn btn-light" data-lead-modal-trigger href="../faq.html#contact-form">Get a Free Consultation</a>
      </div>

      ${related.length ? `<div style="max-width:1100px;margin:var(--sp-xl) auto 0"><h2 class="center">More from the blog</h2><div class="blog-grid">${relatedHtml}</div></div>` : ''}
    </div>
  </section>
</main>

${footerHtml()}

${iconSpriteHtml()}

${footScripts()}
</body>
</html>
`;
}

function listPage(posts) {
  const cards = posts.map((p) => `
        <a class="blog-card reveal" href="blog/${p.slug}.html">
          <img src="${p.image}" alt="" width="1200" height="630" loading="lazy">
          <div class="body">
            <div class="meta">${escapeHtml(formatDate(p.date))} &middot; ${p.readingTime} min read</div>
            <h3>${escapeHtml(p.title)}</h3>
            <p>${escapeHtml(p.excerpt)}</p>
            <span class="link-cta">Read more <svg class="icon icon-sm" aria-hidden="true"><use href="#i-chevron-right"></use></svg></span>
          </div>
        </a>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Blog | StowFlex by StowNest</title>
<meta name="description" content="Practical guidance on warehousing, 3PL logistics and e-commerce fulfillment from the StowFlex operations team.">
<link rel="canonical" href="${SITE_URL}/blog.html">
<meta property="og:type" content="website">
<meta property="og:title" content="Blog | StowFlex by StowNest">
<meta property="og:description" content="Practical guidance on warehousing, 3PL logistics and e-commerce fulfillment.">
<meta property="og:url" content="${SITE_URL}/blog.html">
<link rel="icon" type="image/svg+xml" href="assets/img/favicon.svg">
<link rel="preload" href="assets/fonts/inter-latin-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/css/style.min.css?v=17">
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>

<header class="site-header">
  <div class="nav-row">
    <a class="brand" href="index.html" aria-label="StowFlex home">
      <img src="assets/img/logo.png" alt="StowFlex by StowNest" width="132" height="39">
    </a>
    <nav class="primary-nav" aria-label="Primary">
      <a href="index.html">Home</a>
      <a href="about.html">About Us</a>
      <div class="nav-dropdown">
        <a href="services.html">Services</a>
        <div class="nav-dropdown-menu">
          <a href="services-ecommerce-fulfillment.html">E-commerce Fulfillment Services</a>
          <a href="services-warehousing-distribution.html">Warehousing &amp; Distribution Services</a>
          <a href="services-logistics.html">3PL Logistics Services (FTL/PTL)</a>
          <a href="services-asset-storage.html">Asset Storage Solutions (Non-Performing Assets)</a>
        </div>
      </div>
      <a href="case-studies.html">Case Studies</a>
      <a href="blog.html" aria-current="page">Blog</a>
      <a href="faq.html">FAQ</a>
      <a href="faq.html#contact-form">Contact Us</a>
    </nav>
    <div class="header-actions">
      <a class="btn btn-primary header-cta" data-lead-modal-trigger href="faq.html#contact-form">Get Free Consultation</a>
      <button class="nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-menu">
        <svg class="icon" aria-hidden="true"><use href="#i-menu"></use></svg>
      </button>
    </div>
  </div>
  <div class="mobile-drawer" id="mobile-menu">
    <nav aria-label="Mobile">
      <a href="index.html">Home</a>
      <a href="about.html">About Us</a>
      <a href="services.html">Services</a>
      <a class="mobile-subnav" href="services-ecommerce-fulfillment.html">E-commerce Fulfillment</a>
      <a class="mobile-subnav" href="services-warehousing-distribution.html">Warehousing &amp; Distribution</a>
      <a class="mobile-subnav" href="services-logistics.html">3PL Logistics (FTL/PTL)</a>
      <a class="mobile-subnav" href="services-asset-storage.html">Asset Storage Solutions</a>
      <a href="case-studies.html">Case Studies</a>
      <a href="blog.html" aria-current="page">Blog</a>
      <a href="faq.html">FAQ</a>
      <a href="faq.html#contact-form">Contact Us</a>
      <a class="btn btn-primary btn-block" data-lead-modal-trigger href="faq.html#contact-form">Get Free Consultation</a>
    </nav>
  </div>
</header>

<main id="main">
  <section class="hero section-tight">
    <div class="container">
      <span class="eyebrow">Insights</span>
      <h1>The StowFlex Blog</h1>
      <p class="text-muted" style="margin-top:12px;font-size:var(--fs-body-lg);max-width:40rem">Practical guidance on warehousing, fulfillment and logistics — from the team running the operation.</p>
    </div>
  </section>
  <section class="section-tight">
    <div class="container">
      ${posts.length ? `<div class="blog-grid">${cards}</div>` : '<p class="blog-empty">New posts are on the way — check back soon.</p>'}
    </div>
  </section>
</main>

<footer class="site-footer">
  <div class="container footer-grid">
    <div>
      <img class="footer-logo" src="assets/img/logo.png" alt="StowFlex by StowNest" width="120" height="35">
      <p style="margin-top:var(--sp-sm)">Pioneering smart warehousing networks for modern Indian enterprises.</p>
      <div class="footer-social" style="margin-top:var(--sp-sm)">
        <a href="https://www.linkedin.com/company/stowflex/" target="_blank" rel="noopener" aria-label="LinkedIn"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-linkedin"></use></svg></a>
        <a href="https://x.com/stowflex" target="_blank" rel="noopener" aria-label="X (Twitter)"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-x"></use></svg></a>
        <a href="https://www.instagram.com/stowflex/" target="_blank" rel="noopener" aria-label="Instagram"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-instagram"></use></svg></a>
      </div>
    </div>
    <div>
      <h4>Quick Links</h4>
      <nav><a href="about.html">About Us</a><a href="services.html">Services</a><a href="case-studies.html">Case Studies</a><a href="privacy-policy.html">Privacy Policy</a><a href="terms-of-service.html">Terms of Service</a></nav>
    </div>
    <div>
      <h4>Contact</h4>
      <nav class="footer-contact">
        <a href="tel:+918088887750"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-phone"></use></svg> +91 80888 87750</a>
        <a href="mailto:orders@stownest.com"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-mail"></use></svg> orders@stownest.com</a>
        <a href="https://maps.app.goo.gl/LbSx1tEgiRTieB6C6" target="_blank" rel="noopener"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-pin"></use></svg> #31, 1st A Main Road, Yelahanka Satellite Town, Bangalore - 560064</a>
      </nav>
    </div>
    <div>
      <h4>Newsletter</h4>
      <form class="footer-newsletter" data-newsletter-form name="newsletter" method="POST" data-netlify="true" data-netlify-honeypot="bot-field" novalidate>
        <input type="hidden" name="form-name" value="newsletter">
        <label class="visually-hidden">Leave this field blank: <input type="text" name="bot-field" tabindex="-1" autocomplete="off"></label>
        <input type="email" name="email" placeholder="Email" aria-label="Email address" required>
        <button type="submit">Join</button>
      </form>
      <p class="form-msg" role="status"></p>
    </div>
  </div>
  <p class="footer-bottom">&copy; <span id="copyright-year">2024</span> StowFlex by StowNest. All rights reserved.</p>
</footer>

<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">
<defs>
<symbol id="i-menu" viewBox="0 0 24 24"><path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17"/></symbol>
<symbol id="i-close" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19"/></symbol>
<symbol id="i-chevron-right" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></symbol>
<symbol id="i-chevron-down" viewBox="0 0 24 24"><path d="m5 8.5 7 7 7-7"/></symbol>
<symbol id="i-check-circle" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8.3 12.3 2.4 2.4 5-5.2"/></symbol>
<symbol id="i-mail" viewBox="0 0 24 24"><rect x="2.5" y="4.5" width="19" height="15" rx="1.5"/><path d="m3 6 9 7 9-7"/></symbol>
<symbol id="i-file" viewBox="0 0 24 24"><path d="M6 2.5h9L20 7.5V21.5H6z"/><path d="M15 2.5V8h5"/><path d="M9 13h6M9 17h6"/></symbol>
<symbol id="i-phone" viewBox="0 0 24 24"><path d="M5 3h3.5l1.5 5-2.3 1.7a12 12 0 0 0 6.6 6.6L15.5 14l5 1.5V19a2 2 0 0 1-2.2 2C10 20.5 3.5 14 3 5.2A2 2 0 0 1 5 3Z"/></symbol>
<symbol id="i-pin" viewBox="0 0 24 24"><path d="M12 21s7-6.3 7-11.5A7 7 0 0 0 5 9.5C5 14.7 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.4"/></symbol>
<symbol id="i-linkedin" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M4.98 3.5a2 2 0 1 0 .02 4 2 2 0 0 0-.02-4zM3.5 8.75h3v11.75h-3V8.75zM9.5 8.75h2.88v1.6h.04c.4-.76 1.38-1.6 2.85-1.6 3.05 0 3.61 2 3.61 4.6v6.9h-3v-6.12c0-1.46-.03-3.34-2.04-3.34-2.04 0-2.35 1.6-2.35 3.24v6.22h-3V8.75z"/></symbol>
<symbol id="i-x" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M17.53 3h3.2l-7 8 8.24 10h-6.45l-5.05-6.6L4.5 21H1.3l7.5-8.55L1 3h6.6l4.56 6.02L17.53 3zm-1.12 16.17h1.77L7.7 4.73H5.8l10.6 14.44z"/></symbol>
<symbol id="i-instagram" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none"/></symbol>
</defs>
</svg>

<a class="whatsapp-fab" href="https://wa.me/918088887750?text=Hi%20StowFlex%2C%20I%27d%20like%20to%20know%20more%20about%20your%20logistics%20services." target="_blank" rel="noopener" aria-label="Chat with StowFlex on WhatsApp">
  <svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.38 5.07L2 22l5.09-1.34C8.53 21.5 10.22 22 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2zm5.2 14.3c-.22.62-1.28 1.18-1.77 1.24-.45.06-1.02.08-1.65-.1-.38-.11-.87-.28-1.5-.55-2.64-1.14-4.36-3.8-4.5-3.98-.13-.18-1.08-1.43-1.08-2.73s.68-1.93.92-2.2c.24-.26.53-.33.7-.33.18 0 .35 0 .5.01.16.01.38-.06.6.46.22.53.75 1.83.82 1.96.07.13.11.29.02.47-.09.18-.14.29-.27.44-.13.16-.28.35-.4.47-.13.13-.27.27-.12.53.16.26.7 1.15 1.5 1.87 1.03.92 1.9 1.2 2.16 1.34.26.13.42.11.57-.07.16-.18.66-.77.84-1.03.18-.26.35-.22.6-.13.24.09 1.55.73 1.81.87.27.13.44.2.51.31.07.11.07.62-.15 1.24z"/></svg>
</a>

<div class="mobile-call-bar" role="navigation" aria-label="Quick contact">
  <a class="call-link" href="tel:+918088887750"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-phone"></use></svg> Call Now</a>
  <button type="button" class="quote-link" data-lead-modal-trigger><svg class="icon icon-sm" aria-hidden="true"><use href="#i-file"></use></svg> Get Quote</button>
</div>

${leadModalHtml()}

<div class="cookie-banner" id="cookie-banner" role="dialog" aria-live="polite" aria-label="Cookie consent">
  <p>We use cookies to understand site traffic and improve your experience. See our <a href="cookie-policy.html">Cookie Policy</a>.</p>
  <div class="cookie-actions">
    <button class="btn btn-outline" id="cookie-decline" type="button">Decline</button>
    <button class="btn btn-primary" id="cookie-accept" type="button">Accept</button>
  </div>
</div>

<script src="assets/js/main.js?v=3" defer></script>
<script src="assets/js/forms.js" defer></script>
<script src="assets/js/lead-modal.js" defer></script>
<script src="assets/js/consent.js" defer></script>
<script src="assets/js/analytics.js" defer></script>
</body>
</html>
`;
}

function rssFeed(posts) {
  const items = posts.map((p) => `
  <item>
    <title>${escapeHtml(p.title)}</title>
    <link>${SITE_URL}/blog/${p.slug}.html</link>
    <guid>${SITE_URL}/blog/${p.slug}.html</guid>
    <pubDate>${new Date(p.date).toUTCString()}</pubDate>
    <description>${escapeHtml(p.excerpt)}</description>
  </item>`).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>StowFlex Blog</title>
  <link>${SITE_URL}/blog.html</link>
  <description>Warehousing, 3PL logistics and e-commerce fulfillment insights from StowFlex.</description>
  ${items}
</channel>
</rss>
`;
}

function sitemapXml(posts) {
  const staticUrls = [
    { loc: '/', priority: '1.0' },
    { loc: '/about.html', priority: '0.8' },
    { loc: '/services.html', priority: '0.9' },
    { loc: '/services-ecommerce-fulfillment.html', priority: '0.85' },
    { loc: '/services-warehousing-distribution.html', priority: '0.85' },
    { loc: '/services-logistics.html', priority: '0.85' },
    { loc: '/services-asset-storage.html', priority: '0.85' },
    { loc: '/case-studies.html', priority: '0.9' },
    { loc: '/blog.html', priority: '0.8' },
    { loc: '/faq.html', priority: '0.7' }
  ];
  const postUrls = posts.map((p) => ({ loc: `/blog/${p.slug}.html`, priority: '0.6' }));
  const all = staticUrls.concat(postUrls)
    .map((u) => `  <url><loc>${SITE_URL}${u.loc}</loc><priority>${u.priority}</priority></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all}
</urlset>
`;
}

// ---------------------------------------------------------------------------
// CSS minification (style.css stays the hand-edited source of truth; this
// regenerates style.min.css on every build so it never goes stale).
// ---------------------------------------------------------------------------

function minifyCss() {
  const srcPath = path.join(ROOT, 'assets/css/style.css');
  const outPath = path.join(ROOT, 'assets/css/style.min.css');
  if (!fs.existsSync(srcPath)) return;
  let css = fs.readFileSync(srcPath, 'utf8');
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  css = css.replace(/\s+/g, ' ');
  css = css.replace(/\s*\{\s*/g, '{');
  css = css.replace(/\s*\}\s*/g, '}');
  css = css.replace(/\s*;\s*/g, ';');
  css = css.replace(/\s*,\s*/g, ',');
  css = css.replace(/:\s+/g, ':');
  css = css.replace(/;\}/g, '}');
  css = css.trim();
  fs.writeFileSync(outPath, css);
  console.log(`CSS minified: ${css.length} bytes -> assets/css/style.min.css`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  minifyCss();

  if (!fs.existsSync(POSTS_DIR)) {
    console.log('No content/blog directory found — skipping blog build.');
    return;
  }

  const files = fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith('.md'));
  const posts = files.map((file) => {
    const raw = fs.readFileSync(path.join(POSTS_DIR, file), 'utf8');
    const { data, body } = parseFrontmatter(raw);
    const slug = data.slug || file.replace(/\.md$/, '');
    return {
      title: data.title || slug,
      slug,
      date: data.date || '1970-01-01',
      excerpt: data.excerpt || '',
      image: data.image || '/assets/img/blog/placeholder-warehousing.svg',
      author: data.author || SITE_NAME,
      tags: data.tags || [],
      contentHtml: markdownToHtml(body),
      readingTime: readingTime(body)
    };
  }).sort((a, b) => new Date(b.date) - new Date(a.date));

  fs.mkdirSync(BLOG_OUT_DIR, { recursive: true });

  // Clean stale generated post pages before writing fresh ones.
  fs.readdirSync(BLOG_OUT_DIR).filter((f) => f.endsWith('.html')).forEach((f) => {
    fs.unlinkSync(path.join(BLOG_OUT_DIR, f));
  });

  posts.forEach((post, idx) => {
    const related = posts.filter((_, i) => i !== idx).slice(0, 3);
    fs.writeFileSync(path.join(BLOG_OUT_DIR, `${post.slug}.html`), postPage(post, related));
  });

  fs.writeFileSync(path.join(ROOT, 'blog.html'), listPage(posts));
  fs.writeFileSync(path.join(ROOT, 'feed.xml'), rssFeed(posts));
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemapXml(posts));

  console.log(`Blog build complete: ${posts.length} post(s).`);
}

main();
