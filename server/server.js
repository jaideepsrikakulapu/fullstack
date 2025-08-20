require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const http = require("http");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { Server } = require("socket.io");

// Route imports
const authRoutes = require("./routes/auth");
const messageRoutes = require("./routes/messages");
const userRoutes = require("./routes/users");
const aiRoutes = require("./routes/ai");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  },
});

// ----------------- Constants -----------------
const PORT = process.env.PORT || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";
const MONGODB_URI =
  process.env.MONGODB_URI ||
  "mongodb+srv://jaideep:Sjaideep04%40@cluster0.so2bzuz.mongodb.net/chatDB?retryWrites=true&w=majority";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const UPLOADS_DIR = path.join(__dirname, "uploads");

// ----------------- Ensure uploads dir -----------------
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR);
}

// ----------------- Middleware -----------------
app.use(cors({ origin: FRONTEND_URL, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files
app.use("/uploads", express.static(UPLOADS_DIR));

// ----------------- Multer setup -----------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) =>
    cb(null, `${Date.now()}-${file.originalname}`),
});
const upload = multer({ storage });

// ----------------- Upload endpoint -----------------
app.post("/api/upload", upload.single("image"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
  const imageUrl = `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}`;
  res.status(200).json({ imageUrl });
});

// ----------------- API Routes -----------------
app.use("/api/auth", authRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/users", userRoutes);
app.use("/api/ai", aiRoutes);

// Health check route (keep before catch-all)
app.get("/api/health", (req, res) =>
  res.status(200).json({ status: "OK" })
);

// ----------------- Serve React build -----------------
const clientDist = path.join(__dirname, "client", "dist");
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));

  // Catch-all must come LAST
  app.get("*", (req, res) => {
    res.sendFile(path.resolve(clientDist, "index.html"));
  });
}

// ----------------- MongoDB -----------------
mongoose
  .connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  })
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => console.error("❌ MongoDB connection error:", err));

// ----------------- Socket.IO -----------------
const videoCallRooms = {}; // { roomId: Set(socketIds) }

io.on("connection", (socket) => {
  console.log(`🔌 New socket connected: ${socket.id}`);

  // --- Chat rooms ---
  socket.on("joinRoom", ({ sender, receiver }) => {
    const roomId = [sender, receiver].sort().join("_");
    socket.join(roomId);
    console.log(`🗨️ ${socket.id} joined chat room ${roomId}`);
  });

  socket.on("sendMessage", (message) => {
    try {
      const roomId = [message.sender, message.receiver].sort().join("_");
      io.to(roomId).emit("receiveMessage", message);
    } catch (err) {
      console.error("💬 Message error:", err);
    }
  });

  // --- Video call signaling ---
  socket.on("join-call", ({ roomId }) => {
    if (!roomId) return;

    socket.join(roomId);
    if (!videoCallRooms[roomId]) {
      videoCallRooms[roomId] = new Set();
    }

    const existingUsers = Array.from(videoCallRooms[roomId]);
    console.log(`📹 ${socket.id} joined ${roomId}. Existing:`, existingUsers);

    socket.emit("all-users", existingUsers);

    existingUsers.forEach((peerId) => {
      io.to(peerId).emit("user-joined", socket.id);
    });

    videoCallRooms[roomId].add(socket.id);
  });

  // --- WebRTC signaling ---
  socket.on("webrtc-offer", ({ offer, to }) => {
    io.to(to).emit("webrtc-offer", { offer, from: socket.id });
  });

  socket.on("webrtc-answer", ({ answer, to }) => {
    io.to(to).emit("webrtc-answer", { answer, from: socket.id });
  });

  socket.on("webrtc-ice-candidate", ({ candidate, to }) => {
    io.to(to).emit("webrtc-ice-candidate", { candidate, from: socket.id });
  });

  // --- Disconnect ---
  socket.on("disconnect", () => {
    console.log(`❌ Disconnected: ${socket.id}`);
    for (const roomId in videoCallRooms) {
      if (videoCallRooms[roomId].has(socket.id)) {
        videoCallRooms[roomId].delete(socket.id);
        io.to(roomId).emit("user-left", socket.id);

        if (videoCallRooms[roomId].size === 0) {
          delete videoCallRooms[roomId];
          console.log(`🧹 Room ${roomId} deleted`);
        }
      }
    }
  });
});

// ----------------- Error Handler -----------------
app.use((err, req, res, next) => {
  console.error("🔥 Unhandled error:", err.stack);
  res.status(500).json({ message: "Something went wrong!" });
});

// ----------------- Start Server -----------------
server.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});
