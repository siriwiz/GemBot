import {Brain,ChevronDown,ExternalLink} from 'lucide-react';
const labels={checking:'กำลังตรวจ',extracted:'พบสิ่งที่ควรจำ',empty:'ไม่มีเรื่องใหม่ที่ควรจำ',filtered:'ข้อมูลยังไม่ผ่านเกณฑ์',error:'สกัดไม่สำเร็จ',skipped:'ข้ามรอบนี้',legacy:'รอบเก่าไม่มีรายละเอียดการตรวจ'};
const reasons={disabled:'ปิด Automatic memory',agent_disabled:'agent นี้ปิด memory',demo:'Demo ไม่สกัด memory',regeneration:'กำลังสร้างคำตอบใหม่',sensitive_input:'มีข้อมูลที่ไม่ควรเก็บ',user_opt_out:'ผู้ใช้ขอไม่บันทึก',unverified_work:'งานยังตรวจไม่ผ่าน',no_durable_context:'ยังไม่มีบริบทที่ควรเก็บ',invalid_learning_reply:'โมเดลคืนรูปแบบที่อ่านไม่ได้',unsupported_candidates:'ไม่มีหลักฐานรองรับเพียงพอ',reasoning_only:'The model returned thinking without memory JSON',extraction_timeout:'Memory extraction timed out',extraction_failed:'โมเดลไม่ตอบหรือคำขอสกัดไม่สำเร็จ',cancelled:'งานถูกหยุดก่อนตรวจเสร็จ'};
const time=new Intl.DateTimeFormat('th-TH',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Bangkok'});
export function MemoryLearningHealth({activity=[],items=[],enabled,onChange,openChat}) {
 const recent=[...activity].sort((a,b)=>b.at-a.at).slice(0,16);
 const saved=items.filter(note=>note.learned&&!note.archived).length;
 const errors=recent.filter(row=>row.status==='error').length;
 return <section className="memory-learning-health" aria-label="Automatic memory status">
  <div className="memory-health-heading"><span className="memory-health-icon"><Brain size={18}/></span><div><strong>Automatic memory</strong><p>{enabled?'เรียนรู้จากบทสนทนาและผลงานที่มีหลักฐาน':'พักการเรียนรู้อัตโนมัติ'}</p></div>
   <span className="memory-health-state">{enabled?'On':'Off'}</span><button type="button" role="switch" aria-checked={Boolean(enabled)} aria-label="Automatic memory" className={'switch '+(enabled?'on':'')} onClick={()=>onChange?.(!enabled)}><span/></button>
  </div>
  <div className="memory-health-summary"><span><b>{saved}</b> {saved===1?"learned memory":"learned memories"}</span><span><b>{recent.filter(row=>!['skipped','checking'].includes(row.status)).length}</b> recent checks</span>{errors>0&&<span className="memory-health-errors"><b>{errors}</b> need attention</span>}</div>
  <details className="memory-learning-log"><summary>Learning activity <ChevronDown size={13}/></summary><div className="memory-health-log">
   {!recent.length&&<p>ยังไม่มีผลตรวจในรุ่นนี้ เมื่อจบงานจะแสดงว่า agent จำอะไร ข้ามเพราะอะไร หรือสกัดไม่สำเร็จ</p>}
   {recent.map(row=><div className="memory-learning-row" key={row.id||row.key}><span className={'memory-learning-indicator '+row.status}/><div><strong>{row.agent}</strong><span>{labels[row.status]||row.status}{row.notes>0?' · '+row.notes+(row.notes===1?' note':' notes'):''}</span>{row.reason&&<small>{reasons[row.reason]||'ดูรายละเอียดของรอบนี้ในแชต'}{row.attempts>1?' · '+row.attempts+' attempts':''}</small>}</div><time>{time.format(new Date(row.at))}</time>{row.chatId&&<button type="button" className="icon-btn" aria-label={'Open learning conversation for '+row.agent} onClick={()=>openChat?.(row.chatId)}><ExternalLink size={13}/></button>}</div>)}
  </div></details>
 </section>;
}
