const mongoose = require("mongoose");

const userBookSchema = new mongoose.Schema(
  {

    read: {
        type: Boolean,
        default: false, 
    },
    favorite: { type: Boolean, default: false },
    favoriteQuote: { type: String, default: "", maxlength: 2000 },
    
    coverColor: {
        type: String,
        default: "#ffffff",
    },

    caption: {
        type: String,
        
    },

    title: {
        type: String,
        required: true,
    },

    authors: {
      type: [String],
      required: true,
    },

    publishYear: {
      type: Number,
      default: null,
    },

    numberOfPages: {
      type: Number,
      default: null,
    },

    coverUrl: {
        type: String,
        default: null,
    },

    openLibraryId: {
      type: String,
      required: true,
    },
  },
);

module.exports = mongoose.model("UserBook", userBookSchema);
