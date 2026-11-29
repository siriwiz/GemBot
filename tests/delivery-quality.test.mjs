import test from "node:test";
import assert from "node:assert/strict";
import { verificationOutcome, verificationRequest } from "../lib/verification-outcome.mjs";
import { normalizeDeliveryMentions, needsThaiDelivery, resultTaskStatus, safeDeliveryRewrite } from "../lib/delivery-quality.mjs";
test("natural Thai check requests trigger actual verification without turning stock research into code checks",()=>{
 assert.deepEqual(verificationRequest("ช่วยทำ html อะไรก็ได้ ตรวจเช็คด้วย"),{});
 assert.deepEqual(verificationRequest("สร้างเว็บแล้วตรวจเช็กด้วย"),{});
 assert.equal(verificationRequest("สร้าง html ไม่ต้องทดสอบ"),undefined);
 assert.equal(verificationRequest("ตรวจสอบเปรียบเทียบหุ้น"),undefined);
});
test("Python verification requires execution of the requested file after the last edit", () => {
  const ask = "ช่วยแก้ sales_report.py ให้สรุปยอดขายถูกต้อง รันไฟล์จริงแล้วบอกผลด้วย";
  const request = { python: "sales_report.py" };
  assert.deepEqual(verificationRequest(ask), request);
  assert.deepEqual(verificationRequest('Fix "reports/Weekly Sales.py", run the script and report the result.'), { python: "reports/Weekly Sales.py" });
  assert.equal(verificationRequest("แก้ sales_report.py แต่ไม่ต้องรันไฟล์"), undefined);
  const run = (detail, exitCode = 0) => ({ tool: "run_command", detail, exitCode, status: "Completed" });
  assert.equal(verificationOutcome(request, [run("python sales_report.py")]), undefined);
  assert.equal(verificationOutcome(request, [run("py -3 .\\sales_report.py")]), undefined);
  assert.deepEqual(verificationOutcome(request, [run("python sales_report.py", 1)]), { status: "unverified", exitCode: 1 });
  for (const command of ["python -m py_compile sales_report.py", "python another.py", "python sales_report.py; exit 0", 'python "$prefix/sales_report.py"']) {
    assert.equal(verificationOutcome(request, [run(command)]).status, "unverified");
  }
  assert.equal(verificationOutcome(request, [run("python sales_report.py"), { fileChanges: [{ path: "sales_report.py" }] }]).status, "unverified");
});
test("unverified and blocked outcomes are never completed task states",()=>{
 assert.equal(resultTaskStatus({outcome:{status:"unverified"}}),"unverified");
 assert.equal(resultTaskStatus({outcome:{status:"blocked"}}),"blocked");
 assert.equal(resultTaskStatus({outcome:{status:"needs_input"}}),"needs_input");
 assert.equal(resultTaskStatus({error:"failed"}),"failed");assert.equal(resultTaskStatus({}),"completed");
});
test("canonical handles normalize prose while preserving fenced source code",()=>{
 const agents=new Map([["research",{name:"Research Analyst",handle:"research"}]]);
 assert.equal(normalizeDeliveryMentions("@Research Analyst done\n```js\nconst x='@Research Analyst';\n```",agents),"@research done\n```js\nconst x='@Research Analyst';\n```");
});
test("language repair detects Japanese drift but respects code and explicit language requests",()=>{
 const text="この結果から重要な事実が判明しました。チェックの原因を修正します。";
 assert.equal(needsThaiDelivery("ทำเว็บให้หน่อย",text),true);
 assert.equal(needsThaiDelivery("ตอบเป็นภาษาญี่ปุ่น",text),false);
 assert.equal(needsThaiDelivery("ทำเว็บให้หน่อย","เสร็จแล้วครับ\n```js\nconst x='"+text+"';\n```"),false);
});

test("language repair cannot change numeric evidence, links or code",()=>{
 assert.equal(safeDeliveryRewrite("Result 12 at https://example.com", "ผล 12 ที่ https://example.com"),true);
 assert.equal(safeDeliveryRewrite("Result 12", "ผล 13"),false);
 assert.equal(safeDeliveryRewrite("Result `check.cjs`", "ผล `other.cjs`"),false);
});


test("short accidental Chinese drift is caught without rewriting source text",()=>{
 assert.equal(needsThaiDelivery("มีเวลาแค่ชั่วโมงเดียวล่ะ","ใช้ 45 นาที进行深入ทำงานนั้นครับ"),true);
 assert.equal(needsThaiDelivery("ช่วยสรุปหน่อย","ผลนี้成功แล้วครับ"),true);
 for(const text of ["ชื่อเดิมคือ “进行深入” ครับ",'อ้างว่า "进行深入" ครับ',"อ่าน `进行深入` แล้วครับ","ไฟล์ C:\\งาน\\进行深入.txt ถูกสร้างแล้วครับ","> 进行深入\nนี่คือคำอ้างอิงครับ"])
  assert.equal(needsThaiDelivery("ช่วยสรุปหน่อย",text),false,text);
 assert.equal(needsThaiDelivery("进行深入 แปลว่าอะไร","คำว่า 进行深入 หมายถึงทำอย่างลึกซึ้งครับ"),false);
 assert.equal(needsThaiDelivery("ตอบเป็นภาษาจีนหน่อย","进行深入"),false);
});


test("rewriting can remove list numbering while measured numbers remain protected",()=>{
 assert.equal(safeDeliveryRewrite("1. ทำงาน 15–25 นาที\n2. เผื่อเวลา 20%", "ทำงาน 15–25 นาที และเผื่อเวลา 20%"),true);
 assert.equal(safeDeliveryRewrite("1. ทำงาน 15–25 นาที\n2. เผื่อเวลา 20%", "ทำงาน 15–30 นาที และเผื่อเวลา 20%"),false);
});
