// Read and preserve backup metadata from the withdrawn section-index feature.
const norm=s=>String(s).normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const nextId=sections=>{const used=new Set(sections.map(s=>s.id));let id=1;while(used.has(id))id++;return id;};
export function validateSectionTitle(title) {
  if(typeof title!=="string"||!title.trim()||title.trim().length>100||/[\r\n\p{Cc}\p{Cs}]/u.test(title))throw Error("عنوان القسم من حرف إلى 100 حرف، في سطر واحد.");return title.trim();
}
export function validateSections(value) {
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>40)throw Error("الحد 40 عنوانًا في المجموعة.");
  const ids=new Set(),titles=new Set();
  return value.map(s=>{
    if(!s||typeof s!=="object"||Array.isArray(s)||Object.keys(s).some(k=>!["id","title"].includes(k))||!Number.isSafeInteger(s.id)||s.id<1)throw Error("صيغة عنوان القسم غير صالحة.");
    const title=validateSectionTitle(s.title),key=norm(title);if(ids.has(s.id)||titles.has(key))throw Error("عناوين الأقسام أو معرّفاتها مكررة.");ids.add(s.id);titles.add(key);return {id:s.id,title};
  });
}
export function validateSectionId(value,sections) {
  if(value===undefined)return undefined;if(!Number.isSafeInteger(value)||!sections.some(s=>s.id===value))throw Error("قسم الزر غير موجود في هذه القائمة.");return value;
}
export function mergeSections(buttons,source,target) {
  const sections=validateSections(target),original=validateSections(source),mapping=new Map(),needed=new Set(buttons.map(b=>b.sectionId).filter(id=>id!==undefined));
  for(const id of needed){const section=original.find(s=>s.id===id);if(!section)throw Error("قسم المصدر لم يعد موجودًا.");let next=sections.find(s=>norm(s.title)===norm(section.title));
    if(!next){if(sections.length>=40)throw Error("النسخ يتجاوز 40 عنوانًا في الوجهة. احذف عنوانًا فارغًا أو انسخ إلى قائمة أخرى.");next={id:nextId(sections),title:section.title};sections.push(next);}mapping.set(id,next.id);
  }
  return {sections,buttons:buttons.map(b=>({...b,...(b.sectionId!==undefined?{sectionId:mapping.get(b.sectionId)}:{})}))};
}

// force-deploy-1793395922442
