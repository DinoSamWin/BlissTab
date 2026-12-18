import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const SITE_ORIGIN = 'https://www.startlytab.com';
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/images/redesign/homepage-1-pic.webp`;

const escapeHtml = (value = '') => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const escapeJsonForHtml = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

const stripExistingHeadTag = (html, pattern) => html.replace(pattern, '');

const renderFaq = (faq = []) => faq.length === 0 ? '' : `
  <section aria-labelledby="seo-faq-title">
    <h2 id="seo-faq-title">Frequently Asked Questions</h2>
    ${faq.map(({ question, answer }) => `
      <article>
        <h3>${escapeHtml(question)}</h3>
        <p>${escapeHtml(answer)}</p>
      </article>`).join('')}
  </section>`;

const renderSeoPage = (page) => `
  <main data-seo-prerendered="true">
    <header>
      <p>${escapeHtml(page.hero.eyebrow)}</p>
      <h1>${escapeHtml(page.hero.title)}</h1>
      <p>${escapeHtml(page.hero.subtitle)}</p>
      <p><a href="/signup">${escapeHtml(page.hero.primaryCta)}</a></p>
    </header>
    <section>
      <h2>${escapeHtml(page.problemSection.title)}</h2>
      <p>${escapeHtml(page.problemSection.description)}</p>
      <ul>${page.problemSection.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
    </section>
    <section>
      <h2>${escapeHtml(page.transformationSection.title)}</h2>
      <h3>Before StartlyTab</h3>
      <p>${escapeHtml(page.transformationSection.before)}</p>
      <h3>After StartlyTab</h3>
      <p>${escapeHtml(page.transformationSection.after)}</p>
    </section>
    <section>
      <h2>How StartlyTab helps</h2>
      ${page.features.map((feature) => `
        <article>
          <h3>${escapeHtml(feature.title)}</h3>
          <p>${escapeHtml(feature.description)}</p>
        </article>`).join('')}
    </section>
    ${renderFaq(page.faq)}
  </main>`;

const renderStoryContent = (section) => {
  if (Array.isArray(section.features)) {
    return section.features.map((feature) => `
      <article>
        <h3>${escapeHtml(feature.title)}</h3>
        <p>${escapeHtml(feature.description)}</p>
      </article>`).join('');
  }

  const items = Array.isArray(section.content) ? section.content : [section.content];
  return items.map((item) => {
    if (typeof item === 'string') return `<p>${escapeHtml(item)}</p>`;
    const answers = Array.isArray(item.answer) ? item.answer : [item.answer];
    return `<article><h3>${escapeHtml(item.question)}</h3>${answers.map((answer) => `<p>${escapeHtml(answer)}</p>`).join('')}</article>`;
  }).join('');
};

const renderStory = (story) => `
  <main data-seo-prerendered="true">
    <article>
      <header>
        <p>${escapeHtml(story.role)} story</p>
        <h1>${escapeHtml(story.title)}</h1>
        <p>${escapeHtml(story.subtitle)}</p>
        <blockquote>${escapeHtml(story.heroQuote)}</blockquote>
      </header>
      ${story.sections.map((section) => `
        <section>
          ${section.title ? `<h2>${escapeHtml(section.title)}</h2>` : ''}
          ${renderStoryContent(section)}
        </section>`).join('')}
      ${renderFaq(story.faq)}
    </article>
  </main>`;

const renderHome = () => `
  <main data-seo-prerendered="true">
    <header>
      <p>A calmer Chrome new tab</p>
      <h1>A mindful new tab for focused, emotionally balanced work</h1>
      <p>StartlyTab turns every new tab into a quiet mental buffer between busy work, open tabs, and your next clear step.</p>
      <p><a href="/signup">Create your calm new tab</a></p>
    </header>
    <section>
      <h2>Calm the tab overload</h2>
      <p>Replace a wall of distracting shortcuts with a focused workspace, gentle check-ins, and the few links that matter now.</p>
    </section>
    <section>
      <h2>Designed for knowledge workers</h2>
      <p>StartlyTab helps developers, designers, project managers, marketers, and remote workers reset between context switches without adding another demanding productivity system.</p>
    </section>
    <section>
      <h2>Private by design</h2>
      <p>Use a minimalist dashboard, personalized perspective prompts, mood reflections, and optional context-aware signals with clear privacy choices.</p>
    </section>
  </main>`;

const renderPricing = () => `
  <main data-seo-prerendered="true">
    <header>
      <h1>StartlyTab plans</h1>
      <p>Start with a calm new tab for free, or choose Startly Pro or Lifetime for unlimited perspectives, intentions, shortcuts, and sync.</p>
    </header>
    <section><h2>Free</h2><p>Core daily reset tools, up to eight shortcuts, and local preferences.</p></section>
    <section><h2>Startly Pro</h2><p>Unlimited perspective refreshes, intentions, shortcuts, smart rotation, and cross-device sync.</p></section>
    <section><h2>Lifetime</h2><p>A one-time purchase with all Pro features and future core updates.</p></section>
  </main>`;

const pageTypePath = {
  'use-case': 'use-cases',
  compare: 'compare',
  feature: 'features',
  workflow: 'workflows',
};

const createHead = ({ title, description, canonicalPath, type = 'website', image = DEFAULT_OG_IMAGE, keywords, schema }) => {
  const canonical = `${SITE_ORIGIN}${canonicalPath}`;
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    '<meta name="robots" content="index, follow, max-image-preview:large">',
    keywords ? `<meta name="keywords" content="${escapeHtml(keywords)}">` : '',
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    `<meta property="og:site_name" content="StartlyTab">`,
    `<meta property="og:type" content="${escapeHtml(type)}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(canonical)}">`,
    `<meta property="og:image" content="${escapeHtml(image)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
    `<meta name="twitter:image" content="${escapeHtml(image)}">`,
    `<script type="application/ld+json" data-seo-route-schema>${escapeJsonForHtml(schema)}</script>`,
  ];
  return tags.filter(Boolean).join('\n    ');
};

