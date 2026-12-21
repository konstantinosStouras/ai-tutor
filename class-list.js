import "./exceljs-4.4.0.min.js";

const address = /^[^\s@,;]+@(?:ucdconnect|ucd)\.ie$/i;
function value(cell) {
  const v = cell.value;
  if (v?.hyperlink && /^mailto:/i.test(v.hyperlink)) return v.hyperlink.slice(7).split("?")[0].trim();
  return cell.text.trim();
}

export async function readRoster(file,limit=500) {
  if (!/\.xlsx$/i.test(file.name)) throw Error("Save the workbook as an .xlsx file first.");
  if (file.size > 5*1024*1024) throw Error("Choose a class list under 5 MB.");
  const book = new globalThis.ExcelJS.Workbook();
  try {
    await book.xlsx.load(await file.arrayBuffer());
  } catch {
    throw Error("Could not read the file. Choose an unprotected .xlsx workbook.");
  }
  const sheet = book.worksheets.find(s=>s.state==="visible" && s.actualRowCount);
  if (!sheet) throw Error("The workbook has no visible rows.");
  const people = [], seen = new Map();
  let columns;
  sheet.eachRow((row,number)=>{
    const cells = new Map();
    row.eachCell((cell,i)=>{
      const text = value(cell);
      if (text) cells.set(i,text);
    });
    if (!cells.size) return;
    if (!columns) {
      const find = pattern => [...cells].find(([,v])=>pattern.test(v.toLowerCase().replace(/[^a-z]/g,"")))?.[0];
      const email = find(/^(?:ucd|student|ucdstudent|studentucd|university|college)?email(?:address)?$/);
      const full = find(/^(?:student|studentname|name|fullname|studentfullname)$/);
      const first = find(/^(?:firstname|givenname|forename)$/);
      const last = find(/^(?:lastname|familyname|surname)$/);
      if (email && (full || (first && last))) {
        columns = {email,names:full ? [full] : [first,last]};
        return;
      }
      if (cells.size !== 2 || ![...cells.values()].some(v=>v.includes("@")))
        throw Error("Use Name and UCD email headers, or two columns with a name and email per row.");
      const keys = [...cells.keys()];
      if (cells.get(keys[0]).includes("@")) keys.reverse();
      columns = {email:keys[1],names:[keys[0]]};
    }
    const names = columns.names.map(i=>cells.get(i));
    const email = cells.get(columns.email)?.toLowerCase();
    if (!email && !names.some(Boolean)) return;
    const name = names.join(" ").replace(/\s+/g," ").trim();
    if (!names.every(Boolean) || name.length>120 || name.includes("@"))
      throw Error("Row "+number+" needs a student name.");
    if (!address.test(email)) throw Error("Row "+number+" needs an @ucdconnect.ie or @ucd.ie email.");
    if (seen.has(email)) throw Error("Rows "+seen.get(email)+" and "+number+" have the same email.");
    seen.set(email,number);
    people.push({name,email});
    if (people.length>limit) throw Error("The list exceeds the class size of "+limit+".");
  });
  if (!people.length) throw Error("No students found. Check the first worksheet.");
  return {sheet:sheet.name,people};
}

export async function downloadClassTemplate(classSize) {
  const book = new globalThis.ExcelJS.Workbook();
  const sheet = book.addWorksheet("Class list",{
    views:[{state:"frozen",ySplit:1,showGridLines:false,activeCell:"A2"}]
  });
  const count = Number.isSafeInteger(classSize) && classSize > 0 ? classSize : 32;
  sheet.columns = [{header:"Name",width:40},{header:"UCD email",width:52}];
  sheet.getRow(1).height = 30;
  sheet.getRow(1).eachCell(cell=>{
    cell.fill = {type:"pattern",pattern:"solid",fgColor:{argb:"FF103C2C"}};
    cell.font = {name:"Calibri",size:12,bold:true,color:{argb:"FFFFFFFF"}};
    cell.alignment = {vertical:"middle",indent:1};
  });
  for (let i=2;i<=count+1;i++) {
    sheet.getRow(i).height = 22;
    for (const col of [1,2]) {
      const cell = sheet.getCell(i,col);
      cell.numFmt = "@";
      cell.alignment = {vertical:"middle",horizontal:"left",indent:1};
      cell.fill = {type:"pattern",pattern:"solid",fgColor:{argb:i%2 ? "FFF1F6F2" : "FFFFFFFF"}};
      cell.border = {bottom:{style:"thin",color:{argb:"FFD7E5DC"}}};
      cell.dataValidation = {
        type:"textLength",operator:"lessThanOrEqual",formulae:[col===1 ? 120 : 254],
        allowBlank:true,showInputMessage:true,
        promptTitle:col===1 ? "Full name" : "UCD email",
        prompt:col===1 ? "Enter one student per row. Leave unused rows blank." :
          "Use the student’s Google address ending in @ucdconnect.ie or @ucd.ie."
      };
    }
  }
  const bytes = await book.xlsx.writeBuffer();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
  link.download = "Class-list-template.xlsx";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
