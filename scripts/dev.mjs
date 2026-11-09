// Runs the API (port 4000) and the website (port 3457) together for local development.
// Ctrl+C stops both. Each line is prefixed with where it came from.
import { spawn } from "node:child_process";

// Each app gets its own port, whatever PORT the parent shell or tool happens to set.
const apps = [
  { name: "api", color: "\x1b[34m", args: ["run", "dev", "-w", "@accent-quest/api"], env: { PORT: process.env.API_PORT ?? "4000" } },
  { name: "web", color: "\x1b[32m", args: ["run", "dev", "-w", "@accent-quest/web"], env: {} },
];
const children = apps.map(({ name, color, args, env }) => {
  const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...env },
  });
  const prefix = `${color}[${name}]\x1b[0m `;
  const relay = (stream, out) => {
    let buf = "";
    stream.on("data", (d) => {
      buf += d;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) out.write(prefix + line + "\n");
    });
  };
  relay(child.stdout, process.stdout);
  relay(child.stderr, process.stderr);
  child.on("exit", (code) => {
    console.log(`${prefix}exited (${code ?? "signal"})`);
    stop();
  });
  return child;
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  setTimeout(() => process.exit(0), 500);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
