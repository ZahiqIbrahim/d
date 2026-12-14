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

