'use strict';
// Operate only on the bundled public extracts. Day-level inclusive cutoff.
function examine(db,key,cutoff,remove=''){
 const t=db.tasks.find(v=>v.id===key);
 const result=(state,answer,why='',limit='',follow='')=>({state,answer,why,limit,follow,cutoff,sources});
 const sources=[];
 if(!t)return result('unknown','当前小样本没有这个问题。请给出公司、期间与公开披露。');
 const valid=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 if(!valid(cutoff))return result('date','请指定有效截止日，避免使用当时还没有的材料。');
 const r={};
 for(const id of t.sources){
  const item=db.sources[id];
  if(!item||!valid(item.date)||item.date>cutoff||remove===id)continue;
  const {loc,date,url,data}=item;
  if(!data||!loc||!url||!url.startsWith('https://'))continue;
  r[id]={...data};
  if(id==='tc8'&&remove==='tc.parent')delete r[id].parent;
  if(remove.startsWith(id+'.'))delete r[id][remove.slice(id.length+1)];
  sources.push({date,url,loc});
 }
 const ask=msg=>result('missing','现有证据不足以回答这一问。','','仅检查已收录且在截止日前或当日可见的版本。',msg);
 const num=(d,...fields)=>d&&fields.every(k=>Number.isFinite(d[k]));
 const round=n=>n.toFixed(2);
 const conflict=msg=>result('conflict','列报数未能勾稽，暂停相关推断。',msg,'不取平均，也不以较新版本自动覆盖。','请核对合并范围、单位、重述和脚注。');
 if(!sources.length)return ask('请补一份在该时点已公开、能回答这个问题的原始披露。');
 if(key.startsWith('mix')){
  const f=r[t.sources[0]],y=key==='mix24'?'2024':'2026';
  if(!num(f,'orev')||f.orev<0)return ask('请补本季地区收入表。');
  const a=f.prior,b=f.orev,x=f.last,z=f.total;
  if((Number.isFinite(z)&&(z<=0||b>z))||(Number.isFinite(x)&&(x<=0||a>x)))return conflict('地区分项与集团合计不符。');
  if(!num(f,'prior')||a<=0)return result('partial',y+' 年第三季大陆以外收入约 '+round(b/1e5)+' 亿元。','按人民币千元换算为亿元。','缺有效同期基数，不能判断同比。','补上年同季、同一地区范围收入。');
  const change=(b/a-1)*100,growth='境外收入同比'+(b===a?'持平':(b>a?'增长 ':'下降 ')+round(Math.abs(change))+'%')+'。';
  if(!num(f,'last','total'))return result('partial',growth,b+' ÷ '+a+' − 1。','集团分母不齐，无法判断占比变化。','补齐两期合并总收入。');
  const d=(b/z-a/x)*100,part=(b-a)/x*100,den=(b/z-b/x)*100;
  return result('ok',y+' 年第三季，'+growth+'占比'+(d===0?'持平':(d>0?'上升 ':'下降 ')+round(Math.abs(d))+' 个百分点')+'。',
    '境外收入从 '+round(a/1e5)+' 亿到 '+round(b/1e5)+' 亿元，集团收入同比变动 '+round((z/x-1)*100)+'%。境外占比从 '+round(a/x*100)+'% 到 '+round(b/z*100)+'%。固定上年分母时，分项变化贡献 '+round(part)+' 个百分点，再换成本年分母影响 '+round(den)+' 个百分点。',
    '按大陆以外合计。先换分子、再换分母是算术分解，顺序会改变分摊。未识别汇率、分国利润和管理层动机。','判断经营改善，还要同币种地区毛利、单价、销量与渠道库存。');
 }
 if(key==='auto'){
  const f=r.car;
  if(!num(f,'auto','others','rev','gm','opex'))return ask('请补汽车及其他收入构成、毛利率与分部经营开支。');
  if(f.auto+f.others!==f.rev)return conflict('两项收入与分部合计不同。');
  const gross=f.rev*f.gm/100,implied=gross-f.opex,explicit=num(f,'result');
  if(explicit&&Math.abs(implied-f.result)>1)return conflict('由约数复算的经营结果与公告差异超过本例设置的 1 亿元复核界限。');
  return result(explicit?'ok':'partial',explicit?'2026 年第三季，新能源车及 AI 等创新业务分部经营结果为 '+f.result+' 亿元。整车单独盈亏未知。':'只能复算分部经营结果约 '+round(implied)+' 亿元，披露值待核。',
   '分部收入 '+f.rev+' 亿中，汽车 '+f.auto+' 亿，其他 '+f.others+' 亿。按毛利率 '+f.gm+'% 得毛利约 '+round(gross)+' 亿，再扣 '+f.opex+' 亿经营开支。'+(num(f,'priorGM')?'上年同期分部毛利率为 '+f.priorGM+'%。':''),
   '金额已取整，分部包含 AI。本季分部名称有变化，不能与 2024 全年经调整净亏损直接相减或当成单车净利。','请补汽车单独的成本、研发和费用分摊。');
 }
 if(key==='east'){
  const a=r.deal,b=r.eo;
  if(!num(a,'value')||!num(b,'value'))return ask('缺少交易标的或集团报表，请补同期间的合并利润及抵销口径。');
  if(![a.fromDate,a.end,b.fromDate,b.end].every(valid))return ask('两笔利润各自覆盖哪几个月？');
  if(a.fromDate>b.end)return result('incomparable','不能认定 56% 是同期贡献。集团报表期末早于标的成立。','标的 '+a.fromDate+' 至 '+a.end+' 未审纯利 '+a.value+' 千元，集团 '+b.fromDate+' 至 '+b.end+' 期内溢利 '+b.value+' 千元。','两笔金额没有重叠期间。缺同范围分母与内部抵销，无法估计脱表损失。','请补标的纳入合并期间的集团损益和抵销资料。');
  return ask('日期或合并范围有变化，请重新核对合并抵销和纳入期间。');
 }
 if(key==='debt'){
  const f=r.ever,n=r.note;
  if(!num(f,'loan','payable','contract','tax','reported'))return ask('需要中期财务状况表四个分项及小计。');
  const total=f.loan+f.payable+f.contract+f.tax;
  if(total!==f.reported)return conflict('流动负债四项之和与小计不符。');
  const detail=num(n,'short','due','allPayable','nonCurrent','cash','withRestricted')&&n.conclusion;
  if(detail&&(n.short+n.due!==f.loan||n.allPayable-n.nonCurrent!==f.payable))return conflict('附注与借款或应付款合计不符。');
  return result(detail?'ok':'partial','2023 年 6 月底流动负债 '+round(total/100)+' 亿元。不能由此推出一年内付现额。',
   '人民币百万元，借款 '+f.loan+' ＋ 贸易及其他应付 '+f.payable+' ＋ 合约负债 '+f.contract+' ＋ 即期所得税 '+f.tax+'。'+(detail?'含受限现金 '+n.withRestricted+'，现金及等价物 '+n.cash+'。':''),
   (detail?'独立核数师对中期资料'+n.conclusion+'，持续经营存在重大不确定性。':'缺中报附注与审阅报告，不能确认可动用资金。')+'流动分类要看营业周期、到期及延期权。合约可能交付履行，也有建造或退款成本。','要估算现金压力，请补逐期到期、违约、展期和交付预算。');
 }
 if(key==='profit'){
  const f=r.tc||r.tc8;
  if(r.tc&&r.tc8){
    const names={op:'经营盈利',net:'期内盈利',parent:'归母盈利',adjust:'非 IFRS 归母'};
    const diff=Object.keys(names).filter(k=>num(r.tc,k)&&num(r.tc8,k)&&r.tc[k]!==r.tc8[k]);
    if(diff.length)return conflict(diff.map(k=>names[k]+'在业绩公告为 '+r.tc8[k]+'，中报为 '+r.tc[k]+' 百万元。').join(''));
  }
  if(!num(f,'op','net'))return ask('请补半年综合收益表和货币单位。');
  const have=num(f,'parent');
  return result(have?'ok':'partial','2022 上半年，经营盈利 '+round(f.op/100)+' 亿元，期内盈利 '+round(f.net/100)+' 亿元。'+(have?'归母盈利 '+round(f.parent/100)+' 亿元。':'缺归母行，不能确认股东所得。'),
   (r.tc&&r.tc8?'已比对公告与中报的共有行。':r.tc8?'先用已发布的中期业绩公告。':'依据中报。')+'原表为人民币百万元，除以 100 换成亿元。'+(num(f,'adjust')?'非 IFRS 归母为 '+round(f.adjust/100)+' 亿元，单列。':''),
   '相近金额不能证明作者原意。经营、期内、归母和调整口径不得混用。',have?'跨期要沿用同一利润定义。':'请补期内盈利归属明细。');
 }
 if(key==='event'){
  const full=num(r.final,'entity','person'),f=full?r.final:r.warn;
  if(!num(f,'entity','person'))return ask('请补监管机关公开的告知或决定书。');
  return result(full?'ok':'partial',full?'2023-12-29 的决定书载明正式处罚。':'当前证据只有事先告知，不能说已经正式处罚。',
   (full?'决定':'2023-10-13 通报拟')+'对公司罚 '+f.entity+' 万元、责任人罚 '+f.person+' 万元，合计 '+(f.entity+f.person)+' 万元。','总额不能全记到公司。决定与实际缴款另分，单案不能推导市场走势。',full?'若问缴款，另需执行或支付凭证。':'需补截至问题日期已公开的正式决定。');
 }
 return ask('未覆盖的题型。');
}
if(typeof module!=='undefined'&&module.exports){
 module.exports=examine;
 if(require.main===module){
  const db=require('../references/facts.json');
  const [id,asof,mode]=process.argv.slice(2),item=db.tasks.find(t=>t.id===id);
  console.log(JSON.stringify(examine(db,id,asof,mode==='omit'&&item?item.omit:''),null,2));
 }
}
