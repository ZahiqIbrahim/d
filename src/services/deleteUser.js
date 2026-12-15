async function deleteUser(db, client, userId) {
  return client.withSession(session => session.withTransaction(async () => {
    const options = { session };
    const users = db.collection("users");
    const libraries = db.collection("userlibraries");
    const likes = db.collection("librarylikes");
    const user = await users.findOne({ _id: userId }, options);
    if (!user) throw Object.assign(new Error("User not found"), { statusCode: 404 });
    const shelves = await libraries.find({ user: userId }, options).toArray();
    const shelfIds = shelves.map(shelf => shelf._id);
    const bookIds = shelves.flatMap(shelf => shelf.books || []);
    const outgoing = await likes.aggregate([
      { $match: { viewer: userId, library: { $nin: shelfIds } } },
      { $group: { _id: "$library", count: { $sum: 1 } } },
    ], options).toArray();
    for (const vote of outgoing) {
      await libraries.updateOne({ _id: vote._id }, { $inc: { likeCount: -vote.count } }, options);
    }
    await likes.deleteMany({ $or: [{ viewer: userId }, { library: { $in: shelfIds } }] }, options);
    await db.collection("userbooks").deleteMany({ _id: { $in: bookIds } }, options);
    await db.collection("otps").deleteMany({ userId }, options);
    await libraries.deleteMany({ user: userId }, options);
    await users.deleteOne({ _id: userId }, options);
    return { deleted: true };
  }));
}

module.exports = { deleteUser };
