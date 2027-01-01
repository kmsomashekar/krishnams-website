// Public job board APIs of four applicant tracking systems. No keys, no
// scraping. The host is fixed per provider; only the board name varies.

import { isIndia } from './job-matching.js';

export const PROVIDERS = ['greenhouse', 'lever', 'ashby', 'smartrecruiters'];
export const SLUG = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;

async function getJson(url, fetcher) {
  const response = await fetcher(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (response.status === 404) throw new Error('Board not found. Check the name in the careers page address.');
  if (!response.ok) throw new Error(`The career board answered with error ${response.status}.`);
  return response.json();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const decode = (value) => String(value ?? '').replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, name) => ENTITIES[name]);
const plain = (html) => decode(String(html ?? '')
  .replace(/<li[^>]*>/gi, '\n- ')
  .replace(/<\/(p|div|h[1-6]|ul|ol|li)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]*>/g, ' '))
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

// Each provider lists { title, location, source_url, describe() }.
const LISTERS = {
  async greenhouse(slug, fetcher) {
    const base = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`;
    return (await getJson(base, fetcher)).jobs.map((job) => ({
      title: job.title,
      location: job.location?.name ?? '',
      source_url: job.absolute_url,
      // Greenhouse returns the HTML entity-encoded.
      describe: async () => plain(decode((await getJson(`${base}/${encodeURIComponent(job.id)}`, fetcher)).content))
    }));
  },
  async lever(slug, fetcher) {
    return (await getJson(`https://api.lever.co/v0/postings/${slug}?mode=json`, fetcher)).map((job) => ({
      title: job.text,
      location: job.categories?.location ?? '',
      employment_type: job.categories?.commitment ?? '',
      source_url: job.hostedUrl,
      describe: async () => [job.descriptionPlain, ...(job.lists ?? []).map((l) => `${l.text}:\n${plain(l.content)}`), job.additionalPlain].filter(Boolean).join('\n')
    }));
  },
  async ashby(slug, fetcher) {
    return (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`, fetcher)).jobs.map((job) => ({
      title: job.title,
      location: job.location ?? '',
      employment_type: job.employmentType === 'FullTime' ? 'Full-time' : job.employmentType ?? '',
      source_url: job.jobUrl,
      describe: async () => job.descriptionPlain ?? plain(job.descriptionHtml)
    }));
  },
  async smartrecruiters(slug, fetcher) {
    const base = `https://api.smartrecruiters.com/v1/companies/${slug}/postings`;
    const found = [];
    // Up to 1,000 India postings; large employers have several hundred.
    for (let offset = 0; offset < 1000; offset += 100) {
      const page = await getJson(`${base}?country=in&limit=100&offset=${offset}`, fetcher);
      found.push(...page.content);
      if (offset + 100 >= page.totalFound) break;
    }
    return found.map((job) => ({
      title: job.name,
      location: [job.location?.city, 'India'].filter(Boolean).join(', '),
      source_url: `https://jobs.smartrecruiters.com/${slug}/${encodeURIComponent(job.id)}`,
      describe: async () => {
        const detail = await getJson(`${base}/${encodeURIComponent(job.id)}`, fetcher);
        return Object.values(detail.jobAd?.sections ?? {}).map((s) => plain(s.text)).filter(Boolean).join('\n');
      }
    }));
  }
};

const webLink = (value) => (/^https:\/\//i.test(value ?? '') ? value : null);

export async function listBoard(provider, slug, fetcher = fetch) {
  if (!PROVIDERS.includes(provider) || !SLUG.test(slug)) throw new Error('Unknown career board.');
  const all = await LISTERS[provider](slug, fetcher);
  return all.filter((job) => job.title && isIndia(job.location)).map((job) => ({ ...job, source_url: webLink(job.source_url) }));
}
