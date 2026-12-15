const express = require("express");
const booksController = require("../controllers/books/booksController");
const authMiddleware = require("../middleware/authMiddleware");
const UserLibrary = require("../models/UserLibrary");
const UserBook = require("../models/UserBook");

const router = express.Router();

router.post("/name", booksController.searchBooksByName);
router.post("/id", booksController.searchBooksById);

router.post("/add-book",authMiddleware, booksController.addBook);
router.post("/get-library",authMiddleware, booksController.getLibrary);
router.delete("/remove-book", authMiddleware, booksController.deleteBook);
router.patch("/edit-library-caption", authMiddleware, booksController.editLibraryCaption);
router.patch("/edit-book", authMiddleware, booksController.editBook);
router.patch("/favorite", authMiddleware, async (req, res) => {
  const { bookId, favorite, favoriteQuote = "" } = req.body;
  if (typeof bookId !== "string" || !/^[a-f\d]{24}$/i.test(bookId) ||
      typeof favorite !== "boolean" || typeof favoriteQuote !== "string" || favoriteQuote.length > 2000) {
    return res.status(400).json({ success: false, message: "Invalid favorite details" });
  }
  const library = await UserLibrary.findOne({ user: req.auth.userId, books: bookId });
  if (!library) return res.status(404).json({ success: false, message: "Book not found" });
  const book = await UserBook.findByIdAndUpdate(bookId, { favorite, favoriteQuote });
  if (!book) return res.status(404).json({ success: false, message: "Book not found" });
  res.json({ success: true });
});
router.get("/get-book/:bookId", authMiddleware, booksController.getBook);

router.get("/get-library-url", authMiddleware, booksController.getLibraryUrl);

module.exports = router;
