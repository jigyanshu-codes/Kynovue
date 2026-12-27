const dns = require('dns');
const fs = require('fs');
const path = require('path');

// Avoid IPv6 stalls to TMDB in this network environment
if (typeof dns.setDefaultResultOrder === 'function') {
  dns.setDefaultResultOrder('ipv4first');
}

const TMDB_API_KEY = process.env.TMDB_API_KEY || '';
const TMDB_API_BASE = (process.env.TMDB_API_BASE || 'https://api.tmdb.org/3').replace(/\/+$/, '');
const TMDB_IMG_BASE = 'https://image.tmdb.org/t/p';
const CACHE_PATH = path.join(__dirname, '..', 'data', 'tmdbArtwork.json');

let artworkCache = {};
try {
  if (fs.existsSync(CACHE_PATH)) {
    artworkCache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
  }
} catch {
  artworkCache = {};
}

const inFlight = new Map();
let saveTimer = null;

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.writeFileSync(CACHE_PATH, JSON.stringify(artworkCache, null, 2));
    } catch {
      // ignore disk write errors
    }
  }, 400);
}

function flushCache() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  fs.writeFileSync(CACHE_PATH, JSON.stringify(artworkCache, null, 2));
}

function cleanQueryTitle(raw) {
  return String(raw || '')
    .replace(/\s*\((?:U\.S\.|US|UK|Hindi|Tamil|Telugu|Dubbed|Subbed|Extended|Unrated)\)\s*/gi, ' ')
    .replace(/\s*\[[^\]]+\]\s*/g, ' ')
    .replace(/\s*:\s*Part\s*\d+\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function tmdbGet(endpoint, params = {}) {
  if (!TMDB_API_KEY) return null;
  const qs = new URLSearchParams({ api_key: TMDB_API_KEY, ...params });
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${TMDB_API_BASE}${endpoint}?${qs.toString()}`, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(tid);
  }
}

function pickBestMatch(results, queryTitle, targetYear, mediaType) {
  if (!Array.isArray(results) || results.length === 0) return null;
  const normQ = cleanQueryTitle(queryTitle).toLowerCase();
  const yr = parseInt(targetYear, 10) || 0;

  let best = results[0];
  let bestScore = -1e9;

  for (const r of results.slice(0, 8)) {
    const candidateName = cleanQueryTitle(
      mediaType === 'tv' ? r.name || r.original_name : r.title || r.original_title
    ).toLowerCase();
    const releaseStr = mediaType === 'tv' ? r.first_air_date : r.release_date;
    const candidateYr = parseInt(String(releaseStr || '').slice(0, 4), 10) || 0;

    let score = Math.min(Number(r.popularity || 0), 150) * 0.2;
    if (candidateName === normQ) score += 100;
    else if (candidateName.startsWith(normQ) || normQ.startsWith(candidateName)) score += 45;

    if (yr && candidateYr) {
      const diff = Math.abs(yr - candidateYr);
      if (diff === 0) score += 60;
      else if (diff === 1) score += 30;
      else if (diff > 3) score -= 35;
    }
    if (r.backdrop_path) score += 10;

    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

function pickBestLogo(logos) {
  if (!Array.isArray(logos) || logos.length === 0) return null;
  const scored = logos
    .filter((l) => l && l.file_path && !/\.svg$/i.test(l.file_path))
    .map((l) => {
      let score = 0;
      if (l.iso_639_1 === 'en') score += 80;
      else if (l.iso_639_1 === null) score += 50;
      else if (l.iso_639_1 === 'hi') score += 40;
      else score -= 30;

      // Prefer landscape wordmarks over narrow tall badges
      const ar = Number(l.aspect_ratio || 1);
      if (ar >= 1.3 && ar <= 6.0) score += 35;
      else if (ar < 1.0) score -= 20;

      if ((l.width || 0) >= 500) score += 15;
      score += Number(l.vote_average || 0) * 3;
      score += Math.min(Number(l.vote_count || 0), 10) * 2;
      return { logo: l, score };
    })
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) return scored[0].logo;
  // Fallback including SVGs if no PNG logo exists
  const anyLogo = logos.find((l) => l && l.file_path && (l.iso_639_1 === 'en' || l.iso_639_1 === null)) || logos[0];
  return anyLogo || null;
}

function pickBestBackdrop(backdrops, fallbackPath) {
  if (Array.isArray(backdrops) && backdrops.length > 0) {
    const clean = backdrops
      .filter((b) => b && b.file_path && Number(b.aspect_ratio || 0) >= 1.5)
      .map((b) => {
        let score = Number(b.vote_average || 0) * 4 + Math.min(Number(b.vote_count || 0), 12) * 2;
        if (b.iso_639_1 === null) score += 70; // Prefer textless backdrops
        if ((b.width || 0) >= 1920) score += 15;
        return { item: b, score };
      })
      .sort((a, b) => b.score - a.score);
    if (clean[0]?.item?.file_path) return `${TMDB_IMG_BASE}/w1280${clean[0].item.file_path}`;
  }
  return fallbackPath ? `${TMDB_IMG_BASE}/w1280${fallbackPath}` : '';
}

async function resolveArtwork(id, meta = {}) {
  const sid = String(id || '');
  if (!sid) return null;
  if (artworkCache[sid] && (artworkCache[sid].logo || artworkCache[sid].checkedAt)) {
    return artworkCache[sid];
  }
  if (inFlight.has(sid)) return inFlight.get(sid);

  const p = (async () => {
    const rawTitle = meta.title || '';
    const cleanTitle = cleanQueryTitle(rawTitle);
    if (!cleanTitle || /^(NetMirror )?Title #\d+$/i.test(cleanTitle) || !TMDB_API_KEY) {
      return null;
    }

    const preferredType = meta.type === 't' ? 'tv' : 'movie';
    const altType = preferredType === 'tv' ? 'movie' : 'tv';
    const year = String(meta.year || '').replace(/[^0-9]/g, '').slice(0, 4);

    let mediaType = preferredType;
    let match = null;

    // 1. Exact preferred type + clean title (+ year filter if available)
    const searchParams = { query: cleanTitle, include_adult: 'false' };
    if (year) {
      searchParams[preferredType === 'tv' ? 'first_air_date_year' : 'year'] = year;
    }
    let searchRes = await tmdbGet(`/search/${preferredType}`, searchParams);
    match = pickBestMatch(searchRes?.results, cleanTitle, year, preferredType);

    // 2. Retry preferred type without strict year constraint
    if (!match && year) {
      searchRes = await tmdbGet(`/search/${preferredType}`, { query: cleanTitle, include_adult: 'false' });
      match = pickBestMatch(searchRes?.results, cleanTitle, year, preferredType);
    }

    // 3. Fallback to alternate type (e.g. documentary series tagged as movie or vice versa)
    if (!match) {
      mediaType = altType;
      searchRes = await tmdbGet(`/search/${altType}`, { query: cleanTitle, include_adult: 'false' });
      match = pickBestMatch(searchRes?.results, cleanTitle, year, altType);
    }

    if (!match) {
      const empty = { logo: '', backdrop: '', tmdbId: null, mediaType: null, checkedAt: Date.now() };
      artworkCache[sid] = empty;
      scheduleSave();
      return empty;
    }

    const images = await tmdbGet(`/${mediaType}/${match.id}/images`, {
      include_image_language: 'en,hi,null'
    });
    const bestLogo = pickBestLogo(images?.logos || []);
    const bestBackdrop = pickBestBackdrop(images?.backdrops || [], match.backdrop_path);

    const entry = {
      tmdbId: match.id,
      mediaType,
      logo: bestLogo?.file_path ? `${TMDB_IMG_BASE}/w500${bestLogo.file_path}` : '',
      logoAspect: bestLogo?.aspect_ratio || null,
      backdrop: bestBackdrop,
      checkedAt: Date.now()
    };
    artworkCache[sid] = entry;
    scheduleSave();
    return entry;
  })();

  inFlight.set(sid, p);
  try {
    return await p;
  } finally {
    inFlight.delete(sid);
  }
}

function getCachedArtwork(id) {
  return artworkCache[String(id || '')] || null;
}

function parseTmdbId(rawId) {
  const s = String(rawId || '').trim();
  let m = s.match(/^tmdb-(m|t)-(\d+)$/i);
  if (m) return { kind: m[1].toLowerCase(), mediaType: m[1].toLowerCase() === 't' ? 'tv' : 'movie', tmdbId: Number(m[2]) };
  m = s.match(/^tmdb-e-(\d+)-(\d+)-(\d+)$/i);
  if (m) return { kind: 'e', mediaType: 'tv', tmdbId: Number(m[1]), season: Number(m[2]), episode: Number(m[3]) };
  return null;
}

async function searchMulti(query) {
  const q = cleanQueryTitle(query);
  if (!q || !TMDB_API_KEY) return [];
  const data = await tmdbGet('/search/multi', { query: q, include_adult: 'false' });
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .filter((r) => r && (r.media_type === 'movie' || r.media_type === 'tv') && (r.title || r.name))
    .slice(0, 18)
    .map((r) => {
      const isTv = r.media_type === 'tv';
      const dateStr = isTv ? r.first_air_date : r.release_date;
      const yr = dateStr ? String(dateStr).slice(0, 4) : '';
      return {
        id: `tmdb-${isTv ? 't' : 'm'}-${r.id}`,
        t: isTv ? (r.name || r.original_name) : (r.title || r.original_title),
        y: yr,
        tp: isTv ? 't' : 'm',
        hdsd: 'HD',
        poster: r.poster_path ? `${TMDB_IMG_BASE}/w500${r.poster_path}` : '',
        backdrop: r.backdrop_path ? `${TMDB_IMG_BASE}/w1280${r.backdrop_path}` : '',
        tmdbId: r.id,
        mediaType: r.media_type
      };
    });
}

async function getTmdbSeasonEpisodes(tmdbId, seasonNum = 1) {
  const sNum = Number(seasonNum) || 1;
  const data = await tmdbGet(`/tv/${tmdbId}/season/${sNum}`);
  const eps = Array.isArray(data?.episodes) ? data.episodes : [];
  return eps.map((ep) => ({
    id: `tmdb-e-${tmdbId}-${sNum}-${ep.episode_number}`,
    ep: String(ep.episode_number),
    s: String(sNum),
    t: ep.name || `Episode ${ep.episode_number}`,
    ep_desc: ep.overview || '',
    time: ep.runtime ? `${ep.runtime}m` : '',
    img: ep.still_path ? `${TMDB_IMG_BASE}/w500${ep.still_path}` : ''
  }));
}

async function getTmdbTitleDetails(mediaType, tmdbId) {
  const isTv = mediaType === 'tv' || mediaType === 't';
  const mt = isTv ? 'tv' : 'movie';
  const details = await tmdbGet(`/${mt}/${tmdbId}`, {
    append_to_response: 'credits,content_ratings,release_dates,recommendations,external_ids,images',
    include_image_language: 'en,hi,null'
  });
  if (!details || (!details.title && !details.name)) return null;

  const title = isTv ? (details.name || details.original_name) : (details.title || details.original_title);
  const dateStr = isTv ? details.first_air_date : details.release_date;
  const year = dateStr ? String(dateStr).slice(0, 4) : '';
  const bestLogo = pickBestLogo(details.images?.logos || []);
  const bestBackdrop = pickBestBackdrop(details.images?.backdrops || [], details.backdrop_path);
  const poster = details.poster_path ? `${TMDB_IMG_BASE}/w500${details.poster_path}` : '';
  const backdrop = details.backdrop_path ? `${TMDB_IMG_BASE}/w1280${details.backdrop_path}` : poster;
  const genres = Array.isArray(details.genres) ? details.genres.map((g) => g.name).join(', ') : '';
  const cast = Array.isArray(details.credits?.cast)
    ? details.credits.cast.slice(0, 6).map((c) => c.name).join(', ')
    : '';
  const creators = isTv
    ? (Array.isArray(details.created_by) ? details.created_by.map((c) => c.name).join(', ') : '')
    : (Array.isArray(details.credits?.crew)
        ? details.credits.crew.filter((c) => c.job === 'Director').map((c) => c.name).slice(0, 2).join(', ')
        : '');

  let ua = '';
  if (isTv && Array.isArray(details.content_ratings?.results)) {
    const us = details.content_ratings.results.find((r) => r.iso_3166_1 === 'US') || details.content_ratings.results[0];
    ua = us?.rating || '';
  } else if (!isTv && Array.isArray(details.release_dates?.results)) {
    const us = details.release_dates.results.find((r) => r.iso_3166_1 === 'US') || details.release_dates.results[0];
    const cert = us?.release_dates?.find((x) => x.certification)?.certification;
    ua = cert || '';
  }

  let runtime = '';
  if (!isTv && details.runtime) {
    const h = Math.floor(details.runtime / 60);
    const m = details.runtime % 60;
    runtime = h ? `${h}h ${m}m` : `${m}m`;
  } else if (isTv && details.number_of_seasons) {
    runtime = `${details.number_of_seasons} Season${details.number_of_seasons > 1 ? 's' : ''}`;
  }

  let season = [];
  let episodes = [];
  if (isTv && Array.isArray(details.seasons)) {
    const validSeasons = details.seasons
      .filter((s) => Number(s.season_number) >= 1 && Number(s.episode_count) > 0)
      .sort((a, b) => a.season_number - b.season_number);
    season = validSeasons.map((s) => ({
      id: `tmdb-s-${tmdbId}-${s.season_number}`,
      s: String(s.season_number),
      ep: String(s.episode_count),
      sele: s.season_number === (validSeasons[0]?.season_number || 1) ? ' selected' : ''
    }));
    if (validSeasons.length > 0) {
      episodes = await getTmdbSeasonEpisodes(tmdbId, validSeasons[0].season_number);
    }
  }

  const recs = Array.isArray(details.recommendations?.results) ? details.recommendations.results : [];
  const suggest = recs.slice(0, 6).map((r) => {
    const rTv = (r.media_type || mt) === 'tv';
    return {
      id: `tmdb-${rTv ? 't' : 'm'}-${r.id}`,
      title: rTv ? (r.name || r.original_name) : (r.title || r.original_title),
      poster: r.poster_path ? `${TMDB_IMG_BASE}/w500${r.poster_path}` : '',
      y: String((rTv ? r.first_air_date : r.release_date) || '').slice(0, 4),
      d: r.overview || ''
    };
  });

  return {
    status: 'y',
    id: `tmdb-${isTv ? 't' : 'm'}-${tmdbId}`,
    tmdbId,
    imdbId: details.external_ids?.imdb_id || '',
    type: isTv ? 't' : 'm',
    title,
    year,
    ua: ua || (details.adult ? 'A' : 'U/A'),
    runtime,
    hdsd: 'HD',
    genre: genres,
    cast,
    ...(isTv ? { creator: creators } : { director: creators }),
    desc: details.overview || '',
    poster,
    backdrop,
    cleanBackdrop: bestBackdrop,
    logo: bestLogo?.file_path ? `${TMDB_IMG_BASE}/w500${bestLogo.file_path}` : '',
    season,
    episodes,
    suggest
  };
}

const TMDB_GENRE_IDS = {
  action: { m: 28, t: 10759 },
  adventure: { m: 12, t: 10759 },
  animation: { m: 16, t: 16 },
  comedy: { m: 35, t: 35 },
  crime: { m: 80, t: 80 },
  documentary: { m: 99, t: 99 },
  drama: { m: 18, t: 18 },
  fantasy: { m: 14, t: 10765 },
  horror: { m: 27, t: 9648 },
  mystery: { m: 9648, t: 9648 },
  romance: { m: 10749, t: 18 },
  'sci-fi': { m: 878, t: 10765 },
  thriller: { m: 53, t: 9648 }
};

async function discoverByGenre(genreName, type = 'm') {
  const isTv = type === 't';
  const key = String(genreName || '').trim().toLowerCase();
  const gid = TMDB_GENRE_IDS[key]?.[isTv ? 't' : 'm'];
  if (!gid) return [];
  const data = await tmdbGet(isTv ? '/discover/tv' : '/discover/movie', {
    with_genres: String(gid),
    sort_by: 'popularity.desc',
    include_adult: 'false',
    'vote_count.gte': '120',
    language: 'en-US',
    page: '1'
  });
  const rows = Array.isArray(data?.results) ? data.results : [];
  return rows
    .filter((r) => r && r.id && (r.backdrop_path || r.poster_path))
    .map((r) => {
      const title = isTv ? r.name : r.title;
      const dateStr = isTv ? r.first_air_date : r.release_date;
      const year = dateStr ? String(dateStr).slice(0, 4) : '';
      const rating = Number(r.vote_average) > 0 ? Number(r.vote_average).toFixed(1) : '';
      return {
        id: `tmdb-${isTv ? 't' : 'm'}-${r.id}`,
        tmdbId: r.id,
        title: title || '',
        t: title || '',
        year,
        y: year,
        rating,
        type: isTv ? 't' : 'm',
        tp: isTv ? 't' : 'm',
        hdsd: 'HD',
        poster: r.backdrop_path
          ? `${TMDB_IMG_BASE}/w780${r.backdrop_path}`
          : `${TMDB_IMG_BASE}/w500${r.poster_path}`,
        backdrop: r.backdrop_path
          ? `${TMDB_IMG_BASE}/w1280${r.backdrop_path}`
          : `${TMDB_IMG_BASE}/w780${r.poster_path}`
      };
    });
}

module.exports = {
  resolveArtwork,
  getCachedArtwork,
  parseTmdbId,
  searchMulti,
  discoverByGenre,
  getTmdbSeasonEpisodes,
  getTmdbTitleDetails,
  flushCache,
  getCacheCount: () => Object.keys(artworkCache).length
};
