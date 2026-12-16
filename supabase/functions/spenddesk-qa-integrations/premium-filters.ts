/** GS6.6.3: trusted formula primitives for interactive report selectors.
 * Formula strings are generated exclusively from fixed coordinates, never user text.
 * These requests are not activated until the snapshot columns and refresh path exist. */
import {grid,reportRows,checkRequestBudget,formatRange} from './premium-format.ts';
export const DASHBOARD_PERIODS=['All time','Today','This week','This month','Custom'] as const;
const serial=(s:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('invalid_date');const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==s)throw Error('invalid_date');return d.valueOf()/86400000+25569;};
function formula(id:number,r:number,c:number,value:string){
 return {updateCells:{range:grid(id,r,r+1,c,c+1),rows:[{values:[{userEnteredValue:{formulaValue:value}}]}],fields:'userEnteredValue'}};
}
function dropdown(id:number,r:number,c:number,values:readonly string[]){
 return {setDataValidation:{range:grid(id,r,r+1,c,c+1),rule:{condition:{type:'ONE_OF_LIST',values:values.map(userEnteredValue=>({userEnteredValue}))},strict:true,showCustomUi:true}}};
}
export function dashboardDateFormatting(){
 return [2,5].map(c=>formatRange(grid(200,5,6,c,c+1),{numberFormat:{type:'DATE',pattern:'dd mmm yy'}}));
}
/** Fixed helper cells on a separate, verified managed calculation sheet.
 * Dates are numeric serials, not locale-sensitive strings. */
export function dashboardFilterRequests(today:string,helperId:number){
 if(helperId!==204)throw Error('invalid_helper_sheet');
 const id=200,n=serial(today);
 const requests=[
 dropdown(id,4,4,DASHBOARD_PERIODS),
 reportRows(id,5,1,[['From',n,null,'To',n]]),
 {setDataValidation:{range:grid(id,5,6,2,3),rule:{condition:{type:'DATE_IS_VALID'},strict:true,showCustomUi:true}}},
 {setDataValidation:{range:grid(id,5,6,5,6),rule:{condition:{type:'DATE_IS_VALID'},strict:true,showCustomUi:true}}},
 ...dashboardDateFormatting(),
 reportRows(helperId,0,0,[['Start','End','Valid','Report date'],[null,null,null,n]]),
 formula(helperId,1,0,'=SWITCH(Dashboard!E5,"All time",0,"Today",D2,"This week",D2-WEEKDAY(D2,2)+1,"This month",EOMONTH(D2,-1)+1,"Custom",Dashboard!C6,NA())'),
 formula(helperId,1,1,'=SWITCH(Dashboard!E5,"All time",2958465,"Today",D2,"This week",D2,"This month",D2,"Custom",Dashboard!F6,NA())'),
 formula(helperId,1,2,'=IFERROR(AND(ISNUMBER(A2),ISNUMBER(B2),A2<=B2,IF(Dashboard!E5="Custom",AND(ISNUMBER(Dashboard!C6),ISNUMBER(Dashboard!F6),Dashboard!C6>0,Dashboard!F6>0),TRUE)),FALSE)')
 ];
 checkRequestBudget(requests);return requests;
}
/** Month/year options from the supported history window. No future months. */
export function salarySelectorOptions(firstMonth:string,today:string){
 serial(today);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(firstMonth)||firstMonth<'2000-01'||firstMonth>today.slice(0,7))throw Error('invalid_salary_history');
 const months:string[]=[];let [y,m]=firstMonth.split('-').map(Number);
 while(y*100+m<=Number(today.slice(0,7).replace('-',''))){months.push(y+'-'+String(m).padStart(2,'0'));if(++m===13){m=1;y++;}if(months.length>1212)throw Error('salary_history_limit');}
 return {months:months.reverse(),years:[...new Set(months.map(x=>x.slice(0,4)))]};
}
const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const salaryMonthKey='IF(ISNUMBER($E$5),TEXT($E$5,"yyyy-mm"),IF(REGEXMATCH(TO_TEXT($E$5),"^[0-9]{4}-[0-9]{2}$"),TO_TEXT($E$5),TEXT(DATEVALUE("1 "&TO_TEXT($E$5)),"yyyy-mm")))';
const monthLabel=(month:string)=>monthNames[Number(month.slice(5))-1]+' '+month.slice(0,4);
export function salaryMonthFormatting(){
 return formatRange(grid(202,4,5,4,10),{numberFormat:{type:'DATE',pattern:'mmmm yyyy'},horizontalAlignment:'LEFT'});
}
export function salaryFilterRequests(firstMonth:string,today:string){
 const options=salarySelectorOptions(firstMonth,today);
 // ONE_OF_LIST validation has a practical size limit; a managed range is needed for longer histories.
 if(options.months.length>500)throw Error('salary_selector_range_required');
 return [salaryMonthFormatting(),reportRows(202,4,4,[[serial(today.slice(0,7)+'-01')]]),dropdown(202,4,4,options.months.map(monthLabel)),reportRows(202,16,16,[[today.slice(0,4)]]),dropdown(202,16,16,options.years)];
}
