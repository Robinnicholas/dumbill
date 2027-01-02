// What only a demo may do: fill in the login page and empty its database. And what a real server may not do:
// start with the secret that is printed in .env.example.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Payload } from "payload";
import { register } from "../src/instrumentation.ts";
import { assertDemoDatabase } from "../src/server/db.ts";
import { whyNotDemo } from "../src/server/settings.ts";

const LOCAL = [
  "postgres://localhost:5432/gym_demo",
  "postgresql://me:secret@localhost/gym_demo_test",
  "postgres://127.0.0.1/gym_demo_test_fixes",
  "postgres://[::1]:5432/gym_demo",
  "postgres:///gym_demo",
  "postgres:///gym_demo?host=/var/run/postgresql",
  "postgres://%2Ftmp/gym_demo",
];
const ELSEWHERE = [
  "postgres://db.example.com/gym_demo",
  "postgres://localhost.example.com/gym_demo",
  "postgres://10.0.0.5:5432/gym_demo",
  // The driver lets this win over the host in front of the slash.
  "postgres://localhost/gym_demo?host=db.example.com",
];
const REAL = ["postgres://localhost/gym", "postgres://localhost/gym_demo_live", "postgres://localhost/", "postgres://localhost/gym_production?x=gym_demo", "", undefined, "not an address"];

/** Runs a few lines in a process of its own, because the config reads its settings once. */
const run = (code: string, env: Record<string, string>) =>
  new Promise<{ out: string; error: string }>((resolve) => {
    const { PATH } = process.env;
    execFile(process.execPath, ["--input-type=module", "-e", code], { env: { PATH, NODE_ENV: "test", ...env } as NodeJS.ProcessEnv }, (_, out, error) => resolve({ out, error }));
  });

describe("which database is a demo", () => {
  it("one with a demo's name on this machine", () => {
    for (const uri of LOCAL) assert.equal(whyNotDemo(uri), null, uri);
  });

  it("no other name, and no other machine, and the reason never shows the address", () => {
    for (const uri of [...ELSEWHERE, ...REAL]) {
      const reason = whyNotDemo(uri);
      assert.ok(reason, `${uri} passes for a demo`);
    }
    assert.match(whyNotDemo("postgres://me:secret@db.example.com/gym_demo")!, /not on this machine/);
    assert.doesNotMatch(whyNotDemo("postgres://me:secret@db.example.com/gym_demo")!, /secret/);
  });

  it("the driver's own setting for the host counts when the address names none", () => {
    process.env.PGHOST = "db.example.com";
    try {
      assert.ok(whyNotDemo("postgres:///gym_demo"));
      assert.equal(whyNotDemo("postgres://localhost/gym_demo"), null);
    } finally {
      delete process.env.PGHOST;
    }
  });

  it("only such a database is ever emptied", async () => {
    const connected = (connectionString: string) =>
      ({ db: { poolOptions: { connectionString }, drizzle: { execute: async () => ({ rows: [{ name: "gym_demo" }] }) } } }) as unknown as Payload;
    for (const uri of ELSEWHERE) await assert.rejects(assertDemoDatabase(connected(uri)), /Refusing to touch database "gym_demo".*this machine/, uri);
    for (const uri of LOCAL) assert.equal(await assertDemoDatabase(connected(uri)), "gym_demo");
  });
});

describe("the login page", () => {
  const PASSWORD = "only-for-this-test";
  const loginPage = async (env: Record<string, string>) => {
    const { out, error } = await run(
      `const config = await (await import("./src/payload.config.ts")).default;
       const warnings = [];
       await config.onInit({ db: { updateOne() {} }, logger: { warn: (text) => warnings.push(text) } });
       console.log(JSON.stringify({ filledIn: config.admin.autoLogin, warnings }));`,
      { PAYLOAD_SECRET: "x", DEMO_OWNER_EMAIL: "owner@northline.test", DEMO_OWNER_PASSWORD: PASSWORD, ...env },
    );
    assert.ok(out, error);
    return JSON.parse(out) as { filledIn: unknown; warnings: string[] };
  };

  it("is filled in for a demo", async () => {
    const page = await loginPage({ DEMO_MODE: "true", DATABASE_URI: "postgres://localhost:5432/gym_demo" });
    assert.deepEqual(page, { filledIn: { email: "owner@northline.test", password: PASSWORD, prefillOnly: true }, warnings: [] });
  });

  it("never for any other database, and the server's log says why", async () => {
    for (const uri of ["postgres://localhost:5432/gym", "postgres://db.example.com/gym_demo"]) {
      const page = await loginPage({ DEMO_MODE: "true", DATABASE_URI: uri });
      assert.equal(page.filledIn, false, uri);
      assert.equal(page.warnings.length, 1);
      assert.match(page.warnings[0], /DEMO_MODE is on, but the login page stays empty/);
      assert.ok(!page.warnings[0].includes(PASSWORD));
    }
  });

  it("nor without demo mode, which needs no explanation", async () => {
    assert.deepEqual(await loginPage({ DEMO_MODE: "false", DATABASE_URI: "postgres://localhost:5432/gym_demo" }), { filledIn: false, warnings: [] });
  });
});

describe("starting a server", () => {
  const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  const start = (NODE_ENV: string, PAYLOAD_SECRET?: string) => {
    const was = { ...process.env };
    Object.assign(process.env, { NODE_ENV });
    if (PAYLOAD_SECRET === undefined) delete process.env.PAYLOAD_SECRET;
    else process.env.PAYLOAD_SECRET = PAYLOAD_SECRET;
    try {
      register();
    } finally {
      process.env = was;
    }
  };

  it("in production needs a secret of its own", () => {
    const printed = /^PAYLOAD_SECRET=(.*)$/m.exec(example)![1];
    for (const secret of [undefined, "", "  ", printed]) assert.throws(() => start("production", secret), /PAYLOAD_SECRET/, `"${secret}"`);
    start("production", "b0f2c1d4e5a69788");
  });

  it("while developing does not", () => start("development"));
});

describe("the tests' own database", () => {
  it("is one of theirs, or they do not start", async () => {
    for (const name of ["gym_demo", "gym", "gym_demo_testing", "gym_demo_test_x/../gym", "postgres", ""]) {
      const { error } = await run('await import("./tests/helpers.ts")', { TEST_DATABASE: name });
      assert.match(error, /TEST_DATABASE must be/, name);
    }
    const { error } = await run('await import("./tests/helpers.ts")', { TEST_DATABASE: "gym_demo_test_fixes" });
    assert.equal(error, "");
  });
});
