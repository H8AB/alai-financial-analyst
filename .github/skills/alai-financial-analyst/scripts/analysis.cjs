'use strict';
// Pure, offline arithmetic. Six fixed decimal places, integer rounding for display.
const Analysis = (() => {
  const units=1000000n;
  const labels={debt:['资产总额','负债总额','R2'],cash:['合并净利润','经营活动现金流量净额','R4'],share:['上年同期收入','本期收入','M1']};
  const str=v=>String(v??'').trim();
  function amount(v){
    let s=str(v).replace(/^[−]/,'-');
    if(!/^[+-]?(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,6})?$/.test(s))return null;
    let [i,f='']=s.replace(/[,+-]/g,'').split('.');
    return (BigInt(i)*units+BigInt(f.padEnd(6,'0')))*(s.startsWith('-')?-1n:1n);
  }
  function num(n,scale=6){
    let d=10n**BigInt(scale), a=n<0n?-n:n;
    let tail=String(a%d).padStart(scale,'0').replace(/0+$/,'');
    return (n<0n?'−':'')+String(a/d)+(tail?'.'+tail:'');
  }
  function pct(n,d){
    let v=((n<0n?-n:n)*10000n+d/2n)/d;
    if(!v && n!==0n)return n>0n?'不足 0.01%':'降幅不足 0.01%';
    return num(n<0n?-v:v,2)+'%';
  }
  function dateOK(s){
    if(!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(s))return false;
    const d=new Date(s+'T00:00:00Z');
    return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;
  }
  function today(){
    const d=new Date();
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }
  function analyse(input={},now=today()){
    const m=input.mode;
    let period='',ref='',source=str(input.source).slice(0,90);
    const finish=(status,answer,proof='',limit='')=>({status,answer,proof,limit,period,ref,source:source?'手填，未外核 · '+source:'未提供出处，仅作手填试算'});
    const ask=msg=>finish('missing',msg);
    const error=msg=>finish('invalid',msg);
    if(!Object.hasOwn(labels,m))return error('只支持三项财务试算。无法交易或预测收益。');
    const [na,nb,id]=labels[m];ref=id;
    const end=str(input.end),start=str(input.start),stock=m==='debt';
    if(!end||(!stock&&!start))return ask(stock?'请填资产负债表日。':'请填本期起止日，避免把单季和全年混在一起。');
    if(!dateOK(end)||(!stock&&(!dateOK(start)||start>end)))return error('请检查日期和先后顺序。');
    if(end>now)return error('报告期尚未结束，请用已结束的期间。');
    if(m==='share' && input.comparable!==true)return ask('请确认上年同期可比，口径变更时先找同口径重列数。');
    period=stock?end:start+' 至 '+end;
    if(!str(input.a))return ask('还缺'+na+'。不清楚时先查同一份合并报表。');
    if(!str(input.b))return ask('还缺'+nb+'。请保留报表中的正负号。');
    const a=amount(input.a),b=amount(input.b),alt=amount(input.alt);
    if(a===null||b===null||(str(input.alt)&&alt===null))return error('请输入金额数字，最多 12 位整数、6 位小数，无需带单位。');
    if(stock&&(a<=0n||b<0n))return error('资产总额须大于零，负债总额不能为负。请复核单位和字段。');
    if(m==='share'&&(a<=0n||b<0n))return error('上年同期收入须为正，本期收入不能为负。此时不计算增速。');
    if(alt!==null&&alt!==b)return finish('conflict','两份'+nb+'不一致，暂停依赖它的计算。',num(b)+' 与 '+num(alt)+' 亿元。','先核主体、期间、币种、单位、重述与审计版本。不取平均，也不按先后自动取值。');
    if(stock){
      let output='资产负债率约为 '+pct(b,a)+'。';
      if(b>a)output+='账面负债超过资产，需查权益和持续经营披露。';
      return finish('ok',output,'负债总额 ÷ 资产总额 × 100%。代入 '+num(b)+' ÷ '+num(a)+' × 100%。',
       '《财报②》该段的分子分母写反，试算按证监局投教口径。流动负债不等于一年内现金债务。还要看营业周期、合同、到期与延期权，单凭比例不能判断偿付能力。');
    }
    if(m==='cash'){
      let answer=a<=0n?'合并净利润非正，先看现金收支，不算现金对利润的倍数。':
        b<0n?'账面有利润，经营活动却在净流出。':b<a?'经营净流入低于账面利润，先查回款与备货。':
        '经营净流入达到或超过账面利润。先看是否有预收增加或延后付款。';
      return finish('ok',answer,'经营现金净额 '+num(b)+' 减合并净利润（'+num(a)+'），差额 '+num(b-a)+' 亿元。',
        '同期间合并口径，差额不等于欠收款，更不能证明造假。还要查应收、存货、应付、折旧及季节因素，结合期后回款判断。');
    }
    let answer='收入同比'+(b===a?'持平':(b>a?'增长约 ':'下降约 ')+pct(b>a?b-a:a-b,a))+'。';
    let proof='（'+num(b)+' − '+num(a)+'）÷ '+num(a)+' × 100%。';
    let limit='假设与上年同期的地区、并表及币种口径一致。没有两期集团收入，不能判断占比。';
    if(str(input.priorTotal)||str(input.total)){
      let p=amount(input.priorTotal),q=amount(input.total);
      if(!str(input.priorTotal)||!str(input.total))return finish('partial',answer,proof,'占比需要两期集团总收入，补齐才比较。收入不代表利润。');
      if(p===null||q===null||p<=0n||q<=0n||a>p||b>q)return error('总收入需为正且不小于对应分项。请检查单位和分部抵销。');
      let dx=b*p-a*q;
      answer+='该项收入占比'+(dx===0n?'不变':dx<0n?'下降':'上升')+'。';
      if(dx<0n && b>a)answer+='集团总收入增长得更快。';
      proof+=' 前期 '+num(a)+' ÷ '+num(p)+' ≈ '+pct(a,p)+'，本期 '+num(b)+' ÷ '+num(q)+' ≈ '+pct(b,q)+'。';
      limit='假设分项与集团抵销后口径一致，占比按未舍入值比较。收入变化不说明地区利润或管理层动机。';
    }
    return finish('ok',answer,proof,limit);
  }
  return {analyse,labels,today};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Analysis;
