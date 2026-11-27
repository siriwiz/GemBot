// Explicit communication preferences need an acknowledgement, not a workspace
// action. Mixed requests and continuations must retain their normal tools.
export function communicationPreferenceOnly(text) {
 if(typeof text!=='string')return false;
 const cue=/(?:จากนี้|ต่อไปนี้|(?:ฉัน|ผม|เรา)(?:ชอบ|อยากให้)|\b(?:I prefer|from now on|please respond|please answer)\b)/iu;
 const style=/(?:คำตอบ|ตอบ|ภาษา|น้ำเสียง|รูปแบบ|\b(?:answers?|responses?|tone|language|style|concise)\b)/iu;
 const action=/(?:สร้าง|เขียน|แก้|วิเคราะห์|ค้น|ตรวจ|คำนวณ|อ่าน|สรุป|บันทึก|ลบ|ติดตั้ง|ทำต่อ|เริ่มงาน|ทำงาน|กราฟ|ตาราง|(?:ช่วย|ลอง).{0,12}(?:หา|ดู)|\b(?:create|write|edit|fix|search|check|calculate|read|summari[sz]e|save|delete|install|continue|build|run|chart|table)\b)/iu;
 return cue.test(text)&&style.test(text)&&!action.test(text);
}
