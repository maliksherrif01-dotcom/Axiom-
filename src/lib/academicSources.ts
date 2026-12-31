/**
 * AXIOM Math Scalping Lab — Stage 2A: Academic Research Source Adapters
 *
 * Implements documented, rate-limit-respecting adapters for:
 *  1. arXiv API (https://export.arxiv.org/api/query)
 *  2. Crossref REST API (https://api.crossref.org/works)
 *  3. OpenAlex REST API (https://api.openalex.org/works)
 *  4. SSRN Public Metadata (via permitted Crossref DOI prefix 10.2139/ssrn & OpenAlex SSRN index)
 *
 * Strictly obeys access boundaries: no paywall bypass, no auth bypass, no fabricated endpoints.
 */

export type AcademicSourceId = 'ARXIV' | 'SSRN' | 'CROSSREF' | 'OPENALEX';

export interface AcademicSearchParams {
  query: string;
  author?: string;
  title?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string;   // YYYY-MM-DD
  sources: AcademicSourceId[];
  limitPerSource?: number;
}

export interface RetrievedAcademicPaper {
  paperKey: string;
  source: AcademicSourceId;
  externalId: string;
  title: string;
  authors: string[];
  publicationDate: string | null;
  abstract: string | null;
  sourceUrl: string;
  pdfUrl: string | null;
  accessLevel: 'FULL_TEXT' | 'ABSTRACT_ONLY' | 'METADATA_ONLY';
  metadata: {
    doi?: string | null;
    venue?: string | null;
    citationCount?: number | null;
    referencesCount?: number | null;
    references?: string[];
    categories?: string[];
    license?: string | null;
    retrievalMethod: string;
    accessNote?: string;
  };
}

export interface SourceSearchReport {
  source: AcademicSourceId;
  status: 'OK' | 'ERROR';
  count: number;
  endpoint: string;
  error?: string;
}

const USER_AGENT = 'AXIOM-Quant-Research/2A.1 (mailto:research@axiom-quant.local)';
const FETCH_TIMEOUT_MS = 12_000;

async function fetchWithTimeout(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, application/atom+xml, text/xml;q=0.9',
        ...headers,
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function stripXmlTags(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function reconstructOpenAlexAbstract(invertedIndex: Record<string, number[]> | null | undefined): string | null {
  if (!invertedIndex || typeof invertedIndex !== 'object') return null;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  const text = words.filter(Boolean).join(' ').trim();
  return text.length > 0 ? text : null;
}

/**
 * 1. arXiv API Adapter (Atom XML)
 * Documented endpoint: https://export.arxiv.org/api/query
 */
export async function searchArxiv(params: AcademicSearchParams): Promise<{
  papers: RetrievedAcademicPaper[];
  report: SourceSearchReport;
}> {
  const limit = Math.min(Math.max(params.limitPerSource ?? 5, 1), 15);
  const clauses: string[] = [];
  if (params.query?.trim()) {
    clauses.push(`all:${encodeURIComponent(params.query.trim())}`);
  }
  if (params.title?.trim()) {
    clauses.push(`ti:${encodeURIComponent(params.title.trim())}`);
  }
  if (params.author?.trim()) {
    clauses.push(`au:${encodeURIComponent(params.author.trim())}`);
  }
  const searchQuery = clauses.length > 0 ? clauses.join('+AND+') : 'cat:q-fin.TR';
  const endpoint = `https://export.arxiv.org/api/query?search_query=${searchQuery}&start=0&max_results=${limit}&sortBy=relevance&sortOrder=descending`;

  try {
    const res = await fetchWithTimeout(endpoint);
    if (!res.ok) {
      return {
        papers: [],
        report: { source: 'ARXIV', status: 'ERROR', count: 0, endpoint, error: `HTTP ${res.status}` },
      };
    }
    const xml = await res.text();
    const entryMatches = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
    const papers: RetrievedAcademicPaper[] = [];

    for (const entry of entryMatches) {
      const idRaw = entry.match(/<id>([\s\S]*?)<\/id>/)?.[1]?.trim() || '';
      const arxivId = idRaw.replace(/^https?:\/\/arxiv\.org\/abs\//, '').trim();
      const titleRaw = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '';
      const summaryRaw = entry.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || '';
      const published = entry.match(/<published>([\s\S]*?)<\/published>/)?.[1]?.slice(0, 10) || null;

      if (params.dateFrom && published && published < params.dateFrom) continue;
      if (params.dateTo && published && published > params.dateTo) continue;

      const authorMatches = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)];
      const authors = authorMatches.map((m) => stripXmlTags(m[1])).filter(Boolean);

      const categoryMatches = [...entry.matchAll(/<category[^>]*term="([^"]+)"/g)];
      const categories = categoryMatches.map((m) => m[1]);

      const pdfMatch = entry.match(/<link[^>]*title="pdf"[^>]*href="([^"]+)"/);
      const pdfUrl = pdfMatch?.[1] || (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : null);
      const sourceUrl = idRaw || `https://arxiv.org/abs/${arxivId}`;

      if (!arxivId || !titleRaw) continue;

      papers.push({
        paperKey: `arxiv:${arxivId}`,
        source: 'ARXIV',
        externalId: arxivId,
        title: stripXmlTags(titleRaw),
        authors,
        publicationDate: published,
        abstract: stripXmlTags(summaryRaw) || null,
        sourceUrl,
        pdfUrl,
        accessLevel: summaryRaw ? 'ABSTRACT_ONLY' : 'METADATA_ONLY',
        metadata: {
          venue: 'arXiv Preprint',
          categories,
          retrievalMethod: 'arXiv Atom API (export.arxiv.org/api/query)',
          accessNote: 'Open-access abstract & PDF link retrieved via arXiv API; analysis uses abstract/metadata unless full text is explicitly extracted.',
        },
      });
    }

    return {
      papers,
      report: { source: 'ARXIV', status: 'OK', count: papers.length, endpoint },
    };
  } catch (err: any) {
    return {
      papers: [],
      report: { source: 'ARXIV', status: 'ERROR', count: 0, endpoint, error: err?.message || 'arXiv request failed' },
    };
  }
}

