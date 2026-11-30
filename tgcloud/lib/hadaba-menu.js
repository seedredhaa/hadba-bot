import {structuredClone} from "./portable.js";
import {validateMenuIcon} from "./hadaba-emoji.js";
export const DECORATIONS={plain:"بدون إضافات",numbers:"ترقيم 1، 2، 3",arabic:"ترقيم ١، ٢، ٣",bullets:"نقاط •",brackets:"إطارات 〔 〕",arrows:"أسهم ↗"};
export const THEMES={default:"اللون العادي",primary:"أزرق",success:"أخضر",danger:"أحمر",cycle:"ألوان متناوبة",bands:"لون لكل صف"};
export const PRESETS={
  one:{name:"قائمة عمودية",pattern:[1]},two:{name:"زران في الصف",pattern:[2]},three:{name:"3 أزرار في الصف",pattern:[3]},four:{name:"شبكة 4",pattern:[4]},six:{name:"شبكة مصغرة 6",pattern:[6]},
  hero:{name:"زر رئيسي ثم أزواج",pattern:[1,2,2]},steps:{name:"متدرج 1–2–3",pattern:[1,2,3]},cards:{name:"بطاقات 2–1",pattern:[2,1]},wave:{name:"متناوب 1–3",pattern:[1,3]},
  index:{name:"فهرس مرقّم",pattern:[3],decoration:"arabic",theme:"primary"},rainbow:{name:"فهرس ملون",pattern:[2,3],theme:"cycle"},
  fit:{name:"توزيع حسب طول الزر",pattern:[6],adaptive:true},
};
const COLORS=["primary","success","danger"];
const norm=s=>String(s).normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
export function validateMenuStyle(value) {
  if(value===undefined)return undefined;
  if(!["default",...COLORS].includes(value))throw Error("لون الزر غير صالح.");return value;
}
export function validateButtonPlacement(value) {
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!["rowSize","breakBefore","breakAfter"].includes(k)))throw Error("تنسيق موضع الزر غير صالح.");
  if(value.rowSize!==undefined&&(!Number.isInteger(value.rowSize)||value.rowSize<1||value.rowSize>6))throw Error("حجم صف الزر من 1 إلى 6 أزرار.");
  for(const k of ["breakBefore","breakAfter"])if(value[k]!==undefined&&typeof value[k]!=="boolean")throw Error("خيارات حدود الصف غير صالحة.");
  const clean={...(value.rowSize!==undefined?{rowSize:value.rowSize}:{}),...(value.breakBefore?{breakBefore:true}:{}),...(value.breakAfter?{breakAfter:true}:{})};
  return Object.keys(clean).length?clean:undefined;
}
export function buttonMenuFields(button) {
  const style=validateMenuStyle(button.menuStyle),placement=validateButtonPlacement(button.menuPlacement),icon=validateMenuIcon(button.menuIcon);
  return {...(style!==undefined?{menuStyle:style}:{}),...(placement?{menuPlacement:placement}:{}),...(icon?{menuIcon:icon}:{})};
}
export function moveMenuButton(buttons,id,position) {
  const index=buttons.findIndex(b=>b.id===id);
  if(index<0||!Number.isInteger(position)||position<0||position>=buttons.length)throw Error("موضع الزر غير صالح.");
  const result=[...buttons],button=result.splice(index,1)[0];result.splice(position,0,button);return result;
}
export function validatePattern(pattern,max=6) {
  if(!Array.isArray(pattern)||!pattern.length||pattern.length>12||pattern.some(n=>!Number.isInteger(n)||n<1||n>max))throw Error(`حدد من صف واحد إلى 12 صفًا؛ كل صف من زر إلى ${max} أزرار.`);
  return [...pattern];
}
export function parsePattern(text,max=6) {
  const digits=String(text).trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));
  if(!/^\d+(?:[\s,،-]+\d+)*$/.test(digits))throw Error("أرسل أعداد الصفوف مثل 1-3-2 أو ١-٣-٢.");
  return validatePattern(digits.split(/[\s,،-]+/).map(Number),max);
}
export function validateMenuLayout(value,columns=2) {
  if(value!==undefined&&(!value||typeof value!=="object"||Array.isArray(value)))throw Error("صيغة تنسيق الأزرار غير صالحة.");
  const v=value??{},allowed=["pattern","pageSize","decoration","theme","persistent","oneTime","resize","heading","placeholder","manualOpen","adaptive"];
  if(Object.keys(v).some(k=>!allowed.includes(k)))throw Error("تنسيق الأزرار يحتوي على حقول غير مسموحة.");
  if(v.adaptive!==undefined&&typeof v.adaptive!=="boolean")throw Error("خيار التوزيع حسب الطول غير صالح.");
  const result={manualOpen:v.manualOpen??true,pattern:validatePattern(v.pattern??[columns]),pageSize:v.pageSize??12,decoration:v.decoration??"plain",theme:v.theme??"default",persistent:v.persistent??true,oneTime:v.oneTime??false,resize:v.resize??true,heading:v.heading??"",placeholder:v.placeholder??"اختر من أزرار هضبة"};
  if(v.adaptive)result.adaptive=true;
  if(![6,12,18,24,36].includes(result.pageSize)||!Object.hasOwn(DECORATIONS,result.decoration)||!Object.hasOwn(THEMES,result.theme))throw Error("خيار تنسيق غير صالح.");
  if([result.persistent,result.oneTime,result.resize,result.manualOpen].some(x=>typeof x!=="boolean")||result.persistent&&result.oneTime)throw Error("خيارات ظهور اللوحة غير صالحة.");
  if(typeof result.heading!=="string"||result.heading.length>500||typeof result.placeholder!=="string"||!result.placeholder.trim()||result.placeholder.length>64)throw Error("عنوان القائمة حتى 500 حرف، ونص خانة الإدخال من حرف إلى 64 حرفًا.");
  return result;
}
// iOS dismisses a one-time keyboard together with its input-field toggle.
// Keep the default reusable and avoid reattaching it to ordinary answers.
// Initial display and manual collapse remain client-controlled.
export const keyboardVisibility=config=>({is_persistent:config.persistent!==false,one_time_keyboard:config.oneTime===true});
export const currentMenu=collection=>validateMenuLayout(collection?.menuLayout,collection?.columns??2);
// Separators are fixed slots. Only the replies between them can exchange
// places, including hidden replies; equal totals retain the displayed order.
export const isMenuDivider=button=>{
  const text=String(button.label??'').normalize('NFKC').replace(/[\p{M}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,'').trim();
  return /^[-—=\s]{2,}.*[-—=\s]{2,}$/.test(text)||/فاصل|تنظيمي/.test(text);
};
export const buttonClicks=(id,counts={},fastCounts={})=>(Number(counts[id])||0)+(Number(fastCounts[id])||0);
export const POPULAR_CHECK_MS=900000;
export const popularCheckDue=(collection,now)=>collection?.autoSortPopular===true&&now-(Number(collection.lastPopularCheckAt)||0)>=POPULAR_CHECK_MS;
export function formatPopularSummary(buttons,counts={},fastCounts={},limit=25) {
  const maximum=Number.isSafeInteger(limit)&&limit>=0?limit:25,lines=[];let shown=0,length=0;
  for(const button of buttons){
    if(shown>=maximum)break;
    const divider=isMenuDivider(button),line=divider?'\n📌 '+button.label:`${shown+1}. ${button.label} — ${buttonClicks(button.id,counts,fastCounts)} طلب`;
    // Leave room for the approved review text and controls in a normal panel.
    if(length+line.length+1>2700)break;
    lines.push(line);length+=line.length+1;if(!divider)shown++;
  }
  const remaining=buttons.filter(button=>!isMenuDivider(button)).length-shown;
  if(remaining>0)lines.push(`… و${remaining} زرًا أخرى.`);
  return lines.join('\n');
}
export function popularSort(buttons,counts={},fastCounts={}) {
  const result=[];let block=[];
  const flush=()=>{block.sort((a,b)=>b.clicks-a.clicks||a.index-b.index);for(const item of block)result.push(item.button);block=[];};
  for(const [index,button] of buttons.entries()){
    if(isMenuDivider(button)){flush();result.push(button);}
    else block.push({button,index,clicks:buttonClicks(button.id,counts,fastCounts)});
  }
  flush();return result;
}
export function applyMenuOrder(current,ordered,preserveSlots=false) {
  const slots=current.map((button,index)=>preserveSlots?button.position:index);let changed=false;
  ordered.forEach((button,index)=>{if(button.position!==slots[index]){button.position=slots[index];button.revision++;changed=true;}});
  return changed;
}
export const POPULAR_AUTO_LABEL='ترتيب الأكثر طلباً مع الريفرش';
function iconLabel(button) {
  const icon=validateMenuIcon(button.menuIcon),label=button.label;
  if(!icon||!/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(icon.alt)||!label.startsWith(icon.alt))return label;
  let rest=label.slice(icon.alt.length).replace(/^[\uFE0E\uFE0F]/u,"");
  const next=rest.codePointAt(0);if(next===0x200d||next>=0x1f3fb&&next<=0x1f3ff)return label;
  return rest.trim()||label;
}
function decorate(label,i,kind) {
  if(kind==="numbers")return `${i+1}. ${label}`;
  if(kind==="arabic")return `${String(i+1).replace(/\d/g,n=>"٠١٢٣٤٥٦٧٨٩"[Number(n)])}. ${label}`;
  if(kind==="bullets")return "• "+label;if(kind==="brackets")return `〔${label}〕`;if(kind==="arrows")return "↗ "+label;return label;
}
export function menuItems(buttons,config) {
  const bases=new Map(buttons.map(b=>[norm(b.label),b.id])),used=new Set();
  return buttons.map((b,index)=>{
    let text=decorate(iconLabel(b),index,config.decoration),key=norm(text);
    while(used.has(key)||(bases.has(key)&&bases.get(key)!==b.id)){text+=` ⟨${b.id}⟩`;key=norm(text);}
    used.add(key);return {button:b,index,text};
  });
}
const ZERO_WIDTH=/[\p{M}\u200c-\u200f\u202a-\u202e\u2066-\u2069]/gu;
const EMOJI_CLUSTER=/(?:[0-9#*]\uFE0F?\u20e3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|[\u{1f3fb}-\u{1f3ff}])?(?:\u200d\p{Extended_Pictographic}(?:\uFE0F|[\u{1f3fb}-\u{1f3ff}])?)*(?:[\u{e0020}-\u{e007e}]+\u{e007f})?)/gu;
function lengthCapacity(item){
  let width=item.button.menuIcon?2:0;
  const text=item.text.replace(EMOJI_CLUSTER,()=>{width+=2;return '';}).replace(ZERO_WIDTH,"");
  for(const glyph of text)width+=/[ ilI1.,'|:;!]/.test(glyph)?0.5:/[MW@%#]/.test(glyph)?1.5:1;
  // Reserve padding for every native cell; counting letters alone crowded long
  // labels. This is a conservative estimate, not a client-specific pixel width.
  const cells=Math.floor(56/(width+4));return cells>=6?6:cells>=4?4:cells>=3?3:cells>=2?2:1;
}
// Balance all buttons in one scrollable keyboard without sorting
// buttons or adding empty cells; explicit individual placements remain valid.
function adaptiveRowSizes(items){
  const count=items.length,capacity=items.map(lengthCapacity),cost=Array(count+1).fill(Infinity),sizes=Array(count);cost[count]=0;
  for(let start=count-1;start>=0;start--){
    const fixed=items[start].placement?.rowSize;
    if(fixed!==undefined){
      let end=start;
      while(end<count&&end-start<fixed){const p=items[end].placement;if(end>start&&(p?.breakBefore||p?.rowSize!==undefined&&p.rowSize!==fixed))break;end++;if(p?.breakAfter)break;}
      sizes[start]=fixed;cost[start]=100+cost[end];continue;
    }
    let limit=6;
    for(let end=start;end<count&&end<start+6;end++){
      const p=items[end].placement;if(end>start&&(p?.breakBefore||p?.rowSize!==undefined))break;
      limit=Math.min(limit,capacity[end]);const size=end-start+1;if(size>limit)break;
      const candidate=100+(limit-size)**2+(size===1&&limit>=3?6:0)+cost[end+1];
      if(candidate<=cost[start]){cost[start]=candidate;sizes[start]=size;}
      if(p?.breakAfter)break;
    }
  }
  return sizes;
}
export function menuGrid(buttons,config,page=0) {
  const items=menuItems(buttons,config),pages=items.length?1:0;page=0;
  const selected=items.map(item=>({...item,placement:validateButtonPlacement(item.button.menuPlacement)})),rows=[],positions=[];let i=0,row=0;
  const adaptive=config.adaptive?adaptiveRowSizes(selected):null;
  while(i<selected.length){
    const fixed=selected[i].placement?.rowSize!==undefined,size=selected[i].placement?.rowSize??(adaptive?adaptive[i]:config.pattern[row%config.pattern.length]),cells=[];
    while(i<selected.length&&cells.length<size){
      const item=selected[i],placement=item.placement;
      // A fixed size starts a new row when it conflicts with its neighbors.
      // Equal sizes can share a row. Boundaries never insert empty rows.
      if(cells.length&&(placement?.breakBefore||placement?.rowSize!==undefined&&(placement.rowSize!==size||adaptive&&!fixed)))break;
      cells.push(item);i++;if(placement?.breakAfter)break;
    }
    rows.push(cells.map((item,column)=>{
      const color=item.button.menuStyle??(config.theme==="cycle"?COLORS[item.index%3]:config.theme==="bands"?COLORS[row%3]:config.theme);
      positions.push({id:item.button.id,index:item.index,row:row+1,column:column+1,columns:cells.length,rowSize:size});
      const icon=validateMenuIcon(item.button.menuIcon);
      return {text:item.text,...(COLORS.includes(color)?{style:color}:{}),...(icon?{icon_custom_emoji_id:icon.id}:{})};
    }));row++;
  }
  return {rows,page,pages,positions};
}
export function menuMatch(text,buttons,config) {
  const key=norm(text),rendered=menuItems(buttons,config).find(item=>norm(item.text)===key);
  if(rendered)return rendered.button;
  const exact=buttons.find(b=>b.key===key);if(exact)return exact;
  // Keep previously displayed numbered buttons useful after a reorder.
  let plain=String(text).trim().replace(/\s+⟨\d+⟩/g,"").replace(/^[0-9٠-٩۰-۹]+[.)]\s+/,"").replace(/^[•↗]\s+/,"");
  if(plain.startsWith("〔")&&plain.endsWith("〕"))plain=plain.slice(1,-1);
  return buttons.find(b=>b.key===norm(plain));
}
const ar=new Intl.Collator("ar",{numeric:true,sensitivity:"base",ignorePunctuation:true}),en=new Intl.Collator("en",{numeric:true,sensitivity:"base",ignorePunctuation:true});
function alphabetKey(label) {
  const key=String(label).normalize("NFKD").replace(/\p{M}/gu,"").replace(/[أإآٱ]/g,"ا").replace(/^[^\p{L}\p{N}]+/u,"").trim(),letter=key.match(/\p{L}/u)?.[0];
  return {key,kind:letter&&/\p{Script=Arabic}/u.test(letter)?0:letter&&/\p{Script=Latin}/u.test(letter)?1:2};
}
export function alphabetize(buttons) {
  return [...buttons].sort((a,b)=>{const x=alphabetKey(a.label),y=alphabetKey(b.label);return x.kind-y.kind||(x.kind===0?ar:en).compare(x.key,y.key)||a.position-b.position||a.id-b.id;});
}
export function shapeLinks(buttons,pattern) {
  pattern=validatePattern(pattern,8);const flat=structuredClone(buttons.flat()),rows=[];let i=0,row=0;
  while(i<flat.length){const size=pattern[row++%pattern.length];rows.push(flat.slice(i,i+size));i+=size;}return rows;
}
export function colorLinks(buttons,theme) {
  if(!Object.hasOwn(THEMES,theme))throw Error("لون الروابط غير صالح.");let index=0;
  return buttons.map((row,r)=>row.map(b=>{const next={...b},color=theme==="cycle"?COLORS[index%3]:theme==="bands"?COLORS[r%3]:theme;index++;delete next.style;if(COLORS.includes(color))next.style=color;return next;}));
}

// force-deploy-1793395923955
