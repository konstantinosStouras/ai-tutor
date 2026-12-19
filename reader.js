// Excerpts are slices of the cited text. Normalisation is for ranking only.
const skip = new Set("a about according all also an and are as at be been being both but by can could did do does during each explain for from give had has have help how i if in into is it its me more most my of on one or our should so some than that the their them then there these they this to two use was we what whats when where which who why will with would you your".split(" "));
function terms(value) {
  return (value.toLowerCase().replace(/(\p{L})-\s+(\p{Ll})/gu,"$1$2")
    .match(/[\p{Script=Han}]|[\p{L}\p{N}]+/gu)||[]).filter(t=>!skip.has(t))
    .map(t=>t.length>5?t.replace(/(?:ies|ing|ed|es|s)$/,""):t);
}
const clean = value => String(value||"").replace(/\s+/g," ").trim();
export const place = s => s.locator.replace(/ · AI visual description$/,"");
export const visual = s => /AI visual description|Screenshot description/i.test(s.locator);
export function groups(sources = []) {
  const by = new Map();
  for (const s of sources || []) {
    const key=JSON.stringify([s.material ?? s.id, s.version, s.filename, place(s), !!s.studentUpload]);
    if(!by.has(key))by.set(key,[]);
    const rows=by.get(key);
    if(!rows.some(r=>r.id===s.id || (s.text && r.text===s.text && r.locator===s.locator)))rows.push(s);
  }
  return [...by.values()];
}
const pairs = list => new Set(list.slice(1).map((w,i)=>list[i]+" "+w));
export function excerpts(sources, message={}, limit=2, multiple=false) {
  const question=[message.question,message.questionEnglish].filter(Boolean).join(" ");
  const answer=[message.answer,message.answerEnglish].filter(Boolean).join(" ");
  const q=new Set(terms(question)), a=new Set(terms(answer)), phrases=pairs(terms(question+" "+answer));
  const options=[];
  for(const [index,source] of sources.entries()){
    let content=clean(source.text).replace(/^AI interpretation of visible content\. Verify details against the original\.\s*/,"");
    if(!content)continue;
    const direct=clean(source.supportQuote);
    if(direct.length>=4 && content.includes(direct)){
      options.push({text:direct,score:1e4,index,visual:visual(source),
        prefix:!content.startsWith(direct),suffix:!content.endsWith(direct)});
    }
    content=content.replace(/^©\s+[\p{Lu}\s.]{3,110}[-‐–—]\s*\d{1,4}\s+[\p{Lu}\d\s()&,:/‐–—-]{12,180}\s+(?=\p{Lu}\p{Ll})/u,"");
    const sentences=content.split(/(?<=[.!?。！？])\s+(?=[\p{Lu}\p{N}“‘"'(])|(?<=[。！？])(?=\S)|\s+(?=[►•▪●])/u);
    for(let text of sentences){
      const mail=/^.*[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\s+/.exec(text);
      if(mail&&text.length-mail[0].length>40)text=text.slice(mail[0].length);
      // Long OCR runs and tables may have no sentence delimiters.
      let start=0;
      while(start<text.length) {
        const part=text.slice(start,start+320);
        let end=part.length;
        if(start+end<text.length) {
          const boundary=Math.max(part.lastIndexOf("; "),part.lastIndexOf(", "),part.lastIndexOf(" "));
          if(boundary>200)end=boundary;
        }
        const snippet=part.slice(0,end).trim(), words=terms(snippet), unique=new Set(words);
        let score=0;
        for(const t of unique)score+=(q.has(t)?2.4:0)+(a.has(t)?1.35:0);
        for(const p of pairs(words))if(phrases.has(p))score+=2.6;
        score/=Math.sqrt(Math.max(13,words.length)/13);
        if(/@|https?:\/\/|copyright|all rights reserved|^key words|^references\b/i.test(snippet))score-=10;
        if(/^[A-Z] [a-z]{2,}\b/.test(snippet)||/^\p{Ll}/u.test(snippet))score-=2;
        if(snippet.length<30 && !/^[►•▪●]/.test(snippet))score-=2;
        if(/^[►•▪●]/.test(snippet)&&unique.size&&[...unique].every(w=>a.has(w)))score+=4;
        if(visual(source))score-=0.5;
        if(snippet)options.push({text:snippet,score,index,visual:visual(source),
          prefix:start>0||!!mail||(/^\p{Ll}/u.test(snippet)&&content.startsWith(snippet)),
          suffix:start+end<text.length});
        if(start+end>=text.length)break;
        const segment=text.slice(start,start+end-50);
        start+=Math.max(1,segment.lastIndexOf(" ")+1 || segment.length);
      }
    }
  }
  const picked=[];
  for(const c of options.sort((x,y)=>y.score-x.score)){
    if(picked.some(p=>(!multiple && p.index===c.index) || p.text.includes(c.text)||c.text.includes(p.text)))continue;
    if(picked.length && c.score<=0)continue;
    if(multiple && picked.some(p=>p.index===c.index) && c.score<3.6 && !c.text.endsWith(":"))continue;
    picked.push(c);
    if(picked.length>=limit)break;
  }
  return picked;
}
export function markedContext(value, snippets, esc){
  const text=clean(value), ranges=[];
  for(const snippet of snippets){
    const from=text.indexOf(snippet.text);
    if(from>=0)ranges.push([from,from+snippet.text.length]);
  }
  let from=0,html="";
  for(const [start,end] of ranges.sort((x,y)=>x[0]-y[0])){
    if(start<from)continue;
    html+=esc(text.slice(from,start))+"<mark>"+esc(text.slice(start,end))+"</mark>";
    from=end;
  }
  return html+esc(text.slice(from));
}

// Reflow text from authorized passages. Highlight exact slices only, keeping
// visual interpretations separate even if they refer to the same slide.
function documentBody(value, matches, esc) {
  let text=clean(value);
  // Slide templates often extract the credit/folio before a small-caps title.
  const credit=/^©\s+[\p{Lu}\s.]{3,110}[-‐–—]\s*\d{1,4}\s+/u.exec(text)?.[0];
  if(credit) text=text.slice(credit.length);
  const title=/^[\p{Lu}\d\s()&,:/‐–—-]{12,180}(?=\s+\p{Lu}\p{Ll})/u.exec(text)?.[0];
  const compact = s=>s.replace(/\b([B-HJ-Z])\s+([A-Z]{2,})\b/g,"$1$2").replace(/\s+\)/g,")");
  let html="";
  if(title && !matches.some(m=>title.includes(m.text)||m.text.startsWith(title))){
    html+='<h3>'+esc(compact(title))+'</h3>';
    text=text.slice(title.length).trim();
  }
  // Repeated text layers are common on slides with animated bullet reveals.
  const parts=text.split(/(?<=[.!?。！？])\s+(?=[\p{Lu}\p{N}“‘"'(])|(?<=[。！？])(?=\S)|\s+(?=[►•▪●])/u);
  const paras=[];
  let paragraph="", list=[], previous="";
  const flush=()=>{if(paragraph)paras.push("<p>"+markedContext(paragraph,
    paragraph.endsWith(":") && matches.some(m=>/^[►•▪●]/.test(m.text)) ? [] : matches,esc)+"</p>");paragraph=""};
  const flushList=()=>{if(list.length)paras.push("<ul>"+list.join("")+"</ul>");list=[]};
  for (const part of parts) {
    if(!part || (part===previous && part.length>5))continue;
    previous=part;
    if(/^[►•▪●]/.test(part)){
      flush();
      const labels=matches.map(m=>({text:m.text.replace(/^[►•▪●]\s*/,"")}));
      list.push("<li>"+markedContext(part.replace(/^[►•▪●]\s*/,""),labels,esc)+"</li>");
      continue;
    }
    flushList();
    if (paragraph && (paragraph.length+part.length>470 || /@\S+\.\w+/.test(paragraph) || part.endsWith(":")))flush();
    paragraph+=(paragraph?" ":"")+part;
    if(paragraph.length>620){
      // A lengthy OCR run without punctuation can be split at whitespace
      // between highlighted spans without changing their wording.
      while(paragraph.length>620){
        let at=paragraph.lastIndexOf(" ",520);
        if(at<200)break;
        for(const m of matches){
          const i=paragraph.indexOf(m.text);
          if(i>=0 && i<at && i+m.text.length>at)at=i>140?i:i+m.text.length;
        }
        if(at<=0)break;
        paras.push("<p>"+markedContext(paragraph.slice(0,at),matches,esc)+"</p>");
        paragraph=paragraph.slice(at).trimStart();
      }
    }
  }
  flush();flushList();
  return html+paras.join("")+(credit?'<footer>'+esc(compact(credit.trim()))+'</footer>':"");
}

export function sourcePage(records,message,esc) {
  const page=records[0].pageText;
  const native=records.filter(s=>!visual(s)), images=records.filter(visual);
  const sheets=[];
  if(page)sheets.push({text:page});
  for(const s of native)if(!page || !clean(page).includes(clean(s.text)))sheets.push({text:s.text});
  for(const s of images)sheets.push({text:s.text,visual:true});
  return sheets.map(sheet=>{
    const candidates=sheet.visual?images:native;
    const matches=excerpts(candidates,message,Math.max(6,candidates.length),true)
      .filter(m=>clean(sheet.text).includes(m.text));
    for(const hit of matches.slice()){
      if(/[►•▪●]/.test(hit.text)){
        matches.push(...hit.text.split(/[►•▪●]/).map(s=>({text:s.trim()})).filter(x=>x.text.length>1));
      }
    }
    const label=sheet.visual ? '<div class="quote-label">AI visual description</div>' : "";
    return '<section class="reader-context" dir="auto">'+label+documentBody(sheet.text,matches,esc)+'</section>';
  }).join("");
}
