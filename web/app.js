"use strict";

const byId = (id) => document.getElementById(id);
const builtInCatalog = window.catalogImport.validate(window.BUILTIN_CATALOG, {builtIn: true});
let library = builtInCatalog;
let byFilmId = indexTitles(library);
const spin = byId("spin");
const hub = byId("hub");
const wheelFree = byId("wheel-free");
const catalogFree = byId("catalog-free");
const search = byId("search");
const genreFilter = byId("genre-filter");
const reel = byId("reel");
const dialog = byId("movie-dialog");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const formatNumber = new Intl.NumberFormat("ru");
const plural = new Intl.PluralRules("ru");
const genres = {
  Action: "Боевик", Adventure: "Приключения", Animation: "Анимация", Biography: "Биография",
  Comedy: "Комедия", Crime: "Криминал", Documentary: "Документальный", Drama: "Драма",
  Family: "Семейный", Fantasy: "Фэнтези", "Film-Noir": "Нуар", History: "Исторический",
  Horror: "Ужасы", Music: "Музыка", Musical: "Мюзикл", Mystery: "Детектив",
  Romance: "Мелодрама", "Sci-Fi": "Фантастика", Sport: "Спорт", Thriller: "Триллер",
  War: "Военный", Western: "Вестерн", "Reality-TV": "Реалити-шоу", "Game-Show": "Телеигра",
  "Talk-Show": "Ток-шоу", News: "Новости", "Short": "Короткометражный"
};
const moods = [
  {
    name: "Поднять настроение", tone: "#413950", line: "#bca5d5",
    filter: (film) => film.genres.includes("Comedy")
  },
  {
    name: "Пощекотать нервы", tone: "#4b323b", line: "#d29393",
    filter: (film) => film.genres.some((genre) => ["Horror", "Thriller"].includes(genre))
  },
  {
    name: "Вдохновиться", tone: "#514035", line: "#deb17d",
    filter: (film) => film.genres.some((genre) => ["Biography", "Music", "Sport"].includes(genre))
  },
  {
    name: "Уютный вечер", tone: "#343e47", line: "#95bdc0",
    filter: (film) => film.genres.includes("Family")
  },
  {
    name: "На двоих", tone: "#503549", line: "#d59cb9",
    filter: (film) => film.genres.includes("Romance")
  },
  {
    name: "В другие миры", tone: "#343855", line: "#a3a9dc",
    filter: (film) => film.genres.some((genre) => ["Fantasy", "Sci-Fi"].includes(genre))
  },
  {
    name: "Кино до 100 минут", tone: "#42403b", line: "#cdb484",
    filter: (film) => film.kind === "movie" && film.minutes >= 40 && film.minutes <= 100
  }
];
const pageSize = 25;
const storageKey = "kinoroulette-history-v1";
let rotation = 0;
let spinning = false;
let page = 0;
let media = new URLSearchParams(location.search).get("type") === "series" ? "series" : "movie";
let activeCollection = null;
let collectionTab = "mood";
let collection = null;
let collectionLimit = pageSize;
let openedFilm = null;
let history = readHistory();
let importing = false;

function indexTitles(catalog) {
  return new Map([...catalog.movie, ...catalog.series].map((film) => [film.id, film]));
}

function filmCount(count, kind = media) {
  const forms = kind === "series"
    ? {one: "сериал", few: "сериала", many: "сериалов", other: "сериала"}
    : {one: "фильм", few: "фильма", many: "фильмов", other: "фильма"};
  const form = forms[plural.select(count)];
  return `${formatNumber.format(count)} ${form}`;
}

function readHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string").slice(0, 60) : [];
  } catch {
    return [];
  }
}

function recordFilm(film) {
  history = [film.id, ...history].slice(0, 60);
  try {
    localStorage.setItem(storageKey, JSON.stringify(history));
  } catch {
    // Keep the current history available when browser storage is disabled.
  }
  renderHistory();
}

function element(tag, classes, content) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (content !== undefined) node.textContent = content;
  return node;
}