/**
 * 2. Crossref REST API Adapter
 * Documented endpoint: https://api.crossref.org/works
 */
export async function searchCrossref(params: AcademicSearchParams): Promise<{
  papers: RetrievedAcademicPaper[];
  report: SourceSearchReport;
}> {
  const limit = Math.min(Math.max(params.limitPerSource ?? 5, 1), 15);
  const url = new URL('https://api.crossref.org/works');
  url.searchParams.set('rows', String(limit));
  if (params.query?.trim()) url.searchParams.set('query', params.query.trim());
  if (params.title?.trim()) url.searchParams.set('query.title', params.title.trim());
  if (params.author?.trim()) url.searchParams.set('query.author', params.author.trim());

  const filters: string[] = [];
  if (params.dateFrom) filters.push(`from-pub-date:${params.dateFrom}`);
  if (params.dateTo) filters.push(`until-pub-date:${params.dateTo}`);
  if (filters.length > 0) url.searchParams.set('filter', filters.join(','));

  const endpoint = url.toString();

  try {
    const res = await fetchWithTimeout(endpoint);
    if (!res.ok) {
      return {
        papers: [],
        report: { source: 'CROSSREF', status: 'ERROR', count: 0, endpoint, error: `HTTP ${res.status}` },
      };
    }
    const data: any = await res.json();
    const items: any[] = data?.message?.items || [];
    const papers: RetrievedAcademicPaper[] = [];

    for (const item of items) {
      const doi = item.DOI;
      const title = Array.isArray(item.title) ? item.title[0] : item.title;
      if (!doi || !title) continue;

      const authors = Array.isArray(item.author)
        ? item.author
            .map((a: any) => [a.given, a.family].filter(Boolean).join(' ').trim())
            .filter(Boolean)
        : [];

      const dateParts = item.published?.['date-parts']?.[0] || item.created?.['date-parts']?.[0];
      const pubDate = Array.isArray(dateParts)
        ? dateParts.map((n: number) => String(n).padStart(2, '0')).join('-')
        : null;

      const abstract = item.abstract ? stripXmlTags(item.abstract) : null;
      const references = Array.isArray(item.reference)
        ? item.reference
            .slice(0, 10)
            .map((r: any) => r.DOI || r['article-title'] || r.unstructured)
            .filter(Boolean)
        : [];

      papers.push({
        paperKey: `doi:${doi.toLowerCase()}`,
        source: 'CROSSREF',
        externalId: doi,
        title: stripXmlTags(String(title)),
        authors,
        publicationDate: pubDate,
        abstract,
        sourceUrl: item.URL || `https://doi.org/${doi}`,
        pdfUrl: null,
        accessLevel: abstract ? 'ABSTRACT_ONLY' : 'METADATA_ONLY',
        metadata: {
          doi,
          venue: Array.isArray(item['container-title']) ? item['container-title'][0] : null,
          citationCount: typeof item['is-referenced-by-count'] === 'number' ? item['is-referenced-by-count'] : null,
          referencesCount: typeof item['references-count'] === 'number' ? item['references-count'] : null,
          references,
          license: item.license?.[0]?.URL || null,
          retrievalMethod: 'Crossref REST API (api.crossref.org/works)',
          accessNote: abstract
            ? 'Metadata and publisher-supplied abstract retrieved via Crossref.'
            : 'Metadata-only record from Crossref (full text behind publisher access).',
        },
      });
    }

    return {
      papers,
      report: { source: 'CROSSREF', status: 'OK', count: papers.length, endpoint },
    };
  } catch (err: any) {
    return {
      papers: [],
      report: { source: 'CROSSREF', status: 'ERROR', count: 0, endpoint, error: err?.message || 'Crossref request failed' },
    };
  }
}

