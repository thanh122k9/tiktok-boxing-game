import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import { WebcastPushConnection } from "tiktok-live-connector";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
    },
  });

  const PORT = 3000;

  let tiktokConnection: WebcastPushConnection | null = null;

  io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);

    socket.on("connect-tiktok", (uniqueId) => {
      if (tiktokConnection) {
        tiktokConnection.disconnect();
      }

      tiktokConnection = new WebcastPushConnection(uniqueId);

      tiktokConnection.connect().then(state => {
        console.log(`Connected to roomId ${state.roomId}`);
        socket.emit("tiktok-status", { status: "connected", roomId: state.roomId });
      }).catch(err => {
        console.error("Failed to connect", err);
        socket.emit("tiktok-status", { status: "error", message: err.message });
      });

      tiktokConnection.on("chat", data => {
        io.emit("tiktok-chat", data);
      });

      tiktokConnection.on("gift", data => {
        io.emit("tiktok-gift", data);
      });

      tiktokConnection.on("like", data => {
        io.emit("tiktok-like", data);
      });

      tiktokConnection.on("member", data => {
        io.emit("tiktok-member", data);
      });

      tiktokConnection.on("disconnected", () => {
        io.emit("tiktok-status", { status: "disconnected" });
      });

      tiktokConnection.on("error", (err) => {
        io.emit("tiktok-status", { status: "error", message: err.message });
      });
    });

    socket.on("disconnect-tiktok", () => {
      if (tiktokConnection) {
        tiktokConnection.disconnect();
        tiktokConnection = null;
        socket.emit("tiktok-status", { status: "disconnected" });
      }
    });

    socket.on("disconnect", () => {
      console.log("Client disconnected");
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
    app.get("*", (req, res) => {
      res.sendFile("dist/index.html", { root: "." });
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
