"use strict";

// Original editorial descriptions and direct links to the studio's player pages.
const sampleTitle = (id, title, year, minutes, genres, plot, slug, quality) => ({
  id, title, year, minutes, genres, plot,
  watch: [{provider: "Мосфильм", url: `https://www.mosfilm.ru/cinema/films/${slug}/`, quality}]
});

window.SAMPLE_CATALOG = {
  version: 1,
  movie: [
    sampleTitle("mos-devchata", "Девчата", 1961, 98, ["Comedy", "Romance", "Family"],
      "Тося начинает работать поваром в лесном посёлке. Илья рассчитывает легко выиграть спор с товарищем, пока интерес к Тосе не меняет его планы.", "devchata", "HD"),
    sampleTitle("mos-dzhentlmeny", "Джентльмены удачи", 1971, 88, ["Comedy", "Crime"],
      "Милиция просит заведующего детсадом сыграть опасного преступника. В компании его подельников Трошкину приходится искать пропажу и поддерживать легенду.", "dzhentlmeny-udachi", "HD"),
    sampleTitle("mos-stulev", "Двенадцать стульев", 1971, 161, ["Comedy", "Adventure"],
      "Остап Бендер и Ипполит Воробьянинов отправляются на поиски гарнитура. У каждого из двенадцати стульев уже новый хозяин, а клад спрятан всего в одном.", "dvenadtsat-stulev", "HD")
  ],
  series: [
    sampleTitle("mos-gardemariny", "Гардемарины, вперёд!", 1987, 0, ["Adventure", "History", "Romance"],
      "Трое учеников навигацкой школы оказываются в гуще дворцовых интриг. За четыре серии авантюра испытывает их дружбу и верность.", "gardemariny-vpered", ""),
    sampleTitle("mos-kapitana", "Два капитана", 1976, 0, ["Adventure", "Drama", "Mystery"],
      "Саня Григорьев находит письма, связанные с исчезнувшей полярной экспедицией. Поиск её следов превращается в дело всей его жизни.", "dva-kapitana", "")
  ]
};