/**
 * 3. OpenAlex REST API Adapter
 * Documented endpoint: https://api.openalex.org/works
 */
export async function searchOpenAlex(params: AcademicSearchParams): Promise<{
  papers: RetrievedAcademicPaper[];
  report: SourceSearchReport;
}> {
  const limit = Math.min(Math.max(params.limitPerSource ?? 5, 1), 15);
  const url = new URL('https://api.openalex.org/works');
  url.searchParams.set('per-page', String(limit));
  url.searchParams.set('mailto', 'research@axiom-quant.local');

  const searchTerms = [params.query, params.title, params.author].filter((v) => v && v.trim()).join(' ');
  if (searchTerms) url.searchParams.set('search', searchTerms);

  const filters: string[] = [];
  if (params.dateFrom) filters.push(`from_publication_date:${params.dateFrom}`);
  if (params.dateTo) filters.push(`to_publication_date:${params.dateTo}`);
  if (filters.length > 0) url.searchParams.set('filter', filters.join(','));

  const endpoint = url.toString();

  try {
    const res = await fetchWithTimeout(endpoint);
    if (!res.ok) {
      return {
        papers: [],
        report: { source: 'OPENALEX', status: 'ERROR', count: 0, endpoint, error: `HTTP ${res.status}` },
      };
    }
    const data: any = await res.json();
    const results: any[] = data?.results || [];
    const papers: RetrievedAcademicPaper[] = [];

    for (const work of results) {
      const oaId = String(work.id || '').replace(/^https?:\/\/openalex\.org\//, '');
      const title = work.display_name || work.title;
      if (!oaId || !title) continue;

      const authors = Array.isArray(work.authorships)
        ? work.authorships
            .map((a: any) => a?.author?.display_name)
            .filter(Boolean)
        : [];

      const abstract = reconstructOpenAlexAbstract(work.abstract_inverted_index);
      const doi = work.doi ? String(work.doi).replace(/^https?:\/\/doi\.org\//, '') : null;
      const pdfUrl = work.open_access?.oa_url || work.best_oa_location?.pdf_url || null;
      const sourceUrl = work.doi || work.id;

      papers.push({
        paperKey: `openalex:${oaId}`,
        source: 'OPENALEX',
        externalId: oaId,
        title: String(title).trim(),
        authors,
        publicationDate: work.publication_date || (work.publication_year ? String(work.publication_year) : null),
        abstract,
        sourceUrl,
        pdfUrl,
        accessLevel: abstract ? 'ABSTRACT_ONLY' : 'METADATA_ONLY',
        metadata: {
          doi,
          venue: work.primary_location?.source?.display_name || null,
          citationCount: typeof work.cited_by_count === 'number' ? work.cited_by_count : null,
          referencesCount: Array.isArray(work.referenced_works) ? work.referenced_works.length : null,
          references: Array.isArray(work.referenced_works) ? work.referenced_works.slice(0, 10) : [],
          categories: Array.isArray(work.concepts) ? work.concepts.slice(0, 5).map((c: any) => c.display_name) : [],
          license: work.best_oa_location?.license || null,
          retrievalMethod: 'OpenAlex REST API (api.openalex.org/works)',
          accessNote: abstract
            ? 'Scholarly metadata and inverted-index abstract retrieved via OpenAlex.'
            : 'Metadata and citation graph retrieved via OpenAlex (abstract unavailable).',
        },
      });
    }

    return {
      papers,
      report: { source: 'OPENALEX', status: 'OK', count: papers.length, endpoint },
    };
  } catch (err: any) {
    return {
      papers: [],
      report: { source: 'OPENALEX', status: 'ERROR', count: 0, endpoint, error: err?.message || 'OpenAlex request failed' },
    };
  }
}

/**
 * 4. SSRN Public Metadata Adapter
 * Uses permitted Crossref SSRN DOI prefix (10.2139) to retrieve publicly indexed SSRN working papers
 * without scraping protected pages or bypassing SSRN authentication/Cloudflare controls.
 */
export async function searchSsrnPublicMetadata(params: AcademicSearchParams): Promise<{
  papers: RetrievedAcademicPaper[];
  report: SourceSearchReport;
}> {
  const limit = Math.min(Math.max(params.limitPerSource ?? 5, 1), 15);
  const url = new URL('https://api.crossref.org/works');
  url.searchParams.set('rows', String(limit));
  if (params.query?.trim()) url.searchParams.set('query', params.query.trim());
  if (params.title?.trim()) url.searchParams.set('query.title', params.title.trim());
  if (params.author?.trim()) url.searchParams.set('query.author', params.author.trim());

  const filters = ['prefix:10.2139'];
  if (params.dateFrom) filters.push(`from-pub-date:${params.dateFrom}`);
  if (params.dateTo) filters.push(`until-pub-date:${params.dateTo}`);
  url.searchParams.set('filter', filters.join(','));

  const endpoint = url.toString();

  try {
    const res = await fetchWithTimeout(endpoint);
    if (!res.ok) {
      return {
        papers: [],
        report: { source: 'SSRN', status: 'ERROR', count: 0, endpoint, error: `HTTP ${res.status}` },
      };
    }
    const data: any = await res.json();
    const items: any[] = data?.message?.items || [];
    const papers: RetrievedAcademicPaper[] = [];

    for (const item of items) {
      const doi = String(item.DOI || '');
      const title = Array.isArray(item.title) ? item.title[0] : item.title;
      if (!doi || !title) continue;

      const ssrnMatch = doi.match(/ssrn\.(\d+)/i);
      const ssrnId = ssrnMatch?.[1] || doi;
      const sourceUrl = ssrnMatch
        ? `https://papers.ssrn.com/sol3/papers.cfm?abstract_id=${ssrnMatch[1]}`
        : item.URL || `https://doi.org/${doi}`;

      const authors = Array.isArray(item.author)
        ? item.author
            .map((a: any) => [a.given, a.family].filter(Boolean).join(' ').trim())
            .filter(Boolean)
        : [];

      const dateParts = item.published?.['date-parts']?.[0] || item.created?.['date-parts']?.[0];
      const pubDate = Array.isArray(dateParts)
        ? dateParts.map((n: number) => String(n).padStart(2, '0')).join('-')
        : null;

      const abstract = item.abstract ? stripXmlTags(item.abstract) : null;

      papers.push({
        paperKey: `ssrn:${ssrnId}`,
        source: 'SSRN',
        externalId: ssrnId,
        title: stripXmlTags(String(title)),
        authors,
        publicationDate: pubDate,
        abstract,
        sourceUrl,
        pdfUrl: null,
        accessLevel: abstract ? 'ABSTRACT_ONLY' : 'METADATA_ONLY',
        metadata: {
          doi,
          venue: 'SSRN Electronic Journal (indexed via Crossref Metadata)',
          citationCount: typeof item['is-referenced-by-count'] === 'number' ? item['is-referenced-by-count'] : null,
          referencesCount: typeof item['references-count'] === 'number' ? item['references-count'] : null,
          retrievalMethod: 'Crossref Metadata (SSRN DOI prefix 10.2139)',
          accessNote:
            'Crossref metadata record for SSRN DOI 10.2139 (NOT directly retrieved SSRN full text). Direct SSRN scraping is avoided to respect SSRN access terms.',
        },
      });
    }

    return {
      papers,
      report: { source: 'SSRN', status: 'OK', count: papers.length, endpoint },
    };
  } catch (err: any) {
    return {
      papers: [],
      report: { source: 'SSRN', status: 'ERROR', count: 0, endpoint, error: err?.message || 'SSRN metadata request failed' },
    };
  }
}

export async function searchAllAcademicSources(params: AcademicSearchParams): Promise<{
  papers: RetrievedAcademicPaper[];
  reports: SourceSearchReport[];
}> {
  const sources = params.sources.length > 0 ? params.sources : (['ARXIV', 'SSRN', 'CROSSREF', 'OPENALEX'] as AcademicSourceId[]);
  const tasks = sources.map((src) => {
    switch (src) {
      case 'ARXIV':
        return searchArxiv(params);
      case 'CROSSREF':
        return searchCrossref(params);
      case 'OPENALEX':
        return searchOpenAlex(params);
      case 'SSRN':
        return searchSsrnPublicMetadata(params);
    }
  });

  const settled = await Promise.all(tasks);
  const papers: RetrievedAcademicPaper[] = [];
  const reports: SourceSearchReport[] = [];
  const seenKeys = new Set<string>();

  for (const res of settled) {
    reports.push(res.report);
    for (const p of res.papers) {
      if (!seenKeys.has(p.paperKey)) {
        seenKeys.add(p.paperKey);
        papers.push(p);
      }
    }
  }

  return { papers, reports };
}
