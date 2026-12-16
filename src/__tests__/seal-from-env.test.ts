// SEALClient.fromEnv: the SEAL session a run's container is issued at start.
// The orchestrator starts every agent container with AEGIS_SEAL_TOKEN,
// AEGIS_SEAL_PRIVATE_KEY (base64 Ed25519 seed) and AEGIS_ORCHESTRATOR_URL;
// the client signs each call with the issued key and sends it to the
// orchestrator's /v1/seal/invoke without attesting. Real fetch against a
// local server: what is checked is what is sent.
import { createServer, Server } from "node:http";
import { AddressInfo } from "node:net";
import { ed25519 } from "@noble/curves/ed25519.js";
import { SEALClient, SEALError } from "../seal/client";
import { verifySealEnvelope } from "../seal/server";

interface Seen {
  path: string;
  body: any;
}

let server: Server;
let baseUrl: string;
const seen: Seen[] = [];
let answer: { status: number; body: unknown } = { status: 200, body: {} };

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      seen.push({ path: req.url ?? "", body: raw ? JSON.parse(raw) : null });
      res.statusCode = answer.status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  seen.length = 0;
});

function issued(seed: Uint8Array): Record<string, string> {
  return {
    AEGIS_ORCHESTRATOR_URL: `${baseUrl}/`,
    AEGIS_SEAL_TOKEN: "issued-token",
    AEGIS_SEAL_PRIVATE_KEY: Buffer.from(seed).toString("base64"),
  };
}

it("calls the orchestrator's invoke with the issued token, signed with the issued key", async () => {
  const seed = ed25519.utils.randomSecretKey();
  answer = { status: 200, body: { content: [{ type: "text", text: "ok" }] } };
  const client = SEALClient.fromEnv(issued(seed));

  const result = await client.callTool("fs.read", { path: "/workspace/a.txt" });

  expect(result).toEqual({ content: [{ type: "text", text: "ok" }] });
  expect(seen).toHaveLength(1);
  expect(seen[0].path).toBe("/v1/seal/invoke");
  expect(seen[0].body.security_token).toBe("issued-token");
  const payload = verifySealEnvelope(seen[0].body, ed25519.getPublicKey(seed));
  expect((payload as any).params).toEqual({
    name: "fs.read",
    arguments: { path: "/workspace/a.txt" },
  });
});

it("raises the orchestrator's refusal with its code, message and status", async () => {
  answer = {
    status: 403,
    body: {
      protocol: "seal/v1",
      request_id: "r-1",
      status: "policy_violation",
      error: { code: "TOOL_NOT_PERMITTED", message: "cmd.run is not permitted" },
    },
  };
  const client = SEALClient.fromEnv(issued(ed25519.utils.randomSecretKey()));

  const refused = await client.callTool("cmd.run", { command: "true" }).catch((e) => e);

  expect(refused).toBeInstanceOf(SEALError);
  expect(refused.message).toBe("TOOL_NOT_PERMITTED: cmd.run is not permitted");
  expect(refused.statusCode).toBe(403);
});

it.each(["AEGIS_ORCHESTRATOR_URL", "AEGIS_SEAL_TOKEN", "AEGIS_SEAL_PRIVATE_KEY"])(
  "names a missing %s",
  (missing) => {
    const env = issued(ed25519.utils.randomSecretKey());
    delete env[missing];
    expect(() => SEALClient.fromEnv(env)).toThrow(missing);
  },
);

it("refuses a key that is not a 32-byte Ed25519 seed", () => {
  const env = issued(ed25519.utils.randomSecretKey());
  env.AEGIS_SEAL_PRIVATE_KEY = Buffer.from("short").toString("base64");
  expect(() => SEALClient.fromEnv(env)).toThrow("AEGIS_SEAL_PRIVATE_KEY");
});
