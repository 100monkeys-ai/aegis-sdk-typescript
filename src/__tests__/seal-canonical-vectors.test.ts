// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 100monkeys.ai
import { readFileSync } from "fs";
import { join } from "path";
import {
  canonicalize,
  createCanonicalMessage,
  McpPayload,
} from "../seal/envelope";
import { verifySealEnvelope } from "../seal/server";

// seal-protocol test-vectors/canonical-json.json: the vectors every SEAL
// implementation is tested against (SEAL v1 RFC section 7.3).
const vectors = JSON.parse(
  readFileSync(join(__dirname, "fixtures", "seal-canonical-json.json"), "utf8"),
);
const ANY_AGE = 10 ** 10;

describe("JCS canonical form (RFC 8785)", () => {
  for (const v of vectors.canonicalize) {
    it(`canonicalizes ${v.name}`, () => {
      expect(canonicalize(JSON.parse(v.input))).toBe(v.expected);
    });
  }

  it("refuses a number that is not finite", () => {
    expect(() => canonicalize({ n: NaN })).toThrow();
    expect(() => canonicalize([Infinity])).toThrow();
  });
});

describe("the canonical message of an envelope", () => {
  for (const c of vectors.envelopes.cases) {
    it(`is the vector's bytes, and its signature verifies: ${c.name}`, () => {
      const payload = JSON.parse(c.payload) as McpPayload;
      const bytes = createCanonicalMessage(
        c.security_token,
        payload,
        c.timestamp_unix,
      );
      expect(new TextDecoder().decode(bytes)).toBe(c.canonical);
      const envelope = {
        protocol: "seal/v1",
        security_token: c.security_token,
        signature: c.signature,
        payload,
        timestamp: c.timestamp,
      };
      const key = Buffer.from(vectors.envelopes.public_key_base64, "base64");
      expect(verifySealEnvelope(envelope, key, ANY_AGE)).toEqual(payload);
    });
  }

  for (const r of vectors.refuse_at_signing_and_verification) {
    it(`refuses a payload outside I-JSON at signing and at verification: ${r.name}`, () => {
      const payload = JSON.parse(r.payload) as McpPayload;
      expect(() => createCanonicalMessage("t", payload, 1)).toThrow(/I-JSON/);
      const envelope = {
        protocol: "seal/v1",
        security_token: "t",
        signature: Buffer.alloc(64).toString("base64"),
        payload,
        timestamp: new Date().toISOString(),
      };
      const key = Buffer.from(vectors.envelopes.public_key_base64, "base64");
      expect(() => verifySealEnvelope(envelope, key)).toThrow(/I-JSON/);
    });
  }
});
