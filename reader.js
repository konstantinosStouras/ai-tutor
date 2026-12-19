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
export function excerpts(sources, message={}, limit=2) {
  const question=[message.question,message.questionEnglish].filter(Boolean).join(" ");
  const answer=[message.answer,message.answerEnglish].filter(Boolean).join(" ");
  const q=new Set(terms(question)), a=new Set(terms(answer)), phrases=pairs(terms(question+" "+answer));
  const options=[];
  for(const [index,source] of sources.entries()){
    const content=clean(source.text).replace(/^AI interpretation of visible content\. Verify details against the original\.\s*/,"");
    if(!content)continue;
    const sentences=content.split(/(?<=[.!?。！？])\s+(?=[\p{Lu}\p{N}“‘"'(])|(?<=[。！？])(?=\S)|\s+(?=[►•])/u);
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
        if(snippet.length<30)score-=2;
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
    if(picked.some(p=>p.index===c.index || p.text.includes(c.text)||c.text.includes(p.text)))continue;
    if(picked.length && c.score<=0)continue;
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
