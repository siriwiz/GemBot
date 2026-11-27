import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { modelCredentialAction } from "../lib/model-credentials.mjs";

test("model keys survive process restart, stay encrypted, bind to the endpoint and can be removed", { skip: process.platform !== "win32" }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "gembot-key-test-"));
  const previous = process.env.PRISM_MODEL_CREDENTIALS;
  process.env.PRISM_MODEL_CREDENTIALS = directory;
  const owner = randomUUID(), id = randomUUID();
  const connection = { id, provider: "custom", url: "https://dummy.invalid/v1" };
  const key = "dummy-only-" + randomUUID();
  const load = (connections = [connection], extra = {}) => modelCredentialAction({ operation: "load", owner, connections, ...extra });
  const save = (value = key) => modelCredentialAction({ operation: "save", owner, connection, key: value });
  try {
    assert.deepEqual(await load(), { keys: {}, errors: [] });
    assert.deepEqual(await save(), { stored: true });
    const encrypted = await readFile(path.join(directory, owner, id + ".dpapi"));
    assert.equal(encrypted.includes(Buffer.from(key)), false);
    assert.equal(encrypted.includes(Buffer.from(connection.url)), false);
    assert.equal((await load()).keys[id], key);
    assert.equal((await load([{ ...connection, url: connection.url + "/" }])).keys[id], key);
    assert.deepEqual((await load([{ ...connection, provider: "openai" }])).keys, {});
    assert.deepEqual((await load([{ ...connection, url: "https://other.invalid/v1" }])).keys, {});
    assert.deepEqual((await load([connection], { owner: randomUUID() })).keys, {});
    const restart = spawn(process.execPath, ["--input-type=module", "-e", `import {modelCredentialAction} from ${JSON.stringify(new URL("../lib/model-credentials.mjs", import.meta.url).href)};let input='';for await(const chunk of process.stdin)input+=chunk;const data=JSON.parse(input);const result=await modelCredentialAction(data.request);process.exit(result.keys[data.id]===data.expected?0:1);`], { windowsHide: true, stdio: ["pipe", "ignore", "pipe"], env: process.env });
    restart.stdin.end(JSON.stringify({ request: { operation: "load", owner, connections: [connection] }, id, expected: key }));
    assert.equal(await new Promise((resolve, reject) => { restart.once("error", reject); restart.once("exit", resolve); }), 0);
    await save("dummy-replacement");
    assert.equal((await load()).keys[id], "dummy-replacement");
    await save("");
    assert.deepEqual((await load()).keys, {});
    await save();
    await modelCredentialAction({ operation: "remove", owner, id });
    assert.deepEqual((await load()).keys, {});
    await modelCredentialAction({ operation: "remove", owner, id });
    await assert.rejects(load([], { owner: "../escape" }));
    await assert.rejects(load([{ ...connection, id: "../escape" }]));
    await assert.rejects(save("bad\nkey"));
    await assert.rejects(save("x".repeat(16385)));
    await assert.rejects(load([{ ...connection, url: "file:///C:/test" }]));
    await assert.rejects(load([{ ...connection, url: "https://user:pass@example.test" }]));
    await save();
    const otherOwner = randomUUID();
    await mkdir(path.join(directory, otherOwner));
    await writeFile(path.join(directory, otherOwner, id + ".dpapi"), await readFile(path.join(directory, owner, id + ".dpapi")));
    assert.deepEqual((await load([connection], { owner: otherOwner })).keys, {});
    await writeFile(path.join(directory, owner, id + ".dpapi"), "corrupted");
    assert.deepEqual(await load(), { keys: {}, errors: [id] });
  } finally {
    if (previous === undefined) delete process.env.PRISM_MODEL_CREDENTIALS;
    else process.env.PRISM_MODEL_CREDENTIALS = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
