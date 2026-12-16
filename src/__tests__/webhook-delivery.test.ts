// A webhook delivery is authenticated by its signature alone, so it carries
// no bearer token, whichever way the client authenticates its other calls.
// Real axios against a local server: the headers checked are the ones sent.
import { createServer, IncomingHttpHeaders, Server } from "node:http";
import { AddressInfo } from "node:net";
import { AegisClient } from "../client";

interface Seen {
  path: string;
  headers: IncomingHttpHeaders;
}

let server: Server;
let baseUrl: string;
const seen: Seen[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ path: req.url ?? "", headers: req.headers });
    req.resume();
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url?.endsWith("/protocol/openid-connect/token")) {
        res.end(JSON.stringify({ access_token: "keycloak-token", expires_in: 300 }));
      } else {
        res.end(JSON.stringify({ status: "ok" }));
      }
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

const delivery = () => seen.find((s) => s.path === "/v1/webhooks/my-ci");

it("a delivery from a client with a static bearer carries no Authorization", async () => {
  const client = new AegisClient({ baseUrl, bearerToken: "static-person-token" });
  await client.sendWebhook("my-ci", { action: "push" }, "s3cret");
  expect(delivery()?.headers["x-aegis-signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
  expect(delivery()?.headers.authorization).toBeUndefined();

  // The client's other calls still carry it.
  await client.healthLive();
  expect(seen.find((s) => s.path === "/health/live")?.headers.authorization).toBe(
    "Bearer static-person-token",
  );
});

it("a delivery from a Keycloak client fetches no token and carries no Authorization", async () => {
  const client = new AegisClient({
    baseUrl,
    keycloakUrl: baseUrl,
    realm: "aegis",
    clientId: "ci",
    clientSecret: "client-secret",
  });
  await client.sendWebhook("my-ci", { action: "push" }, "s3cret");
  expect(delivery()?.headers["x-aegis-signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
  expect(delivery()?.headers.authorization).toBeUndefined();
  expect(seen.some((s) => s.path.endsWith("/protocol/openid-connect/token"))).toBe(false);
});
