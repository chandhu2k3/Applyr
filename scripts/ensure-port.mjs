// Runs before `npm run dev` (npm predev). Refuses to start a second dev
// server: multiple Next instances auto-increment ports, the extension only
// talks to :3000, and each instance holds its own in-memory copy of the data
// store (they overwrite each other). One server only.
import net from "node:net";

const PORT = Number(process.env.PORT ?? 3000);

const socket = net.connect({ port: PORT, host: "localhost" });
socket.setTimeout(1200);

socket.once("connect", () => {
  console.log("");
  console.log(`[ApplyX] A server is already listening on port ${PORT}.`);
  console.log(`[ApplyX] Use it: http://localhost:${PORT}  (the extension expects this port)`);
  console.log("[ApplyX] Not starting a second dev server — two servers would diverge and overwrite data.");
  console.log("");
  socket.destroy();
  process.exit(1);
});

socket.once("timeout", () => { socket.destroy(); process.exit(0); });
socket.once("error", () => process.exit(0)); // nothing listening → port is free
