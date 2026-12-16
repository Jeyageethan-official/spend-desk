import {grid,merge,formatRange,reportRows,rowHeight,PALETTE,MONEY_FORMAT} from './premium-format.ts';
import {salaryMonthKey} from './premium-filters.ts';

export const PRESENTATION_HELPER_COLUMNS=38;
type Chart={chartId:number;spec?:{basicChart?:{domains?:{domain?:{sourceRange?:{sources?:{sheetId:number;startColumnIndex?:number}[]}}}[]}}};
type Rule={booleanRule?:{condition?:{values?:{userEnteredValue?:string}[]}}};
export type PresentationSheet={properties:{sheetId:number};charts?:Chart[];conditionalFormats?:Rule[]};
function formula(id:number,row:number,column:number,formulaValue:string){
 return {updateCells:{range:grid(id,row,row+1,column,column+1),rows:[{values:[{userEnteredValue:{formulaValue}}]}],fields:'userEnteredValue'}};
}
const helperCol=(column:string)=>"'SD Calc v1'!$"+column+"$5:$"+column;
function chart(id:number){
 const salary=id===202,start=salary?36:34,count=salary?12:7;
 const source=(column:number)=>({sourceRange:{sources:[grid(204,0,count,column,column+1)]}});
 return {
  spec:{title:salary?'Salary received':'',altText:salary?'SpendDesk monthly salary trend':'SpendDesk spending by weekday',
   hiddenDimensionStrategy:'SHOW_ALL',backgroundColor:PALETTE.paper,
   basicChart:{chartType:'COLUMN',legendPosition:'NO_LEGEND',headerCount:0,
    domains:[{domain:source(start)}],series:[{series:source(start+1),targetAxis:'LEFT_AXIS',colorStyle:{rgbColor:PALETTE.green}}],
    axis:[{position:'BOTTOM_AXIS'},{position:'LEFT_AXIS',title:'LKR'}]}},
  position:{overlayPosition:{anchorCell:{sheetId:id,rowIndex:salary?40:24,columnIndex:salary?1:10},
   offsetXPixels:4,offsetYPixels:4,widthPixels:salary?1278:638,heightPixels:salary?331:245}}
 };
}
function chartRequests(id:number,sheets?:PresentationSheet[],correctedSource=false){
 const corrected=chart(id);
 if(!sheets)return [{addChart:{chart:corrected}}];
 const candidates=sheets.find(s=>s.properties.sheetId===id)?.charts?.filter(c=>
  c.spec?.basicChart?.domains?.some(d=>d.domain?.sourceRange?.sources?.some(source=>
   correctedSource?source.sheetId===204&&source.startColumnIndex===(id===202?36:34):source.sheetId===id)));
 if(candidates?.length!==1||!Number.isSafeInteger(candidates[0].chartId))throw Error('premium_chart_identity_unverified');
 const chartId=candidates[0].chartId;
 return [{updateChartSpec:{chartId,spec:corrected.spec}},
  {updateEmbeddedObjectPosition:{objectId:chartId,newPosition:corrected.position,fields:'anchorCell,offsetXPixels,offsetYPixels,widthPixels,heightPixels'}}];
}
function kpiBorders(){
 const requests:unknown[]=[];
 for(const [id,row] of [[200,7],[202,6]]){
  for(const [index,col] of [1,7,13].entries()){
   const range=grid(id,row,row+3,col,col+5);
   const color=id===200&&index===2||id===202&&index===1?PALETTE.red:PALETTE.green;
   requests.push(formatRange(range,{borders:{}}),
    {updateBorders:{range,top:{style:'SOLID_MEDIUM',colorStyle:{rgbColor:color}}}});
  }
 }
 return requests;
}
export function repairPremiumPresentation(sheets:PresentationSheet[]){
 return [...kpiBorders(),...chartRequests(200,sheets,true),...chartRequests(202,sheets,true)];
}
function chartSourceRequests(){
 const requests:unknown[]=[
  reportRows(204,0,34,['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(label=>[label])),
  reportRows(204,0,36,['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map(label=>[label]))
 ];
 for(let row=0;row<7;row++){
  const conditions='$A$5:$A,">="&$A$2,$A$5:$A,"<="&$B$2,$L$5:$L,'+(row+1);
  requests.push(formula(204,row,35,'=IF($C$2,SUMIFS($C$5:$C,'+conditions+')+SUMIFS($D$5:$D,'+conditions+'),NA())'));
 }
 for(let row=0;row<12;row++){
  const criteria=helperCol('N')+',VALUE(Salary!$Q$17),'+helperCol('O')+','+(row+1);
  requests.push(formula(204,row,37,'=IF(COUNTIFS('+criteria+')=0,"",SUMIFS('+helperCol('R')+','+criteria+'))'));
 }
 return requests;
}
export function premiumPresentationRequests(sheets?:PresentationSheet[]){
 const requests:unknown[]=[...chartSourceRequests(),...kpiBorders(),...chartRequests(200,sheets),...chartRequests(202,sheets)];
 for(const [id,start,end,left,right] of [[200,25,32,10,19],[202,41,53,1,3]]){
  requests.push({updateCells:{range:grid(id,start,end,left,right),rows:[],fields:'userEnteredValue'}});
 }
 for(const [id,row,start,end] of [[200,8,1,18],[200,19,10,18],[200,13,6,19],[200,14,6,19],[200,15,6,19],[200,16,6,19],[202,7,1,18],[202,13,1,19],[202,36,1,19]]){
  requests.push(formatRange(grid(id,row,row+1,start,end),{numberFormat:MONEY_FORMAT}));
 }
 requests.push(formatRange(grid(202,19,31,7,19),{numberFormat:MONEY_FORMAT}));
 for(const [id,row,start,end] of [[200,17,10,18],[202,9,1,19]]){
  requests.push(formatRange(grid(id,row,row+1,start,end),{backgroundColor:PALETTE.surface}),rowHeight(id,row,row+1,22));
 }
 // Custom selectors stay editable and retain their values. Sheets formulas cannot hide rows on selection.
 requests.push(formula(200,5,1,'=IF($E$5="Custom","From","")'),formula(200,5,4,'=IF($E$5="Custom","To","")'),
  {addConditionalFormatRule:{index:0,rule:{ranges:[grid(200,5,6,2,3),grid(200,5,6,5,6)],
   booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=$E$5<>"Custom"'}]},
    format:{textFormat:{foregroundColor:PALETTE.paper}}}}}});
 // Free two columns beside each Salary Usage label while retaining the original amount cells.
 requests.push({unmergeCells:{range:grid(202,56,60,1,6)}});
 for(let row=56;row<60;row++){
  requests.push(merge(grid(202,row,row+1,1,4)),merge(grid(202,row,row+1,4,6)),
   formatRange(grid(202,row,row+1,4,6),{backgroundColor:PALETTE.surface}),
   formatRange(grid(202,row,row+1,6,9),{numberFormat:MONEY_FORMAT}),
   formula(202,row,4,'=IFERROR(IF(G'+(row+1)+'>0,SPARKLINE(G'+(row+1)+',{"charttype","bar";"max",MAX(1,$B$8,G'+(row+1)+');"color1","#719b83"}),""),"")'));
 }
 if(sheets){
  const salary=sheets.find(sheet=>sheet.properties.sheetId===202);
  const old="=AND($B20<>\"\",TO_TEXT($E$5)=TEXT(DATE(VALUE($Q$17),32-ROW(),1),\"yyyy-mm\"))";
  const index=salary?.conditionalFormats?.findIndex(rule=>rule.booleanRule?.condition?.values?.[0]?.userEnteredValue===old)??-1;
  if(index<0)throw Error('premium_salary_highlight_unverified');
  requests.push({updateConditionalFormatRule:{sheetId:202,index,rule:{ranges:[grid(202,19,31,1,19)],
   booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=AND($B20<>"",'+salaryMonthKey+'=TEXT(DATE(VALUE($Q$17),32-ROW(),1),"yyyy-mm"))'}]},format:{backgroundColor:PALETTE.group}}}}});
 }
 return requests;
}
