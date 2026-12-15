import { ObjectId } from "mongodb";
import { searchBooksById, searchBooksByName } from "../src/services/books/openLibrary.js";
import { requireValue, text } from "./http.mjs";
import { coverFallback, fallbackRetryAt, getCoverColor, refreshCoverColors } from "./cover-color.mjs";

export function objectId(value) {
  requireValue(typeof value === "string" && /^[\da-f]{24}$/i.test(value), 400, "Invalid ID");
  return new ObjectId(value);
}

export async function search(path, body) {
  const byName = path === "/books/name";
  const query = text(byName ? body.bookName : body.id, 200, "book search").trim();
  requireValue(query && (byName || /^\/works\/OL\d+W$/i.test(query)), 400, "Invalid book search");
  try {
    const books = await (byName ? searchBooksByName : searchBooksById)(query);
    return { books, count: books.length };
  } catch {
    requireValue(false, 502, "Open Library is unavailable");
  }
}

export async function readLibrary(db, user) {
  const library = await db.collection("userlibraries").findOne({ user });
  requireValue(library, 404, "Library not found");
  const collection = db.collection("userbooks");
  const entries = await collection.find({ _id: { $in: library.books } }).toArray();
  await refreshCoverColors(collection, entries);
  const byId = new Map(entries.map(book => [book._id.toHexString(), book]));
  const books = library.books.map(id => byId.get(String(id))).filter(Boolean).map(book => ({
    id: book._id, title: book.title, authors: book.authors, color: book.coverColor,
    numberOfPages: book.numberOfPages, publishYear: book.publishYear, read: book.read,
    coverUrl: book.coverUrl, caption: book.caption,
    favorite: book.favorite === true, favoriteQuote: book.favoriteQuote ?? "",
  }));
  return { library: {
    libraryName: library.libraryName, libraryId: library._id, caption: library.caption,
    likes: library.likeCount ?? 0,
    books, totalBooks: books.length, booksRead: books.filter(book => book.read).length,
  } };
}

export async function manageBook(db, client, user, method, path, body, appUrl) {
  const libraries = db.collection("userlibraries");
  const books = db.collection("userbooks");
  if (method === "POST" && path === "/books/get-library") return readLibrary(db, user);
  if (method === "GET" && path === "/books/get-library-url") {
    return { url: appUrl.replace(/\/+$/, "") + "/library/" + user };
  }
  if (method === "PATCH" && path === "/books/edit-library-caption") {
    const result = await libraries.updateOne({ user }, { $set: { caption: text(body.caption, 5000, "caption") } });
    requireValue(result.matchedCount, 404, "Library not found");
    return {};
  }
  if (method === "GET" && path.startsWith("/books/get-book/")) {
    const id = objectId(path.slice("/books/get-book/".length));
    requireValue(await libraries.findOne({ user, books: id }, { projection: { _id: 1 } }), 404, "Book not found");
    const book = await books.findOne({ _id: id });
    requireValue(book, 404, "Book not found");
    await refreshCoverColors(books, [book]);
    return { book };
  }
  if (method === "POST" && path === "/books/add-book") {
    const work = text(body.bookId, 40, "book ID");
    const { books: matches } = await search("/books/id", { id: work });
    const result = matches.find(book => book.openLibraryId === work);
    requireValue(result, 404, "Book not found");
    const id = new ObjectId();
    const caption = text(body.caption ?? "", 5000, "caption");
    const color = await getCoverColor(result.coverUrl);
    const book = { ...result, _id: id, read: body.haveRead === true,
      caption, coverColor: color ?? coverFallback(id) };
    if (!color && result.coverUrl) book.coverColorRetryAt = fallbackRetryAt();
    return client.withSession(session => session.withTransaction(async () => {
      const library = await libraries.findOne({ user }, { session });
      requireValue(library, 404, "Library not found");
      const duplicate = await books.findOne({ _id: { $in: library.books }, openLibraryId: work }, { session });
      requireValue(!duplicate, 409, "Book already exists in your library");
      await books.insertOne(book, { session });
      await libraries.updateOne({ _id: library._id }, { $push: { books: id } }, { session });
      return { book };
    }));
  }
  const edit = method === "PATCH" && path === "/books/edit-book";
  const favorite = method === "PATCH" && path === "/books/favorite";
  const remove = method === "DELETE" && path === "/books/remove-book";
  requireValue(edit || favorite || remove, 404, "Route not found");
  const id = objectId(body.bookId);
  return client.withSession(session => session.withTransaction(async () => {
    const library = await libraries.findOne({ user, books: id }, { session, projection: { _id: 1 } });
    requireValue(library, 404, "Book not found");
    if (favorite) {
      requireValue(typeof body.favorite === "boolean", 400, "Invalid favorite status");
      const quote = text(body.favoriteQuote ?? "", 2000, "quote");
      const updated = await books.updateOne({ _id: id },
        { $set: { favorite: body.favorite, favoriteQuote: quote } }, { session });
      requireValue(updated.matchedCount, 404, "Book not found");
    } else if (edit) {
      requireValue(typeof body.read === "boolean", 400, "Invalid reading status");
      const updated = await books.updateOne({ _id: id },
        { $set: { read: body.read, caption: text(body.caption ?? "", 5000, "caption") } }, { session });
      requireValue(updated.matchedCount, 404, "Book not found");
    } else {
      await libraries.updateOne({ _id: library._id }, { $pull: { books: id } }, { session });
      await books.deleteOne({ _id: id }, { session });
    }
    return {};
  }));
}
