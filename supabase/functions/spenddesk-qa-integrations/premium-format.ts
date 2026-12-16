/** GS6.1: Pure Google Sheets formatting primitives. No API calls or workspace writes. */
export const PREMIUM_TEMPLATE_VERSION=2;
export const PREMIUM_TABS=[
 {title:'Dashboard',sheetId:200,widths:[24,...Array(18).fill(72),24]},
 {title:'Transactions',sheetId:201,widths:[24,100,80,115,145,240,125,110,120,120,130,130,24]},
 {title:'Salary',sheetId:202,widths:[24,...Array(18).fill(72),24]},
 {title:'Lend & Borrow',sheetId:203,widths:[24,180,120,230,115,125,125,125,120,110,24]},
] as const;
export type PremiumTab=typeof PREMIUM_TABS[number];
export type ReportCell=string|number|boolean|null;
type Color={red:number;green:number;blue:number};
export function rgb(hex:string):Color{
 if(!/^#[0-9a-f]{6}$/i.test(hex))throw Error('invalid_color');
 return {red:parseInt(hex.slice(1,3),16)/255,green:parseInt(hex.slice(3,5),16)/255,blue:parseInt(hex.slice(5,7),16)/255};
}
export const PALETTE={brand:rgb('#285C49'),paper:rgb('#FFFFFF'),surface:rgb('#EDF2EE'),text:rgb('#26372E'),muted:rgb('#687970'),green:rgb('#28634E'),red:rgb('#B34C4C'),redSurface:rgb('#F6EEEE'),blue:rgb('#527B96'),amber:rgb('#947344'),line:rgb('#DCE5DF'),group:rgb('#E0EBE3'),headerText:rgb('#CDE1D4')};
export const MONEY_FORMAT={type:'NUMBER',pattern:'"Rs "#,##0.00;-"Rs "#,##0.00;"—"'};
export function localSyncTime(iso:string){
 const date=new Date(iso);
 if(!Number.isFinite(date.valueOf()))throw Error('invalid_sync_timestamp');
 return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Colombo',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(date).replace(',',' ·')+' SLST';
}
export const DATE_FORMAT={type:'DATE',pattern:'dd mmm yyyy'};
type Range={sheetId:number;startRowIndex:number;endRowIndex:number;startColumnIndex:number;endColumnIndex:number};
export function grid(sheetId:number,r0:number,r1:number,c0:number,c1:number):Range{
 if(![sheetId,r0,r1,c0,c1].every(Number.isSafeInteger)||sheetId<0||r0<0||c0<0||r1<=r0||c1<=c0)throw Error('invalid_report_range');
 return {sheetId,startRowIndex:r0,endRowIndex:r1,startColumnIndex:c0,endColumnIndex:c1};
}
/** User text stays text, including leading =, +, - and @. */
export function literalCell(value:ReportCell){
 if(value===null)return {};
 if(typeof value==='number'){if(!Number.isFinite(value))throw Error('invalid_report_number');return {userEnteredValue:{numberValue:value}};}
 if(typeof value==='boolean')return {userEnteredValue:{boolValue:value}};
 return {userEnteredValue:{stringValue:value}};
}
export function reportRows(sheetId:number,r0:number,c0:number,rows:ReportCell[][]){
 if(!rows.length||!rows[0].length||rows.some(r=>r.length!==rows[0].length))throw Error('invalid_report_rows');
 return {updateCells:{range:grid(sheetId,r0,r0+rows.length,c0,c0+rows[0].length),rows:rows.map(r=>({values:r.map(literalCell)})),fields:'userEnteredValue'}};
}
export function formatRange(range:Range,format:Record<string,unknown>){
 return {repeatCell:{range,cell:{userEnteredFormat:format},fields:Object.keys(format).map(k=>'userEnteredFormat.'+k).join(',')}};
}
export function rowHeight(sheetId:number,startIndex:number,endIndex:number,pixelSize:number){
 if(![startIndex,endIndex,pixelSize].every(Number.isSafeInteger)||startIndex<0||endIndex<=startIndex||pixelSize<16||pixelSize>300)throw Error('invalid_row_height');
 return {updateDimensionProperties:{range:{sheetId,dimension:'ROWS',startIndex,endIndex},properties:{pixelSize},fields:'pixelSize'}};
}
export function premiumKpiHeights(){
 return [rowHeight(200,8,9,38),rowHeight(202,7,8,38),rowHeight(202,36,37,34)];
}
export function merge(range:Range){return {mergeCells:{range,mergeType:'MERGE_ALL'}};}
/** Only for verified NEW presentation tabs. Existing tabs require separate migration checks. */
export function newPremiumTab(tab:PremiumTab,rowCount=1000){
 const columnCount=tab.widths.length;
 if(!Number.isSafeInteger(rowCount)||rowCount<50||rowCount>100000||rowCount*columnCount>2000000)throw Error('invalid_report_grid');
 const frozenRowCount=tab.title==='Transactions'?6:0;
 return {addSheet:{properties:{title:tab.title,sheetId:tab.sheetId,gridProperties:{rowCount,columnCount,hideGridlines:true,frozenRowCount}}}};
}
export function baseFormatting(tab:PremiumTab,rowCount=1000){
 const sheetId=tab.sheetId,columnCount=tab.widths.length;
 if(!Number.isSafeInteger(rowCount)||rowCount<50||rowCount>100000||rowCount*columnCount>2000000)throw Error('invalid_report_grid');
 return [
  formatRange(grid(sheetId,0,rowCount,0,columnCount),{backgroundColor:PALETTE.paper,textFormat:{fontFamily:'Arial',fontSize:10,foregroundColor:PALETTE.text},verticalAlignment:'MIDDLE',wrapStrategy:'CLIP'}),
  ...tab.widths.map((pixelSize,startIndex)=>({updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex,endIndex:startIndex+1},properties:{pixelSize},fields:'pixelSize'}})),
  rowHeight(sheetId,0,rowCount,28)
 ];
}
/** A common two-line brand header matching all approved statements. */
export function brandHeader(tab:PremiumTab,subtitle:string,syncedAt:string){
 const id=tab.sheetId,end=tab.widths.length-1,split=end-3;
 return [
  rowHeight(id,1,2,38),rowHeight(id,2,3,26),
  merge(grid(id,1,2,1,split)),merge(grid(id,2,3,1,split)),
  merge(grid(id,1,2,split,end)),merge(grid(id,2,3,split,end)),
  formatRange(grid(id,1,3,1,end),{backgroundColor:PALETTE.brand,textFormat:{fontFamily:'Arial',fontSize:10,foregroundColor:PALETTE.headerText},verticalAlignment:'MIDDLE'}),
  formatRange(grid(id,1,2,1,split),{textFormat:{fontFamily:'Arial',fontSize:22,bold:true,foregroundColor:PALETTE.paper}}),
  formatRange(grid(id,1,3,split,end),{horizontalAlignment:'RIGHT'}),
  reportRows(id,1,1,[['SpendDesk'],[subtitle]]),
  reportRows(id,1,split,[['LAST SYNCED'],[localSyncTime(syncedAt)]])
 ];
}
export function sectionHeading(range:Range){
 return formatRange(range,{textFormat:{fontFamily:'Arial',fontSize:13,bold:true,foregroundColor:PALETTE.text},borders:{bottom:{style:'SOLID',color:PALETTE.green}}});
}
export function tableHeader(range:Range){
 return formatRange(range,{backgroundColor:PALETTE.surface,textFormat:{fontFamily:'Arial',fontSize:10,bold:true,foregroundColor:PALETTE.green},verticalAlignment:'MIDDLE',wrapStrategy:'WRAP'});
}
export function numericRange(range:Range){
 return formatRange(range,{numberFormat:MONEY_FORMAT,horizontalAlignment:'RIGHT'});
}
export function checkRequestBudget(requests:unknown[],maxBytes=900000){
 if(new TextEncoder().encode(JSON.stringify({requests})).length>maxBytes)throw Error('premium_template_too_large');
}
