const PAGE_SIZE = 25;

async function stats(libraries, bookCollection, page) {
  const aggregation = libraries.aggregate([
    {
      $lookup: {
        from: bookCollection,
        localField: "books",
        foreignField: "_id",
        pipeline: [{
          $group: {
            _id: null,
            totalBooks: { $sum: 1 },
            booksRead: { $sum: { $cond: [{ $eq: ["$read", true] }, 1, 0] } },
          },
        }],
        as: "bookCounts",
      },
    },
    {
      $project: {
        libraryName: 1,
        user: 1,
        likes: { $ifNull: ["$likeCount", 0] },
        totalBooks: { $ifNull: [{ $arrayElemAt: ["$bookCounts.totalBooks", 0] }, 0] },
        booksRead: { $ifNull: [{ $arrayElemAt: ["$bookCounts.booksRead", 0] }, 0] },
      },
    },
    {
      $facet: {
        totals: [{
          $group: {
            _id: null,
            totalLibraries: { $sum: 1 },
            totalBooks: { $sum: "$totalBooks" },
            booksRead: { $sum: "$booksRead" },
          },
        }],
        libraries: [
          { $sort: { likes: -1, libraryName: 1, _id: 1 } },
          { $skip: (page - 1) * PAGE_SIZE },
          { $limit: PAGE_SIZE },
          { $project: { _id: 0, id: "$_id", userId: "$user", name: "$libraryName", likes: 1, totalBooks: 1, booksRead: 1 } },
        ],
      },
    },
  ]);
  const [result] = await (typeof aggregation.toArray === "function" ? aggregation.toArray() : aggregation);
  const { totalLibraries = 0, totalBooks = 0, booksRead = 0 } = result?.totals[0] ?? {};
  return {
    summary: { totalLibraries, totalBooks, booksRead, unreadBooks: totalBooks - booksRead },
    libraries: result?.libraries ?? [],
    page,
    totalPages: Math.max(1, Math.ceil(totalLibraries / PAGE_SIZE)),
  };
}

module.exports = { stats, PAGE_SIZE };
