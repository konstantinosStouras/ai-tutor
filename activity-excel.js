import "./exceljs-4.4.0.min.js";

// Keep user text literal, including formula-like strings. Split only when a
// response would exceed Excel's cell length or line-break limits.
function parts(value) {
  const text = String(value ?? "").replace(/\r\n?/g,"\n");
  if (text.length <= 30000 && text.split("\n",251).length <= 250) return [text];
  const chunks = [""];
  let breaks = 0;
  for (const char of text) {
    if (chunks.at(-1).length+char.length > 30000 || breaks >= 250) {
      chunks.push("");
      breaks = 0;
    }
    chunks[chunks.length-1] += char;
    if (char === "\n") breaks++;
  }
  return chunks;

}

export async function activityWorkbook(title, day, end, students) {
  const book = new globalThis.ExcelJS.Workbook();
  const dates = day === end ? day : day+" to "+end;
  const fill = argb => ({type:"pattern",pattern:"solid",fgColor:{argb}});
  function sheet(name,headers,widths) {
    const ws = book.addWorksheet(name,{views:[{state:"frozen",ySplit:3,showGridLines:false}]});
    ws.columns = widths.map(width=>({width}));
    for (const [i,text] of [title,dates+" (UTC)"].entries()) {
      ws.mergeCells(i+1,1,i+1,headers.length);
      const cell = ws.getCell(i+1,1);
      cell.value = text;
      cell.font = {name:"Calibri",size:i ? 11 : 14,bold:!i,color:{argb:"FF103C2C"}};
      cell.fill = fill("FFE5EFE8");
      cell.alignment = {vertical:"middle",wrapText:true,indent:1};
      ws.getRow(i+1).height = i ? 23 : 36;
    }
    const header = ws.addRow(headers);
    header.height = 25;
    header.eachCell(c=>{
      c.font = {name:"Calibri",bold:true,color:{argb:"FFFFFFFF"},size:11};
      c.fill = fill("FF103C2C");
      c.alignment = {vertical:"middle",indent:1};
    });
    return values=>{
      const row = ws.addRow(values);
      let lines = 1;
      row.eachCell((c,col)=>{
        c.alignment = {vertical:"top",wrapText:true};
        if (row.number%2===0) c.fill = fill("FFF2F7F4");
        if (c.value instanceof Date) c.numFmt = "yyyy-mm-dd hh:mm:ss";
        if (typeof c.value==="string") {
          lines = Math.max(lines,c.value.split("\n").reduce((n,s)=>n+Math.max(1,Math.ceil(s.length/(widths[col-1]*0.8))),0));
        }
      });
      row.height = Math.min(405,lines*16+7);
      ws.autoFilter = {from:{row:3,column:1},to:{row:row.number,column:headers.length}};
    };
  }
  const summary = sheet("Students",["Student no.","Student name","Questions","Tutor access (all time)","Question activity","First access (UTC)","Last access (UTC)"],[18,40,19,30,46,27,27]);
  const detail = sheet("Questions and answers",["Student no.","Student name","Asked (UTC)","Question no.","Question","Tutor answer","Practice example","Status","Part"],[18,27,25,19,45,75,44,19,12]);
  const accessDate = stamp => Number.isFinite(stamp) ? new Date(Math.floor(stamp/1000)*1000) : null;
  students.forEach(({name,exchanges,activity,firstAccessAt,lastAccessAt},i)=>{
    const access = exchanges.length || activity==="visited" || activity==="outside" ? "Signed in to tutor"
      : activity==="noAccess" ? "No recorded tutor access" : "Unavailable";
    const participation = exchanges.length ? "Asked during selected dates"
      : activity==="outside" ? "Asked only outside selected dates" : "No recorded questions";
    summary([i+1,name,exchanges.length,access,participation,accessDate(firstAccessAt),accessDate(lastAccessAt)]);
    exchanges.forEach((r,j)=>{
      const fields = [r.question,r.answer,r.example].map(parts);
      const count = Math.max(...fields.map(f=>f.length));
      for (let k=0;k<count;k++) {
        detail([i+1,name,new Date(r.at),j+1,...fields.map(f=>f[k] || ""),r.status,count>1 ? (k+1)+" of "+count : ""]);
      }
    });
  });
  return book.xlsx.writeBuffer({useSharedStrings:false});
}
