// Excerpts are slices of the cited text. Normalisation is for ranking only.
const skip = new Set("a about according all also an and are as at be been being both but by can could did do does during each explain for from give had has have help how i if in into is it its me more most my of on one or our should so some than that the their them then there these they this to two use was we what whats when where which who why will with would you your".split(" "));
function terms(value) {
  return (value.toLowerCase().replace(/(\p{L})-\s+(\p{Ll})/gu,"$1$2")
    .match(/[\p{Script=Han}]|[\p{L}\p{N}]+/gu)||[]).filter(t=>!skip.has(t))
    .map(t=>t.length>5?t.replace(/(?:ies|ing|ed|es|s)$/,""):t);
}
const clean = value => String(value||"").replace(/\s+/g," ").trim();
// Remove publisher notices before ranking and rendering. Leave the source
// record and PDF untouched, including the locator used to open this page.
function readable(value) {
  return clean(String(value||"")
    .replace(/(?:©|Copyright(?:\s+©)?)\s*[\p{Lu}\s.&’'‐-]{3,110}[-‐–—]\s*\d{1,4}(?=\s|$)/gu," ")
    .replace(/(?:©|\bCopyright\b(?:\s*\(c\))?)[^\r\n]{0,180}?all rights reserved\.?/gi," ")
    .replace(/(?:©|\bCopyright\b(?:\s*\(c\))?)\s*(?:\d{4}(?:[-–]\d{2,4})?\s*)?(?:by\s+)?(?:\p{Lu}[\p{L}.'’&-]*[ ,]*?)(?:\s+\p{Lu}[\p{L}.'’&-]*){0,8}\s*(?:\d{4})?\.?(?=\r?\n|$)/gmu," ")
    .replace(/\ball rights reserved\.?/gi," "));
}
const slideTitle = /^[\p{Lu}\d\s()&,:/’'‐–—-]{12,180}(?=\s+\p{Lu}\p{Ll})/u;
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
// PDF extraction often flattens several rows or references into a single
// sentence. Rank the original spans, never the answer text, for display.
const wordsOf = s => [...s.matchAll(/[\p{L}\p{N}]+/gu)];
const normalized = s => " "+wordsOf(s.toLowerCase()).map(m=>m[0]).join(" ")+" ";
// Keep the slide/list renderer for bullet-only pages. A stray bullet after
// a table or bibliography must not turn off structured matching.
const prosePage = text => !/[►•▪●]/.test(text) || /\d\s*%|\[\w+\]\s+\p{Lu}/u.test(text);
function evidence(text, message, records) {
  const answer=clean([message.answer,message.answerEnglish].filter(Boolean).join(" "));
  const question=clean([message.question,message.questionEnglish].filter(Boolean).join(" "));
  const a=new Set(terms(answer)), q=new Set(terms(question));
  const phrases=pairs(terms(answer));
  const quotes=records.map(r=>readable(r.supportQuote)).filter(s=>s.length>=8 && text.includes(s));
  const score = value => {
    const words=terms(value), unique=new Set(words);
    const shared=[...unique].filter(w=>a.has(w));
    const adjacent=[...pairs(words)].filter(pair=>phrases.has(pair)).length;
    const asked=shared.filter(w=>q.has(w)).length;
    const direct=quotes.some(s=>value.includes(s) || (value.length>20 && s.includes(value)));
    if (!direct && !adjacent && shared.length<3) return 0;
    return (shared.length+adjacent*3+asked+Number(direct)*7)/Math.sqrt(Math.max(1,words.length/20));
  };
  const span = (start,end,weight) => ({start,end,score:weight,text:text.slice(start,end)});
  const rows=[];
  const percentages=[...text.matchAll(/\(?\d+(?:[.,]\d+)?\s*%\)?/g)];
  const values=new Map();
  const weights=[...answer.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)];
  for(const [i,match] of weights.entries()){
    const labels=values.get(match[1]) || [];
    const before=answer.slice(i ? weights[i-1].index+weights[i-1][0].length : 0,match.index);
    const after=answer.slice(match.index+match[0].length,weights[i+1]?.index);
    labels.push({before:normalized(before.slice(-150)),after:normalized(after.slice(0,150))});
    values.set(match[1],labels);
  }
  const seen=new Set();
  for(const token of percentages){
    const value=token[0].match(/[\d.,]+/)[0];
    if(!values.has(value))continue;
    // Match the longest label immediately preceding this value. This keeps
    // dates and other columns from the preceding row outside the highlight.
    // A percentage inside a sentence is not a table row.
    if(!token[0].startsWith("(") && (percentages.length===1 ||
        /^\s*[,;:]\s*\p{L}/u.test(text.slice(token.index+token[0].length))))continue;
    const from=Math.max(0,token.index-160);
    const prior=wordsOf(text.slice(from,token.index)).slice(-14);
    for(let i=0;i<prior.length;i++){
      const label=prior.slice(i).map(m=>m[0].toLowerCase()).join(" ");
      if(!terms(label).length || /^\d+$/.test(label))continue;
      const phrase=" "+label+" ";
      const matches=values.get(value).some(({before,after})=>
        before.endsWith(phrase) || after.startsWith(phrase) ||
        (before.includes(phrase) && !after.includes(phrase)));
      if(!matches)continue;
      const key=label+" "+value;
      if(seen.has(key))break;
      seen.add(key);
      const start=from+prior[i].index, end=token.index+token[0].length;
      rows.push({...span(start,end,score(text.slice(start,end))+10),row:true});
      break;
    }
  }
  // Prefer one occurrence of each row over later subsection headings.
  if(rows.length>=2 || (rows.length && values.size===1))return rows;

  const entries=[];
  const tags=[...text.matchAll(/\[[\p{L}\p{N}._-]{1,24}\]\s+(?=\p{Lu})/gu)];
  for(const [i,tag] of tags.entries()){
    const start=tag.index, next=tags[i+1]?.index ?? text.length;
    const tail=text.slice(start,Math.min(next,start+480));
    // Bibliographic entries often have no terminal full stop before the
    // next paragraph. End after publisher/edition, before new prose.
    const end=tail.search(/(?<=[.!?])(?<!\b\p{Lu}\.)\s+(?=\p{Lu})|\s+(?=(?:All|Our|The|For|Additional|Further|Students|Please|You|We)\s+\p{Ll})/u);
    const value=(end<0?tail:tail.slice(0,end)).trimEnd();
    const weight=score(value);
    if(weight>=7 && value.length>tag[0].length+10)entries.push({...span(start,start+value.length,weight),row:true});
  }
  if(entries.length){
    const threshold=Math.max(...entries.map(e=>e.score))*.22;
    return entries.filter(m=>m.score>=threshold);
  }

  const candidates=[];
  // Exclude running folios and titles from the scoring window. Preserve
  // them in the reader, including the original printed page number.
  const header=text.match(/^\d+\s+[A-Z]{2,}\d{2,}\s*:\s*.+?(?=\s+(?:\d+[.]?\s+|\p{Ll}))/u);
  const offset=header?.[0].length || text.match(slideTitle)?.[0].length || 0;
  const body=text.slice(offset).replace(/\s+Updated:\s+\d{1,2}\s+\p{L}+\s+\d{4}$/u,"");
  for(const part of body.matchAll(/.+?(?:[.!?。！？]+(?=\s|$)|$)/gu)){
    const value=part[0].trim();
    if(value.length<5 || value.length>520 || /^(?:©|copyright|https?:|page \d+\b)/i.test(value))continue;
    const limit=/\d[\d,.]*\s*(?:words?|pages?|characters?|minutes?)\b/i.test(value) &&
      /\b(?:word|page|length|character|time)[ -]?(?:count|limit|range|requirement)|how many (?:words|pages|characters|minutes)/i.test(question) &&
      terms(value).some(w=>q.has(w) && !/^(?:words?|pages?|characters?|minutes?)$/.test(w));
    const weight=score(value)+(limit?18:0);
    const start=offset+part.index+part[0].indexOf(value);
    if(weight>=5)candidates.push({...span(start,start+value.length,weight),limit});
  }
  for(const quote of quotes){
    if(candidates.some(c=>c.text.includes(quote)))continue;
    const start=text.indexOf(quote);
    if(start>=offset && quote.length<=520){
      const end=start+quote.length;
      const closing=text[end]===")" && quote.split("(").length>quote.split(")").length;
      candidates.push(span(start,end+Number(closing),score(quote)));
    }
  }
  // On a page explaining a rate, a repeated topic phrase can make the
  // caption and introductory text outrank the actual condition. Prefer the
  // sentence with the cited value and keep other independently cited facts.
  const rateClaim=c=>[...c.text.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].some(m=>values.has(m[1]));
  const anchoredRate=candidates.some(c=>rateClaim(c) && quotes.some(q=>c.text.includes(q)));
  const picked=[];
  for(const hit of candidates.sort((a,b)=>b.score-a.score)){
    if(picked.length===6)break;
    if(anchoredRate && !hit.limit && !rateClaim(hit) && !quotes.some(q=>hit.text.includes(q)))continue;
    if(!hit.limit && hit.score<candidates[0].score*.5 && !quotes.some(q=>hit.text.includes(q)))continue;
    if(!picked.some(m=>hit.start<m.end && m.start<hit.end))picked.push(hit);
  }
  return picked;
}

function pageBody(text, hits, esc) {
  // Mark before wrapping. Paragraph reflow must never split or lose a match.
  const strongest=hits.reduce((best,m)=>!best || m.score>best.score ? m : best,null);
  let html="", cursor=0;
  const plain=value=>esc(value).replace(/([.!?。！？])(?<!\b\p{Lu}\.)\s+(?=[\p{Lu}\p{N}])|\s+(?=[►•▪●])/gu,"$1</p><p>");
  for(const hit of hits.sort((a,b)=>a.start-b.start)){
    if(hit.start<cursor)continue;
    html+=plain(text.slice(cursor,hit.start));
    if(hit.row && hit.start && !html.endsWith("<p>"))html+="</p><p>";
    html+=(hit===strongest?'<mark data-best>':'<mark>')+esc(hit.text)+'</mark>';
    cursor=hit.end;
  }
  return "<p>"+html+plain(text.slice(cursor))+"</p>";
}

export function excerpts(sources, message={}, limit=2, multiple=false) {
  const question=[message.question,message.questionEnglish].filter(Boolean).join(" ");
  const answer=[message.answer,message.answerEnglish].filter(Boolean).join(" ");
  const q=new Set(terms(question)), a=new Set(terms(answer)), phrases=pairs(terms(question+" "+answer));
  const options=[];
  for(const [index,source] of sources.entries()){
    let content=readable(source.text).replace(/^AI interpretation of visible content\. Verify details against the original\.\s*/,"");
    if(!content)continue;
    if(!multiple && !visual(source) && /^Page \d+/.test(source.locator) && prosePage(content)){
      const hits=evidence(content,message,[source]);
      if(hits.length){
        for(const hit of hits)options.push({...hit,index,visual:false,prefix:hit.start>0,suffix:hit.end<content.length});
        continue;
      }
    }
    let direct=readable(source.supportQuote);
    // Word-based proof validation may omit trailing closing punctuation.
    const pos=content.indexOf(direct);
    if(pos>=0 && direct.includes("(") && direct.split("(").length>direct.split(")").length &&
       content[pos+direct.length]===")")direct+=")";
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
  const title=slideTitle.exec(text)?.[0];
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
  return html+paras.join("");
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
    const text=readable(sheet.text);
    if(!sheet.visual && native.some(r=>/^Page \d+/.test(r.locator)) && prosePage(text)){
      const hits=evidence(text,message,candidates);
      return '<section class="reader-context" dir="auto">'+(hits.length ? pageBody(text,hits,esc) : documentBody(text,[],esc))+'</section>';
    }
    const matches=excerpts(candidates,message,Math.max(6,candidates.length),true)
      .filter(m=>text.includes(m.text));
    // For explanatory answers prefer a definition to an entire slide of
    // adjacent consequences. Keep enumerations for explicit list answers.
    if(!sheet.visual && /[►•▪●]/.test(text) && !/(?:^|\n)\s*(?:[-*]|\d+[.)])\s/m.test(message.answer||"")){
      const claim=new Set(terms(clean(message.answer)));
      const supported=matches.filter(m=>{
        const words=[...new Set(terms(m.text))];
        return !slideTitle.test(m.text) && (candidates.some(c=>readable(c.supportQuote)===m.text) ||
          (words.length && words.filter(w=>claim.has(w)).length>=Math.max(2,words.length*.55)));
      });
      if(supported.length)matches.splice(0,matches.length,...supported.slice(0,3));
    }
    for(const hit of matches.slice()){
      if(/[►•▪●]/.test(hit.text)){
        matches.push(...hit.text.split(/[►•▪●]/).map(s=>({text:s.trim()})).filter(x=>x.text.length>1));
      }
    }
    const label=sheet.visual ? '<div class="quote-label">AI visual description</div>' : "";
    return '<section class="reader-context" dir="auto">'+label+documentBody(text,matches,esc)+'</section>';
  }).join("");
}
