#!/usr/bin/env python3
"""Build a personal catalog from locally supplied IMDb Non-Commercial Datasets."""

import argparse
from collections import Counter
from datetime import date
import gzip
import json
from pathlib import Path
import tempfile


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / ".local" / "catalog.json"
MOVIE_VOTES = 25_000
SERIES_VOTES = 10_000
LIMIT = 500
REQUIRED = {
    "ratings": ("tconst", "averageRating", "numVotes"),
    "basics": (
        "tconst", "titleType", "primaryTitle", "originalTitle", "isAdult",
        "startYear", "endYear", "runtimeMinutes", "genres",
    ),
    "episode": ("tconst", "parentTconst", "seasonNumber", "episodeNumber"),
    "akas": ("titleId", "ordering", "title", "region", "language", "types", "attributes", "isOriginalTitle"),
}


def rows(source, name):
    with gzip.open(source / f"title.{name}.tsv.gz", "rt", encoding="utf-8") as file:
        if tuple(file.readline().rstrip("\r\n").split("\t")) != REQUIRED[name]:
            raise ValueError(f"Unexpected columns in title.{name}.tsv.gz")
        for line in file:
            row = line.rstrip("\r\n").split("\t")
            if len(row) == len(REQUIRED[name]):
                yield row


def optional_number(value):
    return int(value) if value.isascii() and value.isdigit() else 0


def top_catalog(source, through_year):
    votes_by_id = {}
    for key, score, raw_votes in rows(source, "ratings"):
        votes = int(raw_votes)
        if votes >= SERIES_VOTES:
            votes_by_id[key] = (float(score), votes)

    candidates = []
    for key, kind, title, original, adult, start, end, minutes, genres in rows(source, "basics"):
        if adult != "0" or key not in votes_by_id or kind not in {"movie", "tvSeries", "tvMiniSeries"}:
            continue
        year = optional_number(start)
        if not 1800 <= year <= through_year:
            continue
        rating, votes = votes_by_id[key]
        if kind == "movie" and votes < MOVIE_VOTES:
            continue
        candidates.append((kind, votes, {
            "id": key, "title": title, "original": original, "year": year,
            "end": optional_number(end), "minutes": optional_number(minutes),
            "genres": [] if genres == r"\N" else genres.split(","), "rating": rating,
        }))

    series_ids = {title["id"] for kind, _, title in candidates if kind == "tvSeries"}
    episodes = Counter()
    if series_ids:
        for _, parent, _, _ in rows(source, "episode"):
            if parent in series_ids and episodes[parent] < 5:
                episodes[parent] += 1

    candidates.sort(key=lambda row: (-row[2]["rating"], -row[1], row[2]["id"]))
    data = {"version": 1, "source": "imdb", "movie": [], "series": []}
    for kind, _, title in candidates:
        media = "movie" if kind == "movie" else "series"
        if len(data[media]) == LIMIT or (kind == "tvSeries" and episodes[title["id"]] < 5):
            continue
        data[media].append(title)
    if not data["movie"] and not data["series"]:
        raise ValueError("No matching titles in the input files.")
    return data


def apply_russian_titles(data, source):
    titles = {title["id"]: title for title in data["movie"] + data["series"]}
    selected = {}
    for key, order, title, region, language, types, attributes, _ in rows(source, "akas"):
        if key not in titles or (language != "ru" and region != "RU") or not title:
            continue
        score = (language == "ru", region == "RU", "imdbDisplay" in types.split(","), attributes == r"\N", -int(order))
        if key not in selected or score > selected[key][0]:
            selected[key] = (score, title)
    for key, (_, title) in selected.items():
        titles[key]["title"] = title
    return len(selected)


def save_catalog(data):
    OUTPUT.parent.mkdir(exist_ok=True)
    temporary_path = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n", dir=OUTPUT.parent, delete=False) as file:
            temporary_path = Path(file.name)
            json.dump(data, file, ensure_ascii=False, indent=2)
            file.write("\n")
        temporary_path.replace(OUTPUT)
    finally:
        if temporary_path:
            temporary_path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="directory with the official .tsv.gz files")
    parser.add_argument("--russian-titles", action="store_true", help="use title.akas.tsv.gz to add Russian titles")
    parser.add_argument("--through-year", type=int, default=date.today().year, help="maximum release year")
    args = parser.parse_args()
    if not 1800 <= args.through_year < 2200:
        parser.error("--through-year must be between 1800 and 2199")
    names = ["basics", "ratings", "episode"]
    if args.russian_titles:
        names.append("akas")
    for name in names:
        if not (args.source / f"title.{name}.tsv.gz").is_file():
            parser.error(f"Missing required file: title.{name}.tsv.gz")
    try:
        data = top_catalog(args.source, args.through_year)
        translated = apply_russian_titles(data, args.source) if args.russian_titles else 0
        save_catalog(data)
    except (OSError, EOFError, ValueError) as error:
        parser.exit(1, f"Could not build the catalog: {error}\n")
    print(f".local/catalog.json — {len(data['movie'])} films, {len(data['series'])} series, {translated} Russian titles")


if __name__ == "__main__":
    main()