const applyPage = (template, page) => {
  let html = template;
  html = stripExistingHeadTag(html, /<title>[\s\S]*?<\/title>\s*/i);
  html = stripExistingHeadTag(html, /<meta\s+name=["']description["'][^>]*>\s*/i);
  html = stripExistingHeadTag(html, /<meta\s+name=["']robots["'][^>]*>\s*/i);
  html = stripExistingHeadTag(html, /<meta\s+name=["']keywords["'][^>]*>\s*/i);
  html = stripExistingHeadTag(html, /<link\s+rel=["']canonical["'][^>]*>\s*/i);
  html = stripExistingHeadTag(html, /<meta\s+(?:name|property)=["'](?:og:[^"']+|twitter:[^"']+)["'][^>]*>\s*/gi);
  html = stripExistingHeadTag(html, /<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi);
  html = html.replace('</head>', `    ${createHead(page)}\n</head>`);
  html = html.replace('<div id="root"></div>', `<div id="root">${page.body}</div>`);
  return html;
};

const faqSchema = (faq = []) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer },
  })),
});

const vite = await createServer({
  root: PROJECT_ROOT,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});

try {
  const [{ SEO_PAGES }, { STORIES }] = await Promise.all([
    vite.ssrLoadModule('/src/data/seoPages.ts'),
    vite.ssrLoadModule('/src/data/stories.ts'),
  ]);
  const template = await readFile(path.join(DIST_DIR, 'index.html'), 'utf8');

  const pages = [
    {
      canonicalPath: '/',
      title: 'StartlyTab – A Mindful New Tab for Focused Work',
      description: 'StartlyTab is a calm Chrome new tab that reduces tab overload, supports focused work, and gives knowledge workers a quiet reset between tasks.',
      body: renderHome(),
      schema: {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'StartlyTab',
        url: SITE_ORIGIN,
        operatingSystem: 'Chrome',
        applicationCategory: 'BrowserApplication',
        description: 'A mindful Chrome new tab for focused, emotionally balanced work.',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      },
    },
    {
      canonicalPath: '/subscription',
      title: 'StartlyTab Pricing – Free, Pro and Lifetime Plans',
      description: 'Compare StartlyTab Free, Pro, and Lifetime plans for unlimited perspectives, intentions, shortcuts, and cross-device sync.',
      body: renderPricing(),
      schema: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: 'StartlyTab pricing',
        url: `${SITE_ORIGIN}/subscription`,
      },
    },
    ...SEO_PAGES.map((page) => {
      const canonicalPath = `/${pageTypePath[page.type]}/${page.slug}`;
      return {
        canonicalPath,
        title: page.seo.title,
        description: page.seo.description,
        body: renderSeoPage(page),
        schema: [
          { '@context': 'https://schema.org', '@type': 'WebPage', name: page.seo.title, description: page.seo.description, url: `${SITE_ORIGIN}${canonicalPath}` },
          faqSchema(page.faq),
        ],
      };
    }),
    ...STORIES.map((story) => {
      const canonicalPath = `/stories/${story.slug}`;
      return {
        canonicalPath,
        title: story.seo.title,
        description: story.seo.description,
        keywords: story.seo.keywords,
        type: 'article',
        image: `${SITE_ORIGIN}${story.image}`,
        body: renderStory(story),
        schema: [
          {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: story.seo.title,
            description: story.seo.description,
            image: `${SITE_ORIGIN}${story.image}`,
            author: { '@type': 'Organization', name: 'StartlyTab' },
            publisher: { '@type': 'Organization', name: 'StartlyTab', logo: { '@type': 'ImageObject', url: `${SITE_ORIGIN}/icons/icon-512x512.png` } },
            mainEntityOfPage: `${SITE_ORIGIN}${canonicalPath}`,
          },
          faqSchema(story.faq),
        ],
      };
    }),
  ];

  for (const page of pages) {
    const outputPath = page.canonicalPath === '/'
      ? path.join(DIST_DIR, 'index.html')
      : path.join(DIST_DIR, page.canonicalPath.slice(1), 'index.html');
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, applyPage(template, page), 'utf8');
  }

  console.log(`Prerendered ${pages.length} crawlable pages.`);
} finally {
  await vite.close();
}