function externalLink(label, url, classes = "") {
  const link = element("a", classes, label);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function hasFreeWatch(film) {
  return film.watch.length > 0;
}

function filmKind(film) {
  return film.kind === "series" ? "series" : "movie";
}

function yearText(film) {
  return film.end && film.end !== film.year ? `${film.year}–${film.end}` : String(film.year);
}

function pool() {
  const options = activeCollection?.films ?? library[media];
  return wheelFree.checked ? options.filter(hasFreeWatch) : options;
}

function refreshWheel() {
  const candidates = activeCollection?.films ?? library[media];
  byId("wheel-total").textContent = filmCount(library[media].length);
  byId("active-collection").hidden = !activeCollection;
  byId("active-collection-name").textContent = activeCollection?.name ?? "";
  byId("empty-pool").hidden = !wheelFree.checked || pool().length > 0;
  byId("load-error").hidden = library[media].length > 0;
  wheelFree.disabled = spinning || (!wheelFree.checked && !candidates.some(hasFreeWatch));
  setSpinState(spinning);
  drawWheel();
}

function showMediaControls() {
  for (const button of document.querySelectorAll("[data-media]")) {
    button.setAttribute("aria-pressed", String(button.dataset.media === media));
    button.disabled = spinning;
  }
}

function setMedia(kind) {
  if (spinning || (kind === media && !activeCollection)) return;
  if (kind !== media) {
    search.value = "";
    page = 0;
    if (location.protocol === "https:" || location.protocol === "http:") {
      const url = new URL(location.href);
      if (kind === "series") url.searchParams.set("type", "series");
      else url.searchParams.delete("type");
      window.history.replaceState(null, "", url);
    }
  }
  media = kind;
  activeCollection = null;
  collection = null;
  showMediaControls();
  renderGenreFilter();
  renderCatalog();
  if (currentView() === "collections") renderCollections();
  refreshWheel();
}

function drawWheel() {
  const context = reel.getContext("2d");
  if (!context) return;
  const active = pool();
  const count = active.length;
  const center = reel.width / 2;
  const tau = 2 * Math.PI;
  const step = tau / Math.max(1, count);
  const top = -Math.PI / 2;
  const groupSize = count >= 100 ? 50 : Math.max(1, Math.ceil(count / 10));
  const palette = ["#514467", "#746184", "#996d78", "#bf8d7a", "#b8a37e", "#757695", "#645781", "#946b86", "#b68379", "#998b73"];
  context.clearRect(0, 0, reel.width, reel.height);
  context.save();
  context.translate(center, center);

  function ring(radius, color, width = 1) {
    context.beginPath();
    context.arc(0, 0, radius, 0, tau);
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }

  const base = context.createRadialGradient(0, 0, 80, 0, 0, 496);
  base.addColorStop(0, "#272034");
  base.addColorStop(1, "#211c2c");
  context.beginPath();
  context.arc(0, 0, 496, 0, tau);
  context.fillStyle = base;
  context.fill();
  ring(494, "#746b85", 2);
  ring(474, "#4d435c", 2);

  for (let index = 0; index < count; index += 1) {
    const angle = top + index * step;
    const group = Math.floor(index / groupSize) % palette.length;
    const startsGroup = index % groupSize === 0;
    const emphasized = count < 100 || index % 5 === 0;
    const outer = 413 - (index % 5 === 2 ? 10 : 0);
    context.save();
    context.rotate(angle);
    if (count < 60) {
      context.beginPath();
      context.arc(0, 0, 418, -step / 2 + .014, step / 2 - .014);
      context.arc(0, 0, 136, step / 2 - .014, -step / 2 + .014, true);
      context.closePath();
      context.fillStyle = palette[index % palette.length];
      context.globalAlpha = .38;
      context.fill();
    }
    context.beginPath();
    context.moveTo(startsGroup ? 125 : 149 + (index % 7) * 7, 0);
    context.lineTo(startsGroup ? 429 : outer, 0);
    context.strokeStyle = startsGroup ? "#c4a878" : palette[group];
    context.globalAlpha = emphasized ? .89 : .49;
    context.lineWidth = count < 50 ? 3 : emphasized ? 2 : 1.15;
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = startsGroup ? "#e4c384" : emphasized ? palette[group] : "#605468";
    if (startsGroup || emphasized || index % 2 === 0) {
      context.fillRect(startsGroup ? 455 : 465, startsGroup ? -1.6 : -1, startsGroup ? 13 : 7, startsGroup ? 3.2 : 2);
    }
    if (startsGroup && index !== 0) {
      context.translate(448, 0);
      context.rotate(Math.PI / 2);
      context.fillStyle = "#ece0ce";
      context.font = "700 20px system-ui";
      context.textAlign = "center";
      context.fillText(String(index + 1), 0, 5);
    }
    context.restore();
  }
  ring(418, "#ac8e7966", 1.4);
  ring(431, "#493d52", 1);
  ring(133, "#6a576a", 1);
  ring(115, "#40334d", 3);
  context.restore();
  byId("pool-count").textContent = filmCount(count);
}

function uniformIndex(count) {
  const size = 0x100000000;
  const limit = size - size % count;
  const draw = new Uint32Array(1);
  do {
    crypto.getRandomValues(draw);
  } while (draw[0] >= limit);
  return draw[0] % count;
}

function setSpinState(active) {
  spinning = active;
  spin.disabled = hub.disabled = active || importing || pool().length === 0;
  byId("spin-label").textContent = active ? "Колесо крутится…" : "Крутить колесо";
  showMediaControls();
  byId("clear-collection").disabled = active;
  byId("use-collection").disabled = active || !collection?.films.length;
  byId("catalog-file").disabled = active || importing;
  byId("reset-catalog").disabled = active || importing;
}

async function spinWheel() {
  const candidates = pool();
  if (spinning || importing || candidates.length === 0) return;
  wheelFree.disabled = true;
  setSpinState(true);
  byId("spin-status").textContent = "Колесо крутится";
  const index = uniformIndex(candidates.length);
  const winner = candidates[index];
  const target = (360 - index * 360 / candidates.length) % 360;
  const extra = (target - rotation + 360) % 360;
  if (!reducedMotion.matches && typeof reel.animate === "function") {
    const effect = reel.animate(
      [{transform: `rotate(${rotation}deg)`}, {transform: `rotate(${rotation + 1800 + extra}deg)`}],
      {duration: 3800, easing: "cubic-bezier(.15,.73,.11,1)", fill: "forwards"}
    );
    try {
      await effect.finished;
    } catch {
      // The selected film remains valid even when the animation is interrupted.
    }
    reel.style.transform = `rotate(${target}deg)`;
    effect.cancel();
  } else {
    reel.style.transform = `rotate(${target}deg)`;
  }
  rotation = target;
  setSpinState(false);
  refreshWheel();
  recordFilm(winner);
  byId("spin-status").textContent = `Выпал ${filmKind(winner) === "series" ? "сериал" : "фильм"} «${winner.title}»`;
  if (currentView() === "wheel" && !byId("about-dialog").open) showMovie(winner, true);
}

function score(film) {
  return film.rating.toFixed(1).replace(".", ",");
}

function genreText(film, limit = film.genres.length) {
  return film.genres.map((name) => genres[name]).filter(Boolean).slice(0, limit).join(", ");
}

function showMovie(film, won = false) {
  openedFilm = film;
  const isSeries = filmKind(film) === "series";
  byId("movie-kicker").textContent = won ? `Выпал ${isSeries ? "сериал" : "фильм"}` : `№ ${film.rank} в подборке`;
  byId("movie-title").textContent = film.title;
  const original = byId("movie-original");
  original.hidden = !film.original || film.original === film.title;
  original.textContent = film.original;
  const year = element("span", "", yearText(film));
  const metadata = [year];
  if (film.rating !== null) metadata.unshift(element("span", "score", `★ ${score(film)}${film.imdb ? " IMDb" : ""}`));
  if (!isSeries && film.minutes) metadata.push(element("span", "", `${film.minutes} мин`));
  if (genreText(film)) metadata.push(element("span", "", genreText(film, 3)));
  byId("movie-meta").replaceChildren(...metadata);
  byId("movie-plot").textContent = film.plot;
  byId("movie-plot").hidden = !film.plot;

  const links = film.watch.map((option, index) => {
    const classes = index === 0 ? "button button-main watch-link" : "button button-outline watch-link";
    const link = externalLink(`Смотреть бесплатно · ${option.provider}`, option.url, classes);
    if (option.quality) link.append(element("small", "", `${option.quality} по данным сайта`));
    return link;
  });
  byId("watch-status").textContent = "Для этой позиции в каталоге пока нет прямой ссылки на бесплатный просмотр.";
  byId("watch-status").hidden = links.length > 0;
  byId("watch-links").replaceChildren(...links);
  byId("movie-sources").replaceChildren();
  if (film.imdb) byId("movie-sources").append(externalLink("IMDb · данные о фильме или сериале", `https://www.imdb.com/title/${film.id}/`));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function filmRow(film, index, includeKind = false) {
  const item = element("li", "film-row");
  const button = element("button");
  button.type = "button";
  const detail = element("span");
  detail.append(element("span", "film-name", film.title));
  const info = [yearText(film), genreText(film, 2)];
  if (includeKind) info.unshift(filmKind(film) === "series" ? "Сериал" : "Фильм");
  if (hasFreeWatch(film)) info.push("Бесплатно");
  detail.append(element("span", "film-sub", info.filter(Boolean).join(" · ")));
  button.append(element("span", "place", String(index)), detail);
  if (film.rating !== null) button.append(element("span", "film-score", `★ ${score(film)}`));
  button.addEventListener("click", () => showMovie(film));
  item.append(button);
  return item;
}

function renderHistory() {
  const titles = history.map((id) => byFilmId.get(id)).filter(Boolean);
  const latest = titles[0];
  byId("latest").hidden = !latest;
  byId("latest-title").textContent = latest ? `${latest.title} (${yearText(latest)})` : "";
  byId("history-empty").hidden = titles.length > 0;
  byId("history-clear").hidden = history.length === 0;
  byId("history-list").replaceChildren(...titles.map((film, index) => filmRow(film, index + 1, true)));
}

function normalized(text) {
  return text.toLocaleLowerCase("ru").replaceAll("ё", "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function renderCatalog() {
  const terms = normalized(search.value).split(" ").filter(Boolean);
  const selected = library[media].filter((film) => {
    if (catalogFree.checked && !hasFreeWatch(film)) return false;
    if (genreFilter.value && !film.genres.includes(genreFilter.value)) return false;
    if (terms.length === 0) return true;
    const properties = normalized([film.title, film.original, yearText(film), genreText(film)].join(" "));
    return terms.every((term) => properties.includes(term));
  });
  const pages = Math.ceil(selected.length / pageSize);
  page = Math.max(0, Math.min(page, pages - 1));
  const entries = selected.slice(page * pageSize, (page + 1) * pageSize);
  catalogFree.disabled = !catalogFree.checked && !library[media].some(hasFreeWatch);
  byId("list-count").textContent = selected.length ? filmCount(selected.length) : "Ничего не найдено";
  byId("films").replaceChildren(...entries.map((film) => filmRow(film, film.rank)));
  byId("pagination").hidden = pages <= 1;
  byId("catalog-prev").disabled = page === 0;
  byId("catalog-next").disabled = page + 1 >= pages;
  byId("page-count").textContent = `${page + 1} из ${pages}`;
}

function renderGenreFilter() {
  const keys = new Set(library[media].flatMap((film) => film.genres));
  const options = Object.entries(genres).filter(([key]) => keys.has(key)).sort((a, b) => a[1].localeCompare(b[1], "ru"));
  const previous = genreFilter.value;
  const any = element("option", "", "Все жанры");
  any.value = "";
  genreFilter.replaceChildren(any, ...options.map(([key, name]) => {
    const option = element("option", "", name);
    option.value = key;
    return option;
  }));
  genreFilter.value = options.some(([key]) => key === previous) ? previous : "";
}

function collectionCards() {
  if (collectionTab === "mood") {
    return moods.map((mood) => ({
      ...mood,
      films: library[media].filter(mood.filter)
    })).filter((entry) => entry.films.length);
  }
  return Object.entries(genres)
    .map(([key, name]) => ({name, films: library[media].filter((film) => film.genres.includes(key))}))
    .filter((entry) => entry.films.length)
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

function renderCollections() {
  for (const tab of document.querySelectorAll("[data-collection-tab]")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.collectionTab === collectionTab));
  }
  const cards = collectionCards();
  byId("collections-empty").hidden = cards.length > 0;
  byId("collections-grid").replaceChildren(...cards.map((entry) => {
    const button = element("button", "collection-tile");
    button.type = "button";
    button.setAttribute("aria-pressed", String(collection?.name === entry.name));
    if (collectionTab === "mood") {
      button.dataset.mood = "";
      button.style.setProperty("--tile-tone", entry.tone);
      button.style.setProperty("--tile-line", entry.line);
    }
    button.append(element("span", "tile-title", entry.name), element("span", "tile-count", filmCount(entry.films.length)));
    button.addEventListener("click", () => {
      collection = entry;
      collectionLimit = pageSize;
      renderCollections();
      byId("collection-name").focus();
    });
    return button;
  }));
  renderCollectionDetail();
}

function renderCollectionDetail() {
  byId("collection-detail").hidden = !collection;
  if (!collection) return;
  byId("use-collection").disabled = spinning || !collection.films.length;
  byId("collection-name").textContent = collection.name;
  byId("collection-count").textContent = filmCount(collection.films.length);
  byId("collection-films").replaceChildren(...collection.films.slice(0, collectionLimit).map((film) => filmRow(film, film.rank)));
  byId("collection-more").hidden = collectionLimit >= collection.films.length;
}

function currentView() {
  const requested = location.hash.slice(1);
  return ["catalog", "collections", "history"].includes(requested) ? requested : "wheel";
}

function showView() {
  const view = currentView();
  for (const link of document.querySelectorAll("nav a")) {
    const name = link.hash.slice(1);
    byId(`${name}-view`).hidden = name !== view;
    if (name === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (view === "catalog") renderCatalog();
  if (view === "collections") renderCollections();
  window.scrollTo(0, 0);
}

function displayCatalog(catalog) {
  library = catalog;
  byFilmId = indexTitles(catalog);
  activeCollection = null;
  collection = null;
  page = 0;
  search.value = "";
  genreFilter.value = "";
  byId("spin-status").textContent = "";
  wheelFree.checked = false;
  catalogFree.checked = false;
  const imdb = catalog.source === "imdb";
  const starting = catalog === builtInCatalog;
  byId("catalog-badge").textContent = starting ? "Открытый каталог" : "Свой каталог";
  byId("about-source").textContent = starting
    ? "Встроенная подборка содержит 500 фильмов и 500 сериалов. Порядок учитывает число связанных страниц Wikimedia. В каталог также включены фильмы и многосерийные телефильмы с прямыми страницами просмотра «Мосфильма»."
    : "Открыт каталог с твоего устройства.";
  byId("open-credit").hidden = !starting;
  byId("imdb-credit").hidden = !imdb;
  byId("reset-catalog").hidden = starting;
  renderGenreFilter();
  refreshWheel();
  renderHistory();
  showView();
}

spin.addEventListener("click", spinWheel);
hub.addEventListener("click", spinWheel);
wheelFree.addEventListener("change", refreshWheel);
byId("clear-collection").addEventListener("click", () => {
  activeCollection = null;
  refreshWheel();
  spin.focus();
});
for (const button of document.querySelectorAll("[data-media]")) {
  button.addEventListener("click", () => setMedia(button.dataset.media));
}
for (const button of document.querySelectorAll("[data-collection-tab]")) {
  button.addEventListener("click", () => {
    collectionTab = button.dataset.collectionTab;
    collection = null;
    renderCollections();
  });
}
byId("collection-more").addEventListener("click", () => {
  const previousLimit = collectionLimit;
  collectionLimit += pageSize;
  renderCollectionDetail();
  byId("collection-films").querySelectorAll("button")[previousLimit]?.focus();
});
byId("use-collection").addEventListener("click", () => {
  if (spinning || !collection) return;
  activeCollection = collection;
  refreshWheel();
  location.hash = "wheel";
});
byId("again").addEventListener("click", () => {
  dialog.close();
  if (openedFilm && filmKind(openedFilm) !== media) setMedia(filmKind(openedFilm));
  if (currentView() !== "wheel") location.hash = "wheel";
  spinWheel();
});
byId("latest-open").addEventListener("click", () => {
  const film = history.map((id) => byFilmId.get(id)).find(Boolean);
  if (film) showMovie(film, true);
});
byId("history-clear").addEventListener("click", () => {
  history = [];
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // History is cleared for the current page even if storage is unavailable.
  }
  renderHistory();
});
byId("about-open").addEventListener("click", () => byId("about-dialog").showModal());
byId("catalog-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (spinning || importing || !file) return;
  const status = byId("import-status");
  importing = true;
  status.textContent = "Проверяю каталог…";
  setSpinState(spinning);
  try {
    displayCatalog(await window.catalogImport.fromFile(file));
    status.textContent = `Загружено: ${filmCount(library.movie.length, "movie")} и ${filmCount(library.series.length, "series")}.`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    importing = false;
    setSpinState(spinning);
  }
});
byId("reset-catalog").addEventListener("click", () => {
  displayCatalog(builtInCatalog);
  byId("import-status").textContent = "Встроенная подборка восстановлена.";
});
for (const modal of document.querySelectorAll("dialog")) {
  modal.addEventListener("click", (event) => {
    if (event.target === modal) modal.close();
  });
}
for (const control of [search, catalogFree, genreFilter]) {
  control.addEventListener("input", () => {
    page = 0;
    renderCatalog();
  });
}
for (const [id, movement] of [["catalog-prev", -1], ["catalog-next", 1]]) {
  byId(id).addEventListener("click", () => {
    page += movement;
    renderCatalog();
    byId("films").scrollIntoView({block: "start"});
    byId("films").querySelector("button")?.focus({preventScroll: true});
  });
}
window.addEventListener("hashchange", showView);
displayCatalog(builtInCatalog);
byId("preview-help").hidden = true;
