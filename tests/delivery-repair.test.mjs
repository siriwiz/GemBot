import test from "node:test";
import assert from "node:assert/strict";
import { repairLanguageDelivery, unwrapDeliveryReply } from "../lib/delivery-repair.mjs";

const signal = () => new AbortController().signal;

test("repairs accidental Chinese fragments in Thai without rewriting surrounding facts", async () => {
  const text = "เตรียมของสำหรับ 48 ชั่วโมง และเอกสารสำคัญก่อนครับ อุปกรณ์ANY高价ไม่จำเป็น ขอ我去ตรวจสอบก่อน `run.cjs` https://example.org/a";
  let requests = 0;
  const result = await repairLanguageDelivery({ text, language: "th", signal: signal(), async complete({ payload }) {
    requests++;
    assert.equal(payload.mode, "fragments");
    assert.deepEqual(payload.fragments.map(item => item.source), ["ANY高价", "我去"]);
    return JSON.stringify({ answer: JSON.stringify({ translations: [{ id: 0, text: "ราคาแพง" }, { id: 1, text: "ผมไป" }] }) });
  } });
  assert.equal(result.repaired, true);
  assert.equal(result.content, text.replace("ANY高价", "ราคาแพง").replace("我去", "ผมไป"));
  assert.equal(requests, 1);
});

test("feeds validation failure back, switches strategies and recovers beyond the old two retries", async () => {
  const text = "สรุปงานทั้งหมดเรียบร้อยแล้วครับ 工作已经完成 505 บาท `calc.cjs`";
  const modes = [];
  const result = await repairLanguageDelivery({ text, language: "th", signal: signal(), async complete({ payload }) {
    modes.push(payload.mode);
    if (modes.length > 1) assert.match(payload.validationFeedback, /language/);
    if (modes.length < 3) return text;
    return JSON.stringify({ translations: [{ id: 0, text: "ทำงานเสร็จแล้ว" }] });
  } });
  assert.equal(result.repaired, true);
  assert.deepEqual(modes, ["fragments", "rewrite", "fragments"]);
  assert.equal(result.attempts[1].repeated, true);
  assert.match(result.content, /505 บาท `calc.cjs`/u);
});

test("rejects changed evidence and lost markers, then accepts a wrapped valid translation", async () => {
  const text = "已经完成。总额 585,000。 `check.cjs` https://example.org/result";
  let count = 0;
  const result = await repairLanguageDelivery({ text, language: "th", signal: signal(), async complete({ payload }) {
    count++;
    if (count === 1) return "ตรวจสอบแล้ว 999 บาท `check.cjs` https://example.org/result";
    if (count === 2) return "ตรวจสอบเรียบร้อยแล้วครับ ⟦GEM_0⟧";
    assert.match(payload.validationFeedback, /missing_evidence_markers/);
    return JSON.stringify({ answer: payload.source.replace(/[\u4e00-\u9fff]+/gu, "ตรวจสอบเรียบร้อยแล้วครับ") });
  } });
  assert.equal(result.repaired, true);
  assert.equal(result.attempts.length, 3);
  assert.equal(result.attempts[0].reason, "changed_evidence");
  assert.equal(result.attempts[1].reason, "missing_evidence_markers");
  assert.match(result.content, /585,000/u);
  assert.doesNotMatch(result.content, /⟦GEM_/u);
});

test("never edits quoted names, source terms, fenced code or paths during fragment repair", async () => {
  const text = 'ตรวจสอบเอกสารเรียบร้อยแล้วครับ “北京” `你好`\n```txt\n中文\n```\nC:\\中文\\a.txt https://example.org/中文 อ้างอิง上海 แต่ส่วนนี้高价หลุด';
  const result = await repairLanguageDelivery({ text, sourceText: "ช่วยอธิบาย上海", language: "th", signal: signal(), async complete({ payload }) {
    assert.deepEqual(payload.fragments.map(item => item.source), ["高价"]);
    return JSON.stringify({ translations: [{ id: 0, text: "ราคาแพง" }] });
  } });
  assert.equal(result.content, text.replace("高价", "ราคาแพง"));
});

test("persistent model failure stops within bounds without discarding the original reply", async () => {
  const text = "工作已经完成并且验证成功。";
  const result = await repairLanguageDelivery({ text, language: "th", signal: signal(), async complete() { return text; } });
  assert.equal(result.repaired, false);
  assert.equal(result.attempts.length, 6);
  assert.equal(result.stopReason, "attempt_limit");
  assert.equal(result.content, text);
});

test("provider failure can recover and timeout ends repair; user cancellation propagates", async () => {
  let requests = 0;
  const result = await repairLanguageDelivery({ text: "工作已经完成。", language: "th", signal: signal(), async complete() {
    if (++requests === 1) throw new Error("Temporary provider failure");
    return "ตรวจสอบข้อมูลเรียบร้อยแล้วครับ";
  } });
  assert.equal(result.repaired, true);
  assert.equal(result.attempts[0].reason, "provider_error");
  const wait = ({ signal }) => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, 2000);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
  const timeout = await repairLanguageDelivery({ text: "工作已经完成。", language: "th", signal: signal(), timeoutMs: 10, complete: wait });
  assert.equal(timeout.stopReason, "timeout");
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(repairLanguageDelivery({ text: "工作已经完成。", language: "th", signal: controller.signal, complete: wait }), { name: "AbortError" });
});

test("unwraps gateway JSON and plain Markdown without stripping real code", () => {
  assert.equal(unwrapDeliveryReply('```json\n{"answer":"ตรวจสอบแล้วครับ"}\n```'), "ตรวจสอบแล้วครับ");
  assert.equal(unwrapDeliveryReply("```js\nconst n=1;\n```"), "```js\nconst n=1;\n```");
});
