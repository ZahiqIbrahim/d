const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { deleteUser } = require("../src/services/deleteUser");

test("user deletion removes the account, its records, and adjusts outgoing likes in one transaction", async () => {
  const user = new ObjectId();
  const shelf = new ObjectId();
  const other = new ObjectId();
  const book = new ObjectId();
  const actions = [];
  const session = { withTransaction: async callback => callback() };
  const client = { withSession: async callback => callback(session) };
  const db = { collection(name) {
    return {
      findOne: async () => ({ _id: user, email: "private@example.test" }),
      find: () => ({ toArray: async () => [{ _id: shelf, books: [book] }] }),
      aggregate: () => ({ toArray: async () => [{ _id: other, count: 1 }] }),
      updateOne: async (filter, update, options) => { assert.equal(options.session, session); actions.push([name, filter, update]); },
      deleteMany: async (filter, options) => { assert.equal(options.session, session); actions.push([name, filter]); },
      deleteOne: async (filter, options) => { assert.equal(options.session, session); actions.push([name, filter]); },
    };
  } };
  assert.deepEqual(await deleteUser(db, client, user), { deleted: true });
  assert.deepEqual(actions.map(action => action[0]), ["userlibraries", "librarylikes", "userbooks", "otps", "userlibraries", "users"]);
  assert.equal(actions[0][2].$inc.likeCount, -1);
  assert.deepEqual(actions[2][1]._id.$in, [book]);
});
