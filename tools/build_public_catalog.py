"""Build the bundled Russian-language catalog from Wikidata and studio links."""

import argparse
from datetime import date
import json
from pathlib import Path
import re
from time import sleep
from urllib.error import URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
WDQS = "https://query.wikidata.org/sparql"
API = "https://www.wikidata.org/w/api.php"
USER_AGENT = "KinorouletteCatalog/1.1 (CC0 film and TV catalog; https://www.wikidata.org/wiki/Wikidata:Data_access)"
KINDS = ("movie", "series")
CLASSES = {
    "movie": ("Q11424", "Q202866", "Q17013749"),
    "series": ("Q5398426", "Q1259759", "Q581714"),
}
CATALOG_PROPERTIES = {"P31", "P57", "P58", "P136", "P161", "P170", "P495", "P571", "P577", "P580", "P582", "P1476", "P2047"}
GENRE_RULES = {
    "Animation": r"animat|anime|cartoon|stop.motion",
    "Action": r"action|martial arts|superhero|wuxia",
    "Adventure": r"adventure|swashbuckl|road (?:film|movie)|pirate",
    "Biography": r"biograph|biopic",
    "Comedy": r"comed|sitcom|satir|humou?r|parod|farce|slapstick",
    "Crime": r"crime|gangster|heist|mafia|police procedural|prison (?:film|drama)",
    "Documentary": r"documentar",
    "Drama": r"drama|soap opera|telenovela|coming.of.age|traged|tragicomedy",
    "Family": r"famil(?:y|ies)|children|for kids",
    "Fantasy": r"fantasy|fairy tale|supernatural|magical girl",
    "Film-Noir": r"noir",
    "History": r"historic|period (?:drama|film)|costume (?:drama|film)|dorama jidaigeki",
    "Horror": r"horror|slasher|zombie|splatter",
    "Music": r"music|concert|rock opera",
    "Musical": r"musical|rock opera",
    "Mystery": r"mystery|detective|whodun|giallo",
    "Romance": r"romance|romantic|love story|melodrama",
    "Sci-Fi": r"science fiction|sci.fi|space opera|cyberpunk|time travel|mecha|dystopi",
    "Sport": r"sports? (?:film|drama)|sports genre",
    "Thriller": r"thriller|suspense|psychological horror",
    "War": r"war (?:film|drama)|military|anti.war",
    "Western": r"western",
}
NONFICTION_PROGRAM = re.compile(r"\breality\b|game show|talent show|music competition|quiz show|talk show|news program|sports entertainment|variety show", re.I)
TV_PREMIERE_YEARS = {
    # AMC premiere: https://www.amc.com/blogs/every-season-of-the-walking-dead-series-will-be-available-for-the-first-time-ever-on-amc-january-7--1076213
    "Q232737": 2010,
    # CBS television premiere: https://www.paramountpressexpress.com/cbs-entertainment/releases/?view=21414
    "Q1145764": 1952,
    # Netflix release: https://www.netflix.com/title/81260283
    "Q65050906": 2020,
}
WATCH_PROVIDERS = {
    "mg.lordfilm.md": "LordFilm", "lordfilm.movie": "LordFilm", "lordfilm.asia": "LordFilm",
    "lordfilmlive.com": "LordFilm", "lord-film.ru": "LordFilm", "lordfilm.agency": "LordFilm",
    "lordfilm.legal": "LordFilm", "lordserialhub.ru": "LordSerial", "lordserialhub.run": "LordSerial",
    "lordserial.me.uk": "LordSerial", "lordserial.st": "LordSerial",
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def get_json(url, query):
    request = Request(f"{url}?{urlencode(query)}", headers={"User-Agent": USER_AGENT})
    for attempt in range(4):
        try:
            with urlopen(request, timeout=50) as result:
                payload = json.load(result)
            if payload.get("error"):
                raise ValueError(payload["error"].get("code", "Wikidata API error"))
            return payload
        except (URLError, ValueError, TimeoutError):
            if attempt == 3:
                raise
            sleep(2 ** (attempt + 1))


def candidates(cache, kind):
    path = cache / f"{kind}-ranks.json"
    if path.exists():
        return read(path)
    classes = " ".join(f"wd:{qid}" for qid in CLASSES[kind])
    query = f"""SELECT DISTINCT ?item ?n WHERE {{
      VALUES ?type {{ {classes} }}
      ?item wdt:P31 ?type; wikibase:sitelinks ?n .
      FILTER(?n >= 12)
      ?page schema:about ?item; schema:isPartOf <https://ru.wikipedia.org/> .
    }} ORDER BY DESC(?n) ?item LIMIT 720"""
    rows = get_json(WDQS, {"query": query, "format": "json"})["results"]["bindings"]
    items = [(row["item"]["value"].rsplit("/", 1)[-1], int(row["n"]["value"])) for row in rows]
    write(path, items)
    return items


def load_entities(cache, ids):
    path = cache / "entities.json"
    data = {qid: catalog_facts(entry) for qid, entry in read(path).items()} if path.exists() else {}
    pending = sorted(ids - data.keys(), key=q_number)
    for index in range(0, len(pending), 35):
        result = get_json(API, {
            "action": "wbgetentities", "ids": "|".join(pending[index:index+35]),
            "props": "labels|descriptions|claims|sitelinks", "languages": "ru|en|mul",
            "sitefilter": "ruwiki|enwiki", "format": "json", "maxlag": 5,
        })
        data.update({qid: catalog_facts(entry) for qid, entry in result["entities"].items()})
        write(path, data)
    return data


def catalog_facts(entity):
    return {
        "labels": entity.get("labels", {}),
        "descriptions": entity.get("descriptions", {}),
        "sitelinks": entity.get("sitelinks", {}),
        "claims": {
            prop: [{"rank": claim.get("rank"), "mainsnak": {"datavalue": claim.get("mainsnak", {}).get("datavalue")}}
                   for claim in claims]
            for prop, claims in entity.get("claims", {}).items() if prop in CATALOG_PROPERTIES
        },
    }


def load_labels(cache, qids):
    path = cache / "labels.json"
    labels = read(path) if path.exists() else {}
    pending = sorted(qids - labels.keys(), key=q_number)
    for index in range(0, len(pending), 120):
        batch = pending[index:index+120]
        query = """SELECT ?item ?label WHERE {
          VALUES ?item { %s }
          ?item rdfs:label ?label . FILTER(LANG(?label) IN ("ru", "en"))
        }""" % " ".join(f"wd:{qid}" for qid in batch)
        rows = get_json(WDQS, {"query": query, "format": "json"})["results"]["bindings"]
        labels.update({qid: {} for qid in batch})
        for row in rows:
            qid = row["item"]["value"].rsplit("/", 1)[-1]
            label = row["label"]
            labels[qid][label["xml:lang"]] = label["value"]
        write(path, labels)
    return labels


def q_number(qid):
    return int(qid.removeprefix("Q"))


def snak_values(entity, prop):
    claims = entity.get("claims", {}).get(prop, [])
    usable = [claim for claim in claims if claim.get("rank") != "deprecated" and claim.get("mainsnak", {}).get("datavalue")]
    return [claim["mainsnak"]["datavalue"]["value"] for claim in usable]


def item_ids(entity, prop):
    return list(dict.fromkeys(value["id"] for value in snak_values(entity, prop)
                              if isinstance(value, dict) and re.fullmatch(r"Q[1-9][0-9]*", value.get("id", ""))))


def series_class(entity):
    return bool(set(item_ids(entity, "P31")) & set(CLASSES["series"]))


def years(entity, prop):
    for value in snak_values(entity, prop):
        text = value.get("time", "") if isinstance(value, dict) else ""
        match = re.match(r"^\+(\d{4})-", text)
        if match and value.get("precision", 0) >= 9:
            year = int(match[1])
            if 1888 <= year <= date.today().year:
                yield year


def release_year(entity, kind):
    order = ("P577", "P571") if kind == "movie" else ("P580", "P577", "P571")
    for prop in order:
        dates = list(years(entity, prop))
        if dates:
            return min(dates)
    return 0


def minutes(entity):
    multipliers = {"Q7727": 1, "Q11574": 1 / 60, "Q25235": 60}
    for value in snak_values(entity, "P2047"):
        if isinstance(value, dict) and "amount" in value:
            unit = value.get("unit", "").rsplit("/", 1)[-1]
            if unit in multipliers:
                return round(float(value["amount"]) * multipliers[unit])
    return 0


def label(entity, language):
    return entity.get("labels", {}).get(language, {}).get("value", "").strip()


def title(entity):
    russian = label(entity, "ru") or entity.get("sitelinks", {}).get("ruwiki", {}).get("title", "")
    value = russian or label(entity, "en") or label(entity, "mul")
    return re.sub(r"\s*\((?:фильм|мультфильм|телефильм|телесериал|сериал|аниме)(?:[,\s].*)?\)$", "", value, flags=re.I).strip()


def genre_labels(entity, labels):
    return [labels.get(qid, {}).get("en", "") for qid in item_ids(entity, "P136")]


def list_labels(entity, prop, labels, limit):
    return [name for qid in item_ids(entity, prop)
            if (name := labels.get(qid, {}).get("ru") or labels.get(qid, {}).get("en"))][:limit]


def credits(entity, kind):
    if kind == "series" and item_ids(entity, "P170"):
        return "P170", "Создатели"
    if item_ids(entity, "P57"):
        return "P57", "Режиссура"
    return "P58", "Сценарий"


def genre_list(entity, labels):
    result = []
    for name in genre_labels(entity, labels):
        for genre, rule in GENRE_RULES.items():
            if genre not in result and re.search(rule, name, re.I):
                result.append(genre)
    if set(item_ids(entity, "P31")) & {"Q202866", "Q581714"} and "Animation" not in result:
        result.insert(0, "Animation")
    return result


def profile(entity, labels, kind):
    source = entity.get("descriptions", {}).get("ru", {}).get("value", "").strip(" .;")
    summary = [source[:1].upper() + source[1:]] if source else []
    prop, heading = credits(entity, kind)
    for key, name, limit in ((prop, heading, 2), ("P161", "В ролях", 2), ("P495", "Страна", 2)):
        if key == prop and re.search(r"режисс|снят|создан", source, re.I):
            continue
        people = list_labels(entity, key, labels, limit)
        if people and not all(person.casefold() in source.casefold() for person in people):
            summary.append(f"{name} — {', '.join(people)}")
    return ". ".join(summary) + "." if summary else ("Кинофильм." if kind == "movie" else "Телесериал.")


def make_title(qid, entity, labels, kind):
    year = TV_PREMIERE_YEARS.get(qid) if kind == "series" else None
    value = {"id": qid.lower(), "title": title(entity), "year": year or release_year(entity, kind),
             "genres": genre_list(entity, labels), "plot": profile(entity, labels, kind)}
    original = next((title["text"] for title in snak_values(entity, "P1476") if isinstance(title, dict) and title.get("text")), "")
    original = original or label(entity, "en")
    if original and original.casefold() != value["title"].casefold():
        value["original"] = original
    duration = minutes(entity) if kind == "movie" else 0
    if duration:
        value["minutes"] = duration
    end = max(years(entity, "P582"), default=0) if kind == "series" else 0
    if end > value["year"]:
        value["end"] = end
    return value


def selected_titles(ranks, entities, editors, labels):
    catalog = {"version": 1, "source": "wikidata"}
    used = set(editors)
    for kind in KINDS:
        featured = [qid for qid, row in editors.items() if row["kind"] == kind]
        order = dict(ranks[kind])
        chosen = featured.copy()
        for qid, _ in ranks[kind]:
            if len(chosen) == 500:
                break
            entry = entities.get(qid, {})
            if qid in used or not title(entry) or not release_year(entry, kind):
                continue
            if kind == "movie" and (series_class(entry) or "Q24862" in item_ids(entry, "P31") or 0 < minutes(entry) < 46):
                continue
            if kind == "series" and any(NONFICTION_PROGRAM.search(genre) for genre in genre_labels(entry, labels)):
                continue
            used.add(qid)
            chosen.append(qid)
        if len(chosen) != 500:
            raise ValueError(f"Expected 500 titles in {kind}; found {len(chosen)}")
        chosen.sort(key=lambda qid: (-order.get(qid, 0), q_number(qid)))
        titles = []
        for qid in chosen:
            item = make_title(qid, entities[qid], labels, kind)
            if (editor := editors.get(qid)) is not None:
                item.update({key: value for key, value in editor.items() if key != "kind"})
            titles.append(item)
        catalog[kind] = titles
    return catalog


def save_script(path, catalog):
    def compact(row):
        return json.dumps(row, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")

    sections = []
    for kind in KINDS:
        items = ",\n".join("    " + compact(row) for row in catalog[kind])
        sections.append(f'  "{kind}": [\n{items}\n  ]')
    script = '// Generated by tools/build_public_catalog.py. Data source: Wikidata (CC0).\n'
    script += 'window.BUILTIN_CATALOG = {\n  "version": 1,\n  "source": "wikidata",\n'
    script += ",\n".join(sections) + "\n};\n"
    path.write_text(script, encoding="utf-8", newline="\n")


def attach_playback_pages(catalog):
    pages = read(ROOT / "tools" / "watch-pages.json")
    for qid, option in pages.items():
        parts = urlsplit(option["url"])
        if (not re.fullmatch(r"q[1-9]\d*", qid) or parts.scheme != "https"
                or WATCH_PROVIDERS.get(parts.netloc) != option["provider"] or not parts.path.strip("/")
                or parts.query or parts.fragment):
            raise ValueError(f"Invalid direct playback URL for {qid}")
    for kind in KINDS:
        for item in catalog[kind]:
            if option := pages.get(item["id"]):
                item["watch"] = [*item.get("watch", []), option]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / ".local" / "wikidata")
    params = parser.parse_args()
    editors = read(ROOT / "tools" / "studio-picks.json")
    for row in editors.values():
        for watch in row["watch"]:
            url = urlsplit(watch["url"])
            if not (url.scheme == "https" and url.netloc == "www.mosfilm.ru" and re.fullmatch(r"/cinema/films/[a-z\d-]+/", url.path)
                    and not url.query and not url.fragment):
                raise ValueError("A studio URL does not point directly to the studio player page")
    ranks = {kind: candidates(params.cache, kind) for kind in KINDS}
    entities = load_entities(params.cache, {qid for rows in ranks.values() for qid, _ in rows} | set(editors))
    genre_ids = {qid for entry in entities.values() for qid in item_ids(entry, "P136")}
    labels = load_labels(params.cache, genre_ids)
    first_pass = selected_titles(ranks, entities, editors, labels)
    facts = set()
    for kind in KINDS:
        for item in first_pass[kind]:
            entry = entities[item["id"].upper()]
            for prop in (credits(entry, kind)[0], "P161", "P495"):
                facts.update(item_ids(entry, prop)[:2])
    labels = load_labels(params.cache, genre_ids | facts)
    catalog = selected_titles(ranks, entities, editors, labels)
    attach_playback_pages(catalog)
    save_script(ROOT / "web" / "default-catalog.js", catalog)
    print(" | ".join(f"{kind}: {len(catalog[kind])}, with free link: {sum(bool(entry.get('watch')) for entry in catalog[kind])}" for kind in KINDS))


if __name__ == "__main__":
    main()
