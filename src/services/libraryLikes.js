const { ObjectId } = require("mongodb");

function libraryUserId(value) {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value)) {
    throw Object.assign(new Error("Invalid library ID"), { statusCode: 400 });
  }
  return new ObjectId(value);
}

async function findLibrary(db, user, options = {}) {
  const library = await db.collection("userlibraries").findOne({ user }, {
    projection: { likeCount: 1 }, ...options,
  });
  if (!library) throw Object.assign(new Error("Library not found"), { statusCode: 404 });
  return library;
}

function voteKey(libraryId, viewerId) {
  return libraryId.toHexString() + ":" + viewerId.toHexString();
}

async function readLike(db, user, viewer) {
  const library = await findLibrary(db, user);
  const vote = await db.collection("librarylikes").findOne({ _id: voteKey(library._id, viewer) });
  return { likes: library.likeCount ?? 0, liked: !!vote };
}

async function setLike(db, client, user, viewer, liked) {
  const votes = db.collection("librarylikes");
  try {
    return await client.withSession(session => session.withTransaction(async () => {
      const library = await findLibrary(db, user, { session });
      const key = voteKey(library._id, viewer);
      const delta = liked
        ? (await votes.updateOne({ _id: key }, { $setOnInsert: { library: library._id, viewer } },
          { upsert: true, session })).upsertedCount
        : -(await votes.deleteOne({ _id: key }, { session })).deletedCount;
      if (!delta) return { likes: library.likeCount ?? 0, liked };

      const updated = await db.collection("userlibraries").findOneAndUpdate(
        { _id: library._id }, { $inc: { likeCount: delta } },
        { returnDocument: "after", projection: { likeCount: 1 }, session },
      );
      return { likes: updated.likeCount, liked };
    }));
  } catch (error) {
    // A simultaneous upsert of the same vote can win before this transaction commits.
    if (liked && error.code === 11000) {
      const current = await readLike(db, user, viewer);
      if (current.liked) return current;
    }
    throw error;
  }
}

module.exports = { libraryUserId, readLike, setLike };
