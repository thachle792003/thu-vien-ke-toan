import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

let uuid = 0;
class Range {
  constructor(sheet, row, col, rows = 1, cols = 1) { Object.assign(this,{sheet,row,col,rows,cols}); }
  getValues() {
    return Array.from({length:this.rows},(_,r)=>Array.from({length:this.cols},(_,c)=>this.sheet.rows[this.row-1+r]?.[this.col-1+c] ?? ""));
  }
  setValues(values) {
    values.forEach((line,r)=>line.forEach((value,c)=>this.sheet.put(this.row-1+r,this.col-1+c,value)));
    return this;
  }
  setValue(value) { this.sheet.put(this.row-1,this.col-1,value); return this; }
  setFontWeight() { return this; }
}
class Sheet {
  constructor(name) { this.name=name; this.rows=[]; }
  getName(){return this.name;}
  setName(name){this.name=name;}
  getLastRow(){return this.rows.length;}
  getLastColumn(){return Math.max(1,...this.rows.map(r=>r.length));}
  getDataRange(){return new Range(this,1,1,Math.max(1,this.getLastRow()),this.getLastColumn());}
  getRange(row,col,rows=1,cols=1){return new Range(this,row,col,rows,cols);}
  appendRow(row){this.rows.push([...row]);}
  setFrozenRows(){}
  put(r,c,v){while(this.rows.length<=r)this.rows.push([]);this.rows[r][c]=v;}
  deleteRow(row){this.rows.splice(row-1,1);}
}
class Spreadsheet {
  constructor(id,name){this.id=id;this.name=name;this.sheets=[new Sheet("Sheet1")];}
  getId(){return this.id;}
  getUrl(){return "https://docs.google.com/spreadsheets/d/"+this.id+"/edit";}
  getSheets(){return this.sheets;}
  getSheetByName(name){return this.sheets.find(s=>s.name===name)||null;}
  insertSheet(name){const s=new Sheet(name);this.sheets.push(s);return s;}
}
const db=new Map();
let nextId=0;
const props=new Map();
const sandbox={
  console,
  Date,
  JSON,
  Math,
  String,
  Number,
  Array,
  Object,
  isNaN,
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v)})},
  SpreadsheetApp:{
    create:name=>{const s=new Spreadsheet("SHEET-"+(++nextId),name);db.set(s.id,s);return s;},
    openById:id=>{const s=db.get(id);if(!s)throw new Error("Unknown spreadsheet "+id);return s;}
  },
  Utilities:{getUuid:()=>String(++uuid).padStart(8,"0")+"-0000-0000-0000-000000000000",formatDate:(value)=>new Date(value).toISOString()},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
  ContentService:{MimeType:{JSON:"JSON"},createTextOutput:content=>({content,setMimeType(){return this;}})},
  Session:{getScriptTimeZone:()=>"Asia/Ho_Chi_Minh"},
  Logger:{log(){}}
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync("Code_Access.gs","utf8"),sandbox,{filename:"Code_Access.gs"});
const setup=sandbox.setupAccessControl();
assert.ok(setup.initialAdminCode,"setup should create initial admin code");
function post(data){
  const raw=sandbox.doPost({postData:{contents:JSON.stringify(data)}});
  return JSON.parse(raw.content);
}
const code=setup.initialAdminCode;
const loginResult=post({action:"login",code});
assert.equal(loginResult.allowed,true,"admin login should work: "+JSON.stringify(loginResult));
const created=post({action:"COMPANY_CREATE",code,companyName:"Công ty Kiểm thử"});
assert.equal(created.ok,true,"company should be created");
const company=created.company;
assert.equal(company.status,"Hoạt động");
assert.ok(db.has(company.spreadsheetId),"a dedicated spreadsheet should be created");
let list=post({action:"COMPANY_LIST",code});
assert.equal(list.companies.length,1);
assert.equal(list.companies[0].companyId,company.companyId);
const workspace={suppliers:[{id:"SUP-1",name:"Nhà cung cấp A"}],contracts:[{id:"HD-01",totalValue:125000}],dntts:[],payments:[],auditLog:[{action:"Tạo hợp đồng"}],longText:"x".repeat(45000)};
const saved=post({action:"WORKSPACE_SAVE",code,companyId:company.companyId,workspace});
assert.equal(saved.ok,true,"workspace should save");
assert.equal(saved.chunks,2,"large workspace should be split into multiple safe cell chunks");
const loaded=post({action:"WORKSPACE_LOAD",code,companyId:company.companyId});
assert.equal(JSON.stringify(loaded.workspace),JSON.stringify(workspace),"workspace should round-trip without changes");
let expectedRevision=saved.revision;
for(let i=1;i<=7;i++){
  const next={...workspace,contracts:[{id:"HD-"+i,totalValue:125000+i}]};
  const result=post({action:"WORKSPACE_SAVE",code,companyId:company.companyId,workspace:next,expectedRevision});
  assert.equal(result.ok,true,"new revision should save");
  expectedRevision=result.revision;
}
const stale=post({action:"WORKSPACE_SAVE",code,companyId:company.companyId,workspace,expectedRevision:saved.revision});
assert.equal(stale.conflict,true,"stale clients must not overwrite a newer workspace");
const sheet=db.get(company.spreadsheetId).getSheetByName("Dữ liệu đồng bộ");
const savedRevisions=sheet.getRange(2,1,sheet.getLastRow()-1,sheet.getLastColumn()).getValues().map(r=>String(r[0]));
assert.equal(new Set(savedRevisions).size,5,"only five newest workspace revisions should be retained");
const latest=post({action:"WORKSPACE_LOAD",code,companyId:company.companyId});
assert.equal(latest.workspace.contracts[0].id,"HD-7","latest workspace revision must remain readable");
const registry=db.get(props.get("SHEET_ID")).getSheetByName("Danh mục công ty");
const createdAt=registry.getRange(2,7).getValues()[0][0];
assert.equal(post({action:"COMPANY_ARCHIVE",code,companyId:company.companyId}).status,"Đã lưu trữ");
assert.equal(post({action:"WORKSPACE_LOAD",code,companyId:company.companyId}).ok,false,"archived company must not load");
assert.equal(post({action:"COMPANY_RESTORE",code,companyId:company.companyId}).status,"Hoạt động");
assert.equal(registry.getRange(2,7).getValues()[0][0],createdAt,"archive/restore must preserve creation date");
assert.equal(JSON.stringify(post({action:"WORKSPACE_LOAD",code,companyId:company.companyId}).workspace),JSON.stringify(latest.workspace),"restore must preserve the latest saved sheet data");
const second=post({action:"admin_add",code,name:"Người dùng khác",role:"Người dùng"});
assert.ok(second.accessCode);
assert.equal(post({action:"COMPANY_LIST",code:second.accessCode}).companies.length,0,"another user must not see this company");
assert.equal(post({action:"WORKSPACE_LOAD",code:second.accessCode,companyId:company.companyId}).ok,false,"another user must not read this company's data");
console.log("PASS: private company registry, dedicated spreadsheet creation, workspace save/load round-trip, archive/restore preservation, and per-access-code isolation.");
