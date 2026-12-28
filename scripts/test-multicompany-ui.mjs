import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";

const root=process.cwd();
const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,"http://127.0.0.1").pathname;
  if(pathname!=="/company-workspace.js"){res.writeHead(404).end();return;}
  res.writeHead(200,{"content-type":"text/javascript; charset=utf-8"});
  fs.createReadStream(path.join(root,"tools/theo-doi-chung-tu/company-workspace.js")).pipe(res);
});
await new Promise(resolve=>server.listen(4175,"127.0.0.1",resolve));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
const page=await browser.newPage();
const companies=[],workspaces=new Map();
let nextCompany=0,nextRevision=0;
try{
  await page.route("https://script.google.com/macros/s/FINHUB_TEST/exec",async route=>{
    const body=JSON.parse(route.request().postData()||"{}");
    let result={ok:true};
    if(body.action==="COMPANY_LIST") result={ok:true,companies:companies.map(c=>({...c}))};
    else if(body.action==="COMPANY_CREATE"){
      const id="CO-"+(++nextCompany),company={companyId:id,name:body.companyName,spreadsheetId:"SHEET-"+id,url:"https://docs.google.com/spreadsheets/d/SHEET-"+id+"/edit",status:"Hoạt động"};
      companies.push(company);result={ok:true,company};
    }else if(body.action==="WORKSPACE_SAVE"){
      workspaces.set(body.companyId,JSON.parse(JSON.stringify(body.workspace)));
      result={ok:true,revision:"REV-"+(++nextRevision),savedAt:"28/12/2026 14:00:00"};
    }else if(body.action==="WORKSPACE_LOAD"){
      result={ok:true,revision:"REV-REMOTE",workspace:workspaces.get(body.companyId)||null};
    }else if(body.action==="COMPANY_ARCHIVE"){
      const c=companies.find(x=>x.companyId===body.companyId);if(c)c.status="Đã lưu trữ";
    }else if(body.action==="COMPANY_RESTORE"){
      const c=companies.find(x=>x.companyId===body.companyId);if(c)c.status="Hoạt động";
    }else result={ok:false,message:"Unsupported "+body.action};
    await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(result)});
  });
  await page.addInitScript(()=>{
    localStorage.setItem("finhub_access_api_v1","https://script.google.com/macros/s/FINHUB_TEST/exec");
    localStorage.setItem("finhub_access_code_v1","TEST-ADMIN");
  });
  await page.goto("http://127.0.0.1:4175/");
  await page.setContent('<div id="companyWorkspaceBar"><select id="companyWorkspaceSelect"></select><button id="btnAddCompany">Thêm</button><button id="btnArchiveCompany">Lưu trữ</button><span id="companyWorkspaceStatus"></span></div>');
  await page.addScriptTag({url:"http://127.0.0.1:4175/company-workspace.js"});
  await page.evaluate(()=>{
    window.testState={suppliers:[],invoices:[],contracts:[{id:"LEGACY-1",totalValue:100}],dntts:[],payments:[],auditLog:[]};
    window.testStorageKey="finhub_ap_suite_clean_v2";
    window.testSheetId="";
    window.FinHubCompanyWorkspace.init({
      getState:()=>window.testState,
      setState:v=>{window.testState=v;},
      saveLocal:()=>localStorage.setItem(window.testStorageKey,JSON.stringify(window.testState)),
      loadLocal:key=>JSON.parse(localStorage.getItem(key)||'{"suppliers":[],"invoices":[],"contracts":[],"dntts":[],"payments":[],"auditLog":[]}'),
      setStorageKey:key=>{window.testStorageKey=key;},
      emptyState:()=>({suppliers:[],invoices:[],contracts:[],dntts:[],payments:[],auditLog:[]}),
      render:()=>{},
      setSheetId:id=>{window.testSheetId=id;}
    });
  });
  await page.locator("#btnAddCompany").click();
  await page.locator("#companyNewName").fill("Công ty A");
  await page.locator("#companyModalCreate").click();
  await page.waitForFunction(()=>document.querySelector("#companyWorkspaceStatus")?.textContent.includes("Công ty A"),{timeout:8000});
  assert.equal(companies.length,1);
  const first=companies[0].companyId;
  assert.equal(workspaces.get(first).contracts[0].id,"LEGACY-1","first company should receive legacy local data");
  assert.equal(await page.evaluate(()=>window.testSheetId),"SHEET-"+first);
  await page.evaluate(()=>{
    window.testState.contracts[0].totalValue=999;
    window.FinHubCompanyWorkspace.scheduleSave();
  });
  await page.waitForTimeout(1600);
  assert.equal(workspaces.get(first).contracts[0].totalValue,999,"company edits should sync");
  await page.locator("#btnAddCompany").click();
  await page.locator("#companyNewName").fill("Công ty B");
  await page.locator("#companyModalCreate").click();
  await page.waitForFunction(()=>document.querySelector("#companyWorkspaceStatus")?.textContent.includes("Công ty B"),{timeout:8000});
  assert.equal(companies.length,2);
  const second=companies[1].companyId;
  assert.equal(workspaces.get(second).contracts.length,0,"new company must start empty, not copy another company's data");
  await page.evaluate(()=>{
    window.testState.contracts.push({id:"B-ONLY",totalValue:200});
    window.FinHubCompanyWorkspace.scheduleSave();
  });
  await page.waitForTimeout(1600);
  await page.locator("#companyWorkspaceSelect").selectOption(first);
  await page.waitForFunction(()=>window.testState.contracts.some(c=>c.id==="LEGACY-1")&&window.testState.contracts[0].totalValue===999,{timeout:8000});
  assert.equal(await page.evaluate(()=>window.testSheetId),"SHEET-"+first);
  await page.locator("#companyWorkspaceSelect").selectOption(second);
  await page.waitForFunction(()=>window.testState.contracts.some(c=>c.id==="B-ONLY"),{timeout:8000});
  await page.locator("#btnArchiveCompany").click();
  page.once("dialog",d=>d.accept());
  await page.waitForFunction(()=>document.querySelector("#companyWorkspaceStatus")?.textContent.includes("Đã lưu trữ"),{timeout:8000});
  assert.equal(companies.find(c=>c.companyId===second).status,"Đã lưu trữ");
  assert.ok(workspaces.get(second).contracts.some(c=>c.id==="B-ONLY"),"archiving must preserve company data");
  await page.locator("#companyWorkspaceSelect").selectOption("archived:"+second);
  page.once("dialog",d=>d.accept());
  await page.waitForFunction(()=>document.querySelector("#companyWorkspaceStatus")?.textContent.includes("Công ty B"),{timeout:8000});
  assert.equal(companies.find(c=>c.companyId===second).status,"Hoạt động");
  assert.ok(workspaces.get(second).contracts.some(c=>c.id==="B-ONLY"),"restoring must retain archived data");
  console.log("PASS: legacy-data migration, company isolation, automatic Sheet selection, save/load switching, archive preservation and restore.");
}finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
