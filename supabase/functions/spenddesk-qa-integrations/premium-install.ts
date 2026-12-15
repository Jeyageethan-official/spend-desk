/** GS6.6 staging planner. No remote calls; initial installation only.
 * Existing premium tabs are deliberately rejected until ownership and refresh
 * semantics are implemented and tested. Never delete or replace user tabs. */
import type {Transaction,LendItem} from './finance.ts';
import {MIRROR_TABS,buildSheetsPreview} from './mirror.ts';
import {PREMIUM_TABS,newPremiumTab,checkRequestBudget} from './premium-format.ts';
import {dashboardInitialRequests} from './premium-dashboard.ts';
import {transactionsInitialRequests} from './premium-transactions.ts';
import {salaryInitialRequests} from './premium-salary.ts';
import {lendingInitialRequests} from './premium-lending.ts';
import {CALC_TAB,dashboardKpiBindings} from './premium-bindings.ts';
import {planCalculationRefresh} from './premium-refresh.ts';
import {dashboardFilterRequests,salaryFilterRequests} from './premium-filters.ts';
import {salaryKpiBindings,salaryHistoryBindings} from './premium-salary-bindings.ts';
type Workspace={transactions:Transaction[];lendItems:LendItem[]};
type Sheet={properties:{sheetId:number;title:string;hidden?:boolean;gridProperties?:{rowCount:number;columnCount:number}}};
export function planPremiumInstallation(w:Workspace,sheets:Sheet[],today:string,syncedAt:string){
 if(!Array.isArray(sheets))throw Error('invalid_sheet_metadata');
 const ids=new Set(sheets.map(s=>s.properties.sheetId)),titles=new Set(sheets.map(s=>s.properties.title.toLowerCase()));
 if(ids.size!==sheets.length||titles.size!==sheets.length)throw Error('ambiguous_sheet_metadata');
 for(const [i,title] of MIRROR_TABS.entries())if(!sheets.some(s=>s.properties.sheetId===100+i&&s.properties.title===title))throw Error('managed_tab_missing');
 for(const t of PREMIUM_TABS)if(ids.has(t.sheetId)||titles.has(t.title.toLowerCase()))throw Error('premium_tab_conflict_or_existing');
 if(ids.has(CALC_TAB.sheetId)||titles.has(CALC_TAB.title.toLowerCase()))throw Error('calculation_tab_conflict');
 const helper={...CALC_TAB,hidden:true,gridProperties:{rowCount:1000,columnCount:34}};
 const refresh=planCalculationRefresh(w,helper,today);
 const preview=buildSheetsPreview(w);if(preview.warnings.length)throw Error('ledger_review');
 const plans=[dashboardInitialRequests(w,'All time',today,syncedAt),transactionsInitialRequests(w,syncedAt),salaryInitialRequests(w,today.slice(0,7),Number(today.slice(0,4)),today,syncedAt),lendingInitialRequests(w,today,syncedAt)];
 const requests:unknown[]=[];
 let cells=0;
 for(const s of sheets){const g=s.properties.gridProperties;if(!g||!Number.isSafeInteger(g.rowCount)||!Number.isSafeInteger(g.columnCount)||g.rowCount<=0||g.columnCount<=0)throw Error('invalid_existing_grid');cells+=g.rowCount*g.columnCount;}
 for(const [i,t] of PREMIUM_TABS.entries()){
  cells+=plans[i].rowCount*t.widths.length;
  requests.push(newPremiumTab(t,plans[i].rowCount));
 }
 // Include the authoritative snapshot in the same atomic batch as the new reports.
 for(const [i,t] of preview.tabs.entries()){
  const id=100+i,g=sheets.find(s=>s.properties.sheetId===id)!.properties.gridProperties!;
  const r=Math.max(g.rowCount,t.rows.length),c=Math.max(g.columnCount,t.rows[0].length);
  if(r*c>2000000||r>100000||c>100)throw Error('grid_limit');
  cells+=r*c-g.rowCount*g.columnCount;
  if(r!==g.rowCount||c!==g.columnCount)requests.push({updateSheetProperties:{properties:{sheetId:id,gridProperties:{rowCount:r,columnCount:c}},fields:'gridProperties(rowCount,columnCount)'}});
  requests.push({updateCells:{range:{sheetId:id,startRowIndex:0,endRowIndex:r,startColumnIndex:0,endColumnIndex:c},rows:t.rows.map(row=>({values:row.map(value=>({userEnteredValue:typeof value==='number'?{numberValue:value}:typeof value==='boolean'?{boolValue:value}:{stringValue:value}}))})),fields:'userEnteredValue'}});
 }
 cells+=refresh.rowCount*34;
 if(cells>10000000)throw Error('spreadsheet_grid_limit');
 requests.push({addSheet:{properties:{...CALC_TAB,hidden:true,gridProperties:{rowCount:refresh.rowCount,columnCount:34}}}});
 for(const p of plans)requests.push(...p.requests);
 // Refresh planner assumes its initial grid; creation already allocates final size.
 requests.push(...refresh.requests.filter((r:any)=>!r.updateSheetProperties));
 requests.push(...dashboardFilterRequests(today,CALC_TAB.sheetId),...salaryFilterRequests(refresh.firstMonth,today),...dashboardKpiBindings(),...salaryKpiBindings(),...salaryHistoryBindings());
 for(const [i] of MIRROR_TABS.entries())requests.push({updateSheetProperties:{properties:{sheetId:100+i,hidden:true},fields:'hidden'}});
 checkRequestBudget(requests);
 return {requests,templateVersion:1,mode:'initial_install_only' as const};
}
