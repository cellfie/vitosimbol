import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";

describe("health endpoints", () => {
  const app = createApp();

  beforeAll(() => {
    process.env.DATABASE_URL ??=
      "mysql://root@127.0.0.1:3306/cabana_el_simbol";
  });

  it("GET /api/health returns ok", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("@cabana/api");
  });
});
