require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");




const { connectDB}  = require("./config/database");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const userRoutes = require("./routes/userRoutes");
const helloRoutes = require("./routes/helloRoute");
const booksRoutes = require("./routes/booksRoutes");
const publicUrlRoutes = require("./routes/publicUrlRoutes");
const errorMiddleware = require("./middleware/errorMiddleware");
const UserLibrary = require("./models/UserLibrary");
const { listLibraries } = require("./services/libraryDirectory");
const { libraryUserId, readLike, setLike } = require("./services/libraryLikes");
const requireMember = require("./middleware/authMiddleware");

const app = express();

app.use(helmet());
app.use(express.json());

const frontendOrigins = [
    "http://localhost:8080",
    "https://zahiq-ibrahim.github.io",
    "https://bookletnook.store",
    "https://zahiq-ibrahim-bookshelf-nook-library.book-shelf-api.workers.dev",
];
if (process.env.APP_URL) {
    frontendOrigins.push(new URL(process.env.APP_URL).origin);
}

app.use(
    cors((req, callback) => {
        const isHealthCheck = req.path === "/api/v1/health/hello";
        callback(null, {
            origin: isHealthCheck ? [...frontendOrigins, "http://bookletnook.store"] : frontendOrigins,
            methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allowedHeaders: ["Content-Type", "Authorization"],
        });
    }),
);

app.use("/api/v1/health", helloRoutes);

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/books", booksRoutes);
app.use("/library", publicUrlRoutes);
app.get("/api/v1/community/libraries", async (req, res) => {
    const data = await listLibraries(UserLibrary, req.query.q, req.query.page);
    res.json({ success: true, data });
});
const likeRoute = app.route("/api/v1/community/libraries/:userId/like");
likeRoute.get(requireMember, async (req, res) => {
    const data = await readLike(UserLibrary.db.db, libraryUserId(req.params.userId), libraryUserId(req.auth.userId));
    res.json({ success: true, data });
});
async function changeLibraryLike(req, res) {
    const data = await setLike(UserLibrary.db.db, UserLibrary.db.getClient(),
        libraryUserId(req.params.userId), libraryUserId(req.auth.userId), req.method === "PUT");
    res.json({ success: true, data });
}
likeRoute.put(requireMember, changeLibraryLike).delete(requireMember, changeLibraryLike);

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found",
    });
});

app.use(errorMiddleware);

const PORT = process.env.PORT || 3000;

async function startServer() {
    try {
        await connectDB();

        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });
    } catch (error) {
        console.error("Failed to start application:", error.message);
        process.exit(1);
    }
}

startServer();

