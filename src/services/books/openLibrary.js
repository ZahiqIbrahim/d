// get books by name
async function searchBooksByName(name) {
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("Book name is required");
  }

  const url = new URL("https://openlibrary.org/search.json");

  url.searchParams.set("title", name.trim());
  url.searchParams.set("limit", "10");
  url.searchParams.set(
    "fields",
    "title,author_name,cover_i,number_of_pages_median,key,first_publish_year",
  );

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Open Library API error: ${response.status}`);
  }

  const data = await response.json();

  return (data.docs ?? []).map((book) => ({
    openLibraryId: book.key ?? null,
    title: book.title ?? "Unknown title",
    authors: book.author_name ?? [],
    publishYear: book.first_publish_year ?? null,
    numberOfPages: book.number_of_pages_median ?? null,
    coverUrl: book.cover_i
      ? `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg`
      : null,
  }));
}
// get book by Id
async function searchBooksById(id) {
  if (id == null) {
    throw new Error("Book id is required");
  }

  const url = new URL(`https://openlibrary.org/search.json`);

  url.searchParams.set("q", `key:${id}`);
  url.searchParams.set("limit", "1");
  url.searchParams.set(
    "fields",
    "title,author_name,cover_i,number_of_pages_median,key,first_publish_year",
  );

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Open Library API error: ${response.status}`);
  }

  const data = await response.json();

  return (data.docs ?? []).map((book) => ({
    openLibraryId: book.key ?? null,
    title: book.title ?? "Unknown title",
    authors: book.author_name ?? [],
    publishYear: book.first_publish_year ?? null,
    numberOfPages: book.number_of_pages_median ?? null,
    coverUrl: book.cover_i
      ? `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg`
      : null,
  }));
}

module.exports = { searchBooksByName, searchBooksById };
