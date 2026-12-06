"use strict";

(() => {
  const maxFileBytes = 6 * 1024 * 1024;
  const idPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const imdbIdPattern = /^tt[0-9]{7,12}$/;
  const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";

  function watchOption(input) {
    if (!input || typeof input.url !== "string" || input.url.length > 2000) return null;
    try {
      const url = new URL(input.url);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.href.includes("#")
          || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(url.hostname)
          || /\.(?:local|localhost|test|invalid|example|internal|onion)$/i.test(url.hostname)) return null;
      return {url: url.href, provider: text(input.provider, 50) || url.hostname, quality: text(input.quality, 20)};
    } catch {
      return null;
    }
  }

  function validate(data, options = {}) {
    if (!data || data.version !== 1) throw new Error("Нужен JSON-каталог версии 1.");
    const source = options.builtIn ? "wikidata" : data.source === "imdb" ? "imdb" : "local";
    const ids = new Set();
    const result = {source};

    for (const kind of ["movie", "series"]) {
      const titles = data[kind];
      if (!Array.isArray(titles) || titles.length > 500) throw new Error("В каждом разделе должно быть до 500 позиций.");
      result[kind] = titles.map((entry, index) => {
        const title = text(entry?.title, 300);
        const id = entry?.id;
        if (typeof id !== "string" || !idPattern.test(id) || ids.has(id) || !title
            || !Number.isInteger(entry.year) || entry.year < 1800 || entry.year > 2199
            || !Array.isArray(entry.genres)) throw new Error(`Проверь позицию № ${index + 1} в разделе ${kind}.`);
        ids.add(id);
        const rating = Number.isFinite(entry.rating) && entry.rating >= 0 && entry.rating <= 10 ? entry.rating : null;
        return {
          id, kind, title, rating, year: entry.year, rank: index + 1,
          imdb: source === "imdb" && imdbIdPattern.test(id),
          original: text(entry.original, 300),
          end: Number.isInteger(entry.end) && entry.end >= entry.year && entry.end < 2200 ? entry.end : 0,
          minutes: Number.isInteger(entry.minutes) && entry.minutes > 0 && entry.minutes <= 100000 ? entry.minutes : 0,
          genres: entry.genres.filter((genre) => typeof genre === "string" && /^[A-Za-z-]{2,30}$/.test(genre)).slice(0, 10),
          plot: text(entry.plot, 3000),
          watch: Array.isArray(entry.watch) ? entry.watch.slice(0, 6).map(watchOption).filter(Boolean) : []
        };
      });
    }

    if (ids.size === 0) throw new Error("В каталоге должна быть хотя бы одна позиция.");
    return result;
  }

  async function fromFile(file) {
    if (file.size > maxFileBytes) throw new Error("Максимальный размер файла — 6 МБ.");
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error("Файл не удалось прочитать как JSON.");
    }
    return validate(data);
  }

  window.catalogImport = {validate, fromFile};
})();
