const pageSize = 20;

async function listLibraries(collection, query = "", rawPage = "1") {
  if (typeof query !== "string" || query.length > 100) {
    throw Object.assign(new Error("Enter a search term of at most 100 characters"), { statusCode: 400 });
  }

  const page = Number(rawPage);
  const offset = (page - 1) * pageSize;
  if (typeof rawPage !== "string" || !/^\d+$/.test(rawPage) || page < 1 || !Number.isSafeInteger(offset)) {
    throw Object.assign(new Error("Enter a valid page number"), { statusCode: 400 });
  }

  const name = query.trim();
  const pattern = name.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&");
  const filter = pattern ? { libraryName: { $regex: pattern, $options: "i" } } : {};
  const aggregation = collection.aggregate([
    { $match: filter },
    { $set: { likes: { $ifNull: ["$likeCount", 0] } } },
    { $sort: { likes: -1, libraryName: 1, _id: 1 } },
    { $skip: offset },
    { $limit: pageSize + 1 },
    { $project: {
      _id: 0, userId: "$user", name: "$libraryName", likes: 1,
      totalBooks: { $size: { $ifNull: ["$books", []] } },
    } },
  ]);
  const rows = await (typeof aggregation.toArray === "function" ? aggregation.toArray() : aggregation);
  return { libraries: rows.slice(0, pageSize), page, hasMore: rows.length > pageSize };
}

module.exports = { listLibraries };
