import axios from "axios";
import { AegisClient } from "../client";

// aegis-architecture ITEM-313: a name, id or path the caller passes is put
// in the route encoded, so an untrusted value cannot steer the call to
// another endpoint, add a query or a fragment, or climb out of its route.
jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("path arguments are encoded", () => {
  let client: AegisClient;
  let http: any;

  beforeEach(() => {
    http = {
      get: jest.fn().mockResolvedValue({ data: {} }),
      post: jest.fn().mockResolvedValue({ data: {} }),
      put: jest.fn().mockResolvedValue({ data: {} }),
      patch: jest.fn().mockResolvedValue({ data: {} }),
      delete: jest.fn().mockResolvedValue({ data: {} }),
      defaults: { headers: { common: {} } },
      interceptors: { request: { use: jest.fn() } },
    };
    mockedAxios.create.mockReturnValue(http);
    client = new AegisClient({
      baseUrl: "http://localhost:8080",
      bearerToken: "t",
    });
  });

  it("a workflow name cannot climb to another route", async () => {
    await client.deleteWorkflow("../agents/x");
    expect(http.delete.mock.calls[0][0]).toBe(
      "/v1/workflows/..%2Fagents%2Fx",
    );
  });

  it("a name cannot add a query or a fragment", async () => {
    await client.getWorkflow("a?scope=global#f");
    expect(http.get.mock.calls[0][0]).toBe(
      "/v1/workflows/a%3Fscope%3Dglobal%23f",
    );
  });

  it("an agent id is one segment", async () => {
    await client.getAgent("x/../../admin");
    expect(http.get.mock.calls[0][0]).toBe("/v1/agents/x%2F..%2F..%2Fadmin");
  });

  it("an execution file path keeps its folders, encoded", async () => {
    await client.getExecutionFile("e1", "out/a b?.txt");
    expect(http.get.mock.calls[0][0]).toBe(
      "/v1/executions/e1/files/out/a%20b%3F.txt",
    );
  });

  it("a path that climbs is refused before any request", async () => {
    await expect(
      client.getExecutionFile("e1", "../../secret"),
    ).rejects.toThrow();
    await expect(client.deleteSecret("app/../other")).rejects.toThrow();
    await expect(client.getSecret("app//x")).rejects.toThrow();
    expect(http.get).not.toHaveBeenCalled();
    expect(http.delete).not.toHaveBeenCalled();
  });
});
