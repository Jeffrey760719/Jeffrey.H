import React, {useEffect, useMemo, useRef, useState} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {Alert, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View, ActivityIndicator} from "react-native";

const API = "https://api.ashareapi.com/v1";
const C = {bg:"#080B10", panel:"#111720", panel2:"#18212C", line:"#26313D", text:"#E7EDF5", muted:"#8290A0", gold:"#D8B15C", red:"#F05252", green:"#24B47E", blue:"#5A9BFF"};
const initialStocks = [
  {code:"sh600519", name:"贵州茅台"},
  {code:"sz000001", name:"平安银行"},
  {code:"sh600000", name:"浦发银行"}
];
const fmt = (v, n=2) => Number.isFinite(Number(v)) ? Number(v).toFixed(n) : "--";
const INDICATOR_PERIODS = [{value:"day",label:"日K"},{value:"week",label:"周K"},{value:"month",label:"月K"},{value:"m1",label:"分时"},{value:"m30",label:"30分钟"},{value:"m60",label:"60分钟"},{value:"m120",label:"120分钟"}];
const periodLabel = (value) => INDICATOR_PERIODS.find(x=>x.value===value)?.label || "日K";
const marketCode = (v) => {
  const s = String(v || "").trim().toLowerCase().replace(/\D/g,"");
  if (!/^\d{6}$/.test(s)) return "";
  if (s.startsWith("6")) return "sh"+s;
  if (s.startsWith("0") || s.startsWith("3")) return "sz"+s;
  if (s.startsWith("4") || s.startsWith("8")) return "bj"+s;
  return "";
};
async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("行情服务暂不可用（"+res.status+"）");
  const json = await res.json();
  if (json && json.ok === false) throw new Error(json.message || "数据源暂时没有返回数据");
  return json;
}
function Pill({label, active, onPress}) {
  return <TouchableOpacity onPress={onPress} style={[s.pill, active && s.pillActive]}><Text style={[s.pillText, active && {color:C.gold}]}>{label}</Text></TouchableOpacity>;
}
function Section({title, right, children}) {
  return <View style={s.section}><View style={s.sectionHead}><Text style={s.sectionTitle}>{title}</Text>{right}</View>{children}</View>;
}
function StockRow({item, onPress, onAlert}) {
  const up = Number(item.change) >= 0;
  return <TouchableOpacity style={s.stockRow} onPress={onPress}>
    <View style={{flex:1}}><Text style={s.stockName}>{item.name || item.code}</Text><Text style={s.stockCode}>{item.code}</Text></View>
    <View style={{alignItems:"flex-end", minWidth:86}}><Text style={[s.price,{color:up?C.red:C.green}]}>{fmt(item.last)}</Text><Text style={[s.change,{color:up?C.red:C.green}]}>{item.change == null ? "--" : (up?"+":"")+fmt(item.change,2)+"%"}</Text></View>
    <TouchableOpacity style={s.alertButton} onPress={onAlert}><Text style={{color:C.gold,fontSize:12}}>预警</Text></TouchableOpacity>
  </TouchableOpacity>;
}

const calcIndicatorValues = (rows) => {
  const closes = (Array.isArray(rows) ? rows : []).slice().reverse()
    .map(x => Number(x.last || x.close)).filter(v => Number.isFinite(v) && v > 0);
  const avg = (n) => closes.length >= n ? closes.slice(-n).reduce((a,b)=>a+b,0)/n : null;
  const mid = avg(20);
  const tail = closes.slice(-20);
  const sd = tail.length === 20 && mid != null
    ? Math.sqrt(tail.reduce((sum,v)=>sum+Math.pow(v-mid,2),0)/20) : null;
  return {
    "MA3":avg(3),"MA7":avg(7),"MA20":mid,"MA30":avg(30),
    "BOLL上轨":mid!=null&&sd!=null?mid+2*sd:null,
    "BOLL中轨":mid,
    "BOLL下轨":mid!=null&&sd!=null?mid-2*sd:null
  };
};

function App() {
  const [tab,setTab] = useState("自选股");
  const [stocks,setStocks] = useState(initialStocks);
  const [quotes,setQuotes] = useState({});
  const [loading,setLoading] = useState(false);
  const [apiMessage,setApiMessage] = useState("行情尚未更新");
  const [lastUpdate,setLastUpdate] = useState("");
  const [selected,setSelected] = useState(null);
  const [klines,setKlines] = useState([]);
  const [period,setPeriod] = useState("day");
  const [indicator,setIndicator] = useState("均线/BOLL");
  const [maPeriods,setMaPeriods] = useState(["5","10","20","60"]);
  const [bollPeriod,setBollPeriod] = useState("20");
  const [bollMultiplier,setBollMultiplier] = useState("2");
  const [monitor,setMonitor] = useState("5分钟");
  const [newCode,setNewCode] = useState("");
  const [alertCode,setAlertCode] = useState("");
  const [alertUpPercent,setAlertUpPercent] = useState("");
  const [alertDownPercent,setAlertDownPercent] = useState("");
  const [alerts,setAlerts] = useState({});
  const [priceBases,setPriceBases] = useState({});
  const [triggered,setTriggered] = useState({});
  const [boards,setBoards] = useState(["沪深主板"]);
  const [condition,setCondition] = useState("均线平行向上");
  const [maDays,setMaDays] = useState(["3","7","20","30"]);
  const [capital,setCapital] = useState("100000");
  const [simStock,setSimStock] = useState("sh600519");
  const [simQty,setSimQty] = useState("100");
  const [simTrades,setSimTrades] = useState([]);
  const [simCash,setSimCash] = useState(100000);
  const [busy,setBusy] = useState(false);
  const [scanResults,setScanResults] = useState([]);
  const [scanBoards,setScanBoards] = useState(["沪深主板","创业板","科创板","北交所"]);
  const [scanLoading,setScanLoading] = useState(false);
  const [indicatorAlerts,setIndicatorAlerts] = useState([]);
  const [indicatorHistory,setIndicatorHistory] = useState([]);
  const [editingRuleId,setEditingRuleId] = useState(null);
  const [indicatorCode,setIndicatorCode] = useState(initialStocks[0].code);
  const [indicatorName,setIndicatorName] = useState("MA20");
  const [indicatorDirection,setIndicatorDirection] = useState("向上触及");
  const [indicatorBelow,setIndicatorBelow] = useState("1");
  const [indicatorAbove,setIndicatorAbove] = useState("1");
  const [indicatorPeriod,setIndicatorPeriod] = useState("day");
  const [storageReady,setStorageReady] = useState(false);
  const lastQuotePrices = useRef({});

  const refreshQuotes = async () => {
    if (!stocks.length) { setQuotes({}); return {}; }
    setLoading(true);
    try {
      const codes = stocks.slice(0,5).map(x=>x.code).join(",");
      const j = await getJson(API+"/quote?code="+encodeURIComponent(codes));
      if (j.stale || j.degraded) {
        setQuotes({});
        setApiMessage("行情源返回滞后或降级数据，本轮不使用该报价触发预警。");
        return {};
      }
      const rows = Array.isArray(j.data) ? j.data : [];
      // /v1/quote 批量返回多日记录，股票代码字段为 symbol；每只股票只取最新日期一条。
      const grouped = {};
      rows.forEach(r => {
        const symbol = String(r.symbol || r.code || "").toLowerCase();
        const match = stocks.find(x => x.code === symbol) || (stocks.length === 1 ? stocks[0] : null);
        if (!match) return;
        if (!grouped[match.code]) grouped[match.code] = [];
        grouped[match.code].push(r);
      });
      const map = {};
      Object.entries(grouped).forEach(([code, bars]) => {
        const ordered = bars.slice().sort((a,b) => String(b.date || "").localeCompare(String(a.date || "")));
        const latest = ordered[0];
        const quoteDate = String(latest?.date || "").slice(0,10);
        const previous = ordered.find(row => String(row.date || "").slice(0,10) < quoteDate);
        const last = Number(latest?.last);
        const previousClose = Number(previous?.last);
        if (!Number.isFinite(last) || last <= 0) return;
        const stock = stocks.find(x => x.code === code);
        map[code] = {
          ...latest,
          code,
          name: stock?.name || code,
          last,
          previousClose: Number.isFinite(previousClose) && previousClose > 0 ? previousClose : null,
          previousDate: previous ? String(previous.date).slice(0,10) : null,
          change: Number.isFinite(previousClose) && previousClose > 0 ? (last/previousClose-1)*100 : null
        };
      });
      if (!Object.keys(map).length) {
        setQuotes({});
        setApiMessage("本次行情更新未取得有效报价，当前不显示旧价格。");
        return {};
      }
      setQuotes(map);
      setLastUpdate(new Date().toLocaleString());
      setApiMessage("本次行情已更新；仅显示本次成功取得的报价");
      return map;
    } catch(e) {
      setQuotes({});
      setApiMessage("行情更新失败，旧报价已清除："+e.message);
      return {};
    } finally { setLoading(false); }
  };
  const refreshQuotesRef = useRef(null);
  refreshQuotesRef.current = refreshQuotes;


  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [savedStocks,savedAlerts,savedMonitor,savedIndicatorAlerts,savedIndicatorHistory] = await Promise.all([
          AsyncStorage.getItem("dingbeishi_stocks"),
          AsyncStorage.getItem("dingbeishi_price_alerts"),
          AsyncStorage.getItem("dingbeishi_monitor"),
          AsyncStorage.getItem("dingbeishi_indicator_alerts"),
          AsyncStorage.getItem("dingbeishi_indicator_history")
        ]);
        if (!alive) return;
        if (savedStocks) { const parsed=JSON.parse(savedStocks); if (Array.isArray(parsed)) setStocks(parsed); }
        if (savedAlerts) { const parsed=JSON.parse(savedAlerts); if (parsed && typeof parsed==="object") { const normalized={}; Object.entries(parsed).forEach(([code,value])=>{ normalized[code]=typeof value==="number"?{legacyTarget:value,upPercent:null,downPercent:null}:value; }); setAlerts(normalized); } }
        if (savedMonitor) setMonitor(savedMonitor);
        if (savedIndicatorAlerts) { const parsed=JSON.parse(savedIndicatorAlerts); if (Array.isArray(parsed)) setIndicatorAlerts(parsed); }
        if (savedIndicatorHistory) { const parsed=JSON.parse(savedIndicatorHistory); if (Array.isArray(parsed)) setIndicatorHistory(parsed); }
      } catch(e) { setApiMessage("本机设置读取失败，当前使用默认设置。"); }
      finally { if (alive) setStorageReady(true); }
    })();
    return () => { alive=false; };
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    AsyncStorage.multiSet([
      ["dingbeishi_stocks",JSON.stringify(stocks)],
      ["dingbeishi_price_alerts",JSON.stringify(alerts)],
      ["dingbeishi_monitor",monitor],
      ["dingbeishi_indicator_alerts",JSON.stringify(indicatorAlerts)],
      ["dingbeishi_indicator_history",JSON.stringify(indicatorHistory)]
    ]).catch(()=>setApiMessage("本机设置保存失败，请稍后重试。"));
  }, [storageReady,stocks,alerts,monitor,indicatorAlerts,indicatorHistory]);

  useEffect(()=>{ if (storageReady) refreshQuotes(); },[storageReady]);


  const openStock = async (stock) => {
    setSelected(stock); setTab("个股详情"); setPeriod("day"); setKlines([]); setBusy(true);
    try {
      const j = await getJson(API+"/kline?code="+encodeURIComponent(stock.code)+"&period=day&count=80");
      setKlines(Array.isArray(j.data)?j.data:[]);
    } catch(e) { setApiMessage("K线获取提示："+e.message); }
    finally { setBusy(false); }
  };
  const loadPeriod = async (p) => {
    setPeriod(p); if (!selected) return;
    if (p==="m1" || p==="m30" || p==="m60" || p==="m120") {
      setApiMessage("为避免产生费用，免费开发阶段暂不请求分钟K线接口；日K、周K、月K仍可读取。");
      return;
    }
    setBusy(true);
    try {
      const j=await getJson(API+"/kline?code="+encodeURIComponent(selected.code)+"&period="+p+"&count=80");
      setKlines(Array.isArray(j.data)?j.data:[]);
    } catch(e) { setApiMessage("K线获取提示："+e.message); }
    finally { setBusy(false); }
  };
  const indicatorCheckBusy = useRef(false);
  useEffect(()=>{
    const ms = monitor==="30秒"?30000:monitor==="1分钟"?60000:monitor==="3分钟"?180000:monitor==="5分钟"?300000:600000;
    let alive = true;
    const checkAlerts = async () => {
      if (indicatorCheckBusy.current) return;
      indicatorCheckBusy.current = true;
      try {
        const freshQuotes = await refreshQuotesRef.current?.() || {};
        if (!alive) return;
        const nextBases={...priceBases};
        for (const stock of stocks) {
          const quote=freshQuotes[stock.code];
          const quoteDate=String(quote?.date||"").slice(0,10);
          if (!(Number(quote?.last)>0) || !/^\d{4}-\d{2}-\d{2}$/.test(quoteDate)) continue;
          const cached=nextBases[stock.code];
          if (!cached || cached.quoteDate!==quoteDate) {
            // 昨收直接取同一 quote 响应中的前一交易日记录，避免 quote 原始价与 kline 前复权价混用。
            const previousClose=Number(quote.previousClose);
            const previousDate=String(quote.previousDate || "").slice(0,10);
            if (Number.isFinite(previousClose) && previousClose>0 &&
                /^\d{4}-\d{2}-\d{2}$/.test(previousDate) && previousDate<quoteDate) {
              nextBases[stock.code]={quoteDate,baseDate:previousDate,close:previousClose};
            } else {
              delete nextBases[stock.code];
            }
          }
        }
        setPriceBases(nextBases);
        setQuotes(current=>{
          const updated={...current};
          Object.entries(freshQuotes).forEach(([code,item])=>{
            const base=nextBases[code];
            const close=base?.quoteDate===String(item.date||"").slice(0,10)?Number(base.close):NaN;
            updated[code]={...item,prevClose:Number.isFinite(close)&&close>0?close:null,baseDate:base?.baseDate||null,change:Number.isFinite(close)&&close>0?(Number(item.last)/close-1)*100:null};
          });
          return updated;
        });
        Object.entries(alerts).forEach(([code,rule])=>{
          if (!rule || typeof rule!=="object" || rule.legacyTarget) return;
          const price=Number(freshQuotes[code]?.last);
          const quoteDate=String(freshQuotes[code]?.date||"").slice(0,10);
          const base=nextBases[code];
          if (!(price>0) || !quoteDate || base?.quoteDate!==quoteDate || !(Number(base.close)>0)) return;
          const directions=[
            {key:"up",percent:rule.upPercent,label:"上涨",target:Number(base.close)*(1+Number(rule.upPercent)/100)},
            {key:"down",percent:rule.downPercent,label:"下跌",target:Number(base.close)*(1-Number(rule.downPercent)/100)}
          ];
          directions.forEach(d=>{
            if (d.percent==null || d.percent==="" || !Number.isFinite(Number(d.percent))) return;
            const triggerKey="price:"+code+":"+base.baseDate+":"+d.key;
            const reached=d.key==="up"?price>=d.target:price<=d.target;
            if(reached && !triggered[triggerKey]){
              setTriggered(v=>({...v,[triggerKey]:true}));
              const event={id:triggerKey+"_"+Date.now(),type:"价格预警",code,name:stocks.find(x=>x.code===code)?.name||code,price,time:new Date().toLocaleString(),target:d.target,direction:d.label,percent:Number(d.percent),baseClose:Number(base.close),baseDate:base.baseDate};
              setIndicatorHistory(v=>[event,...v].slice(0,100));
              Alert.alert("定北石价格提醒",code+" 相对前一交易日收盘价"+d.label+"达到 "+d.percent+"%。基准 ¥"+fmt(base.close)+"，观察价 ¥"+fmt(d.target)+"。");
            }
          });
        });

        const activeRules = indicatorAlerts.filter(rule=>rule.enabled && !triggered["indicator:"+rule.id]);
        const ruleDataKey = (rule) => rule.code+"|"+(rule.period || "day");
        const dataKeys = [...new Set(activeRules.map(ruleDataKey))];
        const latestValues = {};
        for (const dataKey of dataKeys) {
          const [code, rulePeriod] = dataKey.split("|");
          try {
            const j = await getJson(API+"/kline?code="+encodeURIComponent(code)+"&period="+encodeURIComponent(rulePeriod)+"&count=80");
            const rows = Array.isArray(j.data) ? j.data : [];
            if (rows.length) latestValues[dataKey] = calcIndicatorValues(rows);
          } catch (e) {
            // 本轮所选周期数据不可用时，不使用旧参考值触发预警。
          }
        }
        if (!alive) return;

        const updates = {};
        const fired = [];
        activeRules.forEach(rule=>{
          const reference = latestValues[ruleDataKey(rule)]?.[rule.indicator];
          if (!(Number(reference)>0)) return;
          updates[rule.id] = Number(reference);
          const price = Number(freshQuotes[rule.code]?.last);
          const previous = Number(lastQuotePrices.current[rule.code]);
          if (!(price>0) || !(previous>0)) return;
          const low = reference*(1-Number(rule.below||0)/100);
          const high = reference*(1+Number(rule.above||0)/100);
          const crossed = rule.direction==="向上触及" ? previous<low && price>=low : previous>high && price<=high;
          if (crossed) fired.push({rule,price});
        });
        if (Object.keys(updates).length) {
          setIndicatorAlerts(current=>current.map(rule=>updates[rule.id]!=null?{...rule,reference:updates[rule.id]}:rule));
        }
        fired.forEach(({rule,price})=>{
          setTriggered(v=>({...v,["indicator:"+rule.id]:true}));
          const event={id:rule.id+"_"+Date.now(),ruleId:rule.id,code:rule.code,name:rule.name,indicator:rule.indicator,direction:rule.direction,price,time:new Date().toLocaleString()};
          setIndicatorHistory(v=>[event,...v].slice(0,100));
          Alert.alert("定北石指标预警",rule.name+"（"+rule.code+"）报价已"+rule.direction+"最新"+rule.indicator+"参考区间。请核对行情日期与报价时间。");
        });
        lastQuotePrices.current = Object.fromEntries(Object.entries(freshQuotes).filter(([,item])=>Number(item?.last)>0).map(([code,item])=>[code,Number(item.last)]));
      } finally {
        indicatorCheckBusy.current = false;
      }
    };
    const id=setInterval(checkAlerts,ms);
    return ()=>{ alive=false; clearInterval(id); };
  },[monitor,alerts,triggered,indicatorAlerts,priceBases,stocks]);

  const addStock = () => {
    const code=marketCode(newCode);
    if (!code) { Alert.alert("代码格式","请输入6位沪深北A股代码。"); return; }
    if (stocks.some(x=>x.code===code)) { Alert.alert("提示","这只股票已经在自选股中。"); return; }
    const item={code,name:code};
    setStocks(v=>[...v,item]); setNewCode(""); setTab("自选股");
  };
  const createAlert = (stock) => { setAlertCode(stock.code); const old=alerts[stock.code]; setAlertUpPercent(old?.upPercent==null?"":String(old.upPercent)); setAlertDownPercent(old?.downPercent==null?"":String(old.downPercent)); };
  const editPriceAlert = (code, rule) => { setAlertCode(code); setAlertUpPercent(rule?.upPercent==null?"":String(rule.upPercent)); setAlertDownPercent(rule?.downPercent==null?"":String(rule.downPercent)); };
  const deletePriceAlert = (code) => {
    Alert.alert("删除价格预警","确定删除 "+code+" 的价格预警吗？",[
      {text:"取消",style:"cancel"},
      {text:"删除",style:"destructive",onPress:()=>{
        setAlerts(v=>{const next={...v};delete next[code];return next;});
        setTriggered(v=>{const next={...v};delete next[code];return next;});
        if(alertCode===code){setAlertCode("");setAlertUpPercent("");setAlertDownPercent("");}
      }}
    ]);
  };
  const saveAlert = () => {
    const up=alertUpPercent.trim()===""?null:Number(alertUpPercent);
    const down=alertDownPercent.trim()===""?null:Number(alertDownPercent);
    if (!alertCode || (up==null && down==null) || (up!=null&&(!Number.isFinite(up)||up<=0||up>100)) || (down!=null&&(!Number.isFinite(down)||down<=0||down>100)))
      return Alert.alert("设置提示","请选择股票；上涨或下跌百分比至少填写一项，范围为大于0至100。");
    setAlerts(v=>({...v,[alertCode]:{upPercent:up,downPercent:down}}));
    setTriggered(v=>{const next={...v};Object.keys(next).filter(k=>k.startsWith("price:"+alertCode+":")).forEach(k=>delete next[k]);return next;});
    Alert.alert("已保存","价格预警已保存。系统将以前一交易日收盘价为基准，自动计算上涨和下跌观察价；每个交易日、每个方向最多提醒一次。");
  };

  const saveIndicatorAlert = async () => {
    const stock=stocks.find(x=>x.code===indicatorCode);
    if (!stock) return Alert.alert("设置提示","请先选择一只自选股。");
    const below=Number(indicatorBelow), above=Number(indicatorAbove);
    if (!Number.isFinite(below)||!Number.isFinite(above)||below<0||above<0||below>20||above>20)
      return Alert.alert("偏差范围","上下偏差请输入0到20之间的百分比。");
    try {
      setBusy(true);
      const j=await getJson(API+"/kline?code="+encodeURIComponent(stock.code)+"&period="+encodeURIComponent(indicatorPeriod)+"&count=80");
      const rows=Array.isArray(j.data)?j.data:[];
      const values=calcIndicatorValues(rows);
      const reference=values[indicatorName];
      if (!(Number(reference)>0)) return Alert.alert("指标数据不足","该股票当前"+periodLabel(indicatorPeriod)+"数据不足，无法计算 "+indicatorName+"。");
      const rule={id:stock.code+"_"+indicatorName+"_"+indicatorPeriod+"_"+Date.now(),code:stock.code,name:stock.name,indicator:indicatorName,period:indicatorPeriod,reference:Number(reference),below,above,direction:indicatorDirection,enabled:true};
      const savedId=editingRuleId || rule.id;
      setIndicatorAlerts(v=>editingRuleId ? v.map(x=>x.id===editingRuleId?{...rule,id:editingRuleId}:x) : [...v,rule]);
      setEditingRuleId(null);
      setTriggered(v=>({...v,["indicator:"+savedId]:false}));
      Alert.alert("已保存","已按"+periodLabel(indicatorPeriod)+"最新读取的K线计算参考价 ¥"+fmt(reference)+"。之后每次监控都会重新读取该周期K线并重算；若行情源不支持该周期，本轮将跳过，不沿用旧参考值。");
    } catch(e) { Alert.alert("设置失败","暂时无法读取"+periodLabel(indicatorPeriod)+"数据："+e.message); }
    finally { setBusy(false); }
  };


  const editIndicatorAlert = (rule) => {
    setEditingRuleId(rule.id);
    setIndicatorCode(rule.code);
    setIndicatorName(rule.indicator);
    setIndicatorDirection(rule.direction);
    setIndicatorBelow(String(rule.below));
    setIndicatorAbove(String(rule.above));
    setIndicatorPeriod(rule.period || "day");
    Alert.alert("修改预警","已载入该条件。调整参数后点击“保存修改”即可更新参考价。");
  };
  const toggleIndicatorAlert = (id) => {
    setIndicatorAlerts(v=>v.map(rule=>rule.id===id?{...rule,enabled:!rule.enabled}:rule));
  };
  const clearIndicatorHistory = () => {
    Alert.alert("清空记录","确定清空全部价格与指标预警触发记录吗？",[
      {text:"取消",style:"cancel"},
      {text:"清空",style:"destructive",onPress:()=>setIndicatorHistory([])}
    ]);
  };

  const watchRows = stocks.map(x=>({...x,...quotes[x.code]}));
  const sorted = [...watchRows].sort((a,b)=>(Number(b.change)||0)-(Number(a.change)||0));
  const closes = klines.slice().reverse().map(x=>Number(x.last)).filter(Number.isFinite);
  const ma = (n) => closes.length>=n ? closes.slice(-n).reduce((a,b)=>a+b,0)/n : null;
  const bollMid=ma(20);
  const bollStd=closes.length>=20 ? Math.sqrt(closes.slice(-20).reduce((a,b)=>a+Math.pow(b-bollMid,2),0)/20) : null;

  const executeScan = async () => {
    const inBoards = stocks.filter(stock => {
      const code = stock.code || "";
      if (code.startsWith("bj")) return scanBoards.includes("北交所");
      if (code.startsWith("sh68")) return scanBoards.includes("科创板");
      if (code.startsWith("sz30")) return scanBoards.includes("创业板");
      if (code.startsWith("sh60") || code.startsWith("sz00")) return scanBoards.includes("沪深主板");
      return false;
    });
    if (!scanBoards.length) return Alert.alert("选股范围","请至少选择一个板块。");
    if (!inBoards.length) return Alert.alert("没有可扫描股票","当前自选股中没有属于所选板块的股票。");
    setScanLoading(true);
    setScanResults([]);
    const periods = maDays.map(x=>Math.max(2,Math.min(120,parseInt(x,10)||0)));
    const required = condition.startsWith("2条")?2:condition.startsWith("3条")?3:condition.startsWith("4条")?4:0;
    const results = [];
    let failed = 0;
    try {
      for (const stock of inBoards) {
        try {
          const j = await getJson(API+"/kline?code="+encodeURIComponent(stock.code)+"&period=day&count=80");
          const rows = Array.isArray(j.data)?j.data:[];
          const closes = rows.slice().reverse().map(x=>Number(x.last || x.close)).filter(v=>Number.isFinite(v)&&v>0);
          if (closes.length < 22) { failed++; continue; }
          const average = (arr,n) => arr.length>=n?arr.slice(-n).reduce((sum,v)=>sum+v,0)/n:null;
          const currentMAs = periods.map(n=>average(closes,n));
          const previousMAs = periods.map(n=>average(closes.slice(0,-1),n));
          const valid = currentMAs.map((v,i)=>({v,p:previousMAs[i]})).filter(x=>x.v!=null&&x.p!=null);
          const risingCount = valid.filter(x=>x.v>x.p).length;
          const mid = average(closes,20);
          const prevMid = average(closes.slice(0,-1),20);
          const tail = closes.slice(-20);
          const sd = Math.sqrt(tail.reduce((sum,v)=>sum+Math.pow(v-mid,2),0)/20);
          const width = mid>0?(4*sd/mid)*100:999;
          let matched = false;
          if (condition.includes("平行向上")) matched = risingCount >= (required || 2);
          else if (condition.includes("箱体")) matched = width <= 12 && prevMid>0 && Math.abs((mid-prevMid)/prevMid) <= 0.025;
          else if (condition.includes("BOLL向上")) matched = mid>prevMid;
          else matched = risingCount >= 2;
          if (matched) results.push({code:stock.code,name:stock.name,price:closes[closes.length-1],maCount:risingCount,bollWidth:width});
        } catch(e) { failed++; }
      }
      setScanResults(results);
      Alert.alert("扫描完成","本次扫描自选股 "+inBoards.length+" 只，符合条件 "+results.length+" 只。未取得足够日K数据："+failed+" 只。");
    } finally { setScanLoading(false); }
  };

  const buySim = () => {
    const price=Number(quotes[simStock]?.last);
    const qty=Math.floor(Number(simQty)/100)*100;
    if (!(price>0) || !(qty>=100)) return Alert.alert("模拟交易提示","需要先取得该股有效报价，并输入不少于100股的数量。");
    const cost=price*qty;
    if (cost>simCash) return Alert.alert("资金不足","模拟现金不足，不能完成这笔模拟买入。");
    setSimCash(v=>v-cost); setSimTrades(v=>[{side:"买入",code:simStock,price,qty,time:new Date().toLocaleString()},...v]);
  };

  const renderHome = () => <ScrollView contentContainerStyle={s.content}>
    <View style={s.topLine}><View><Text style={s.brand}>定北石</Text><Text style={s.subBrand}>A股观察与模拟研究</Text></View><Pill label="刷新行情" active onPress={refreshQuotes}/></View>
    <View style={s.marketStrip}><Text style={s.marketLabel}>行情源</Text><Text style={s.marketText}>{apiMessage}</Text></View>
    <Section title="自选股" right={<Text style={s.muted}>{stocks.length}只</Text>}>
      {loading && <ActivityIndicator color={C.gold}/>}
      {watchRows.map(item=><StockRow key={item.code} item={item} onPress={()=>openStock(item)} onAlert={()=>createAlert(item)}/>)}
      <View style={s.addRow}><TextInput value={newCode} onChangeText={setNewCode} placeholder="输入6位股票代码" placeholderTextColor={C.muted} keyboardType="number-pad" style={s.input}/><TouchableOpacity style={s.goldButton} onPress={addStock}><Text style={s.goldButtonText}>添加</Text></TouchableOpacity></View>
    </Section>
    <Section title="价格预警">
      <Text style={s.muted}>以前一交易日收盘价为基准设置涨跌幅；新交易日会自动更新基准价。只作行情观察提醒。</Text>
      {Object.keys(alerts).length===0 ? <Text style={s.empty}>暂无预警条件</Text> : Object.entries(alerts).map(([code,rule])=><View key={code} style={s.ruleRow}><View style={{flex:1}}><Text style={s.infoLine}>{stocks.find(x=>x.code===code)?.name||code}（{code}）</Text>{rule?.legacyTarget?<Text style={s.muted}>旧版固定目标价 ¥{fmt(rule.legacyTarget)} 已停用，请重新设置涨跌幅</Text>:<><Text style={s.muted}>基准日 {priceBases[code]?.baseDate||"--"} · 昨收 ¥{fmt(priceBases[code]?.close)}</Text><Text style={s.muted}>上涨 {rule?.upPercent==null?"未设置":rule.upPercent+"%"} · 下跌 {rule?.downPercent==null?"未设置":rule.downPercent+"%"}</Text><Text style={s.muted}>上涨观察价 ¥{fmt(priceBases[code]?.close>0&&rule?.upPercent!=null?priceBases[code].close*(1+Number(rule.upPercent)/100):null)} · 下跌观察价 ¥{fmt(priceBases[code]?.close>0&&rule?.downPercent!=null?priceBases[code].close*(1-Number(rule.downPercent)/100):null)}</Text></>}<Text style={s.muted}>行情基准有效时监控中；缺少昨收时暂停该股价格预警</Text></View><Pill label="修改" active={alertCode===code} onPress={()=>editPriceAlert(code,rule)}/><Pill label="删除" onPress={()=>deletePriceAlert(code)}/></View>)}
      <View style={s.wrap}>{stocks.map(x=><Pill key={x.code} label={x.name} active={alertCode===x.code} onPress={()=>createAlert(x)}/>)}</View>
      <View style={s.addRow}><View style={{flex:1}}><Text style={s.muted}>上涨百分比（%）</Text><TextInput value={alertUpPercent} onChangeText={setAlertUpPercent} placeholder="例如 3" placeholderTextColor={C.muted} keyboardType="decimal-pad" style={s.input}/></View><View style={{flex:1,marginLeft:8}}><Text style={s.muted}>下跌百分比（%）</Text><TextInput value={alertDownPercent} onChangeText={setAlertDownPercent} placeholder="例如 2" placeholderTextColor={C.muted} keyboardType="decimal-pad" style={s.input}/></View></View>
      <TouchableOpacity style={s.goldButtonFull} onPress={saveAlert}><Text style={s.goldButtonText}>保存涨跌幅预警</Text></TouchableOpacity>
      <View style={s.inline}><Text style={s.muted}>监控检查间隔</Text>{["30秒","1分钟","3分钟","5分钟","10分钟"].map(x=><Pill key={x} label={x} active={monitor===x} onPress={()=>setMonitor(x)}/>)}</View>
      <Section title="MA / BOLL 指标预警">
        <Text style={s.muted}>每条规则独立选择K线周期。保存及每次监控时，均按该周期最新读取的数据重新计算MA/BOLL；该周期数据不可用时跳过本轮，不套用其他周期或旧参考值。</Text>
        <View style={s.wrap}>{INDICATOR_PERIODS.map(x=><Pill key={x.value} label={x.label} active={indicatorPeriod===x.value} onPress={()=>setIndicatorPeriod(x.value)}/>)}</View>
        <Text style={s.note}>注意：当前免费行情档可能不提供分钟K线。选择分时/分钟周期时，只有数据源实际返回该周期数据才会计算和监控，不会用日K数据代替。</Text>
        <View style={s.wrap}>{stocks.map(x=><Pill key={x.code} label={x.name} active={indicatorCode===x.code} onPress={()=>setIndicatorCode(x.code)}/>)}</View>
        <View style={s.wrap}>{["MA3","MA7","MA20","MA30","BOLL上轨","BOLL中轨","BOLL下轨"].map(x=><Pill key={x} label={x} active={indicatorName===x} onPress={()=>setIndicatorName(x)}/>)}</View>
        <View style={s.wrap}>{["向上触及","向下触及"].map(x=><Pill key={x} label={x} active={indicatorDirection===x} onPress={()=>setIndicatorDirection(x)}/>)}</View>
        <View style={s.addRow}>
          <View style={{flex:1}}><Text style={s.muted}>下偏差 %</Text><TextInput value={indicatorBelow} onChangeText={setIndicatorBelow} keyboardType="decimal-pad" style={s.input}/></View>
          <View style={{flex:1,marginLeft:8}}><Text style={s.muted}>上偏差 %</Text><TextInput value={indicatorAbove} onChangeText={setIndicatorAbove} keyboardType="decimal-pad" style={s.input}/></View>
          <TouchableOpacity style={s.goldButton} onPress={saveIndicatorAlert} disabled={busy}><Text style={s.goldButtonText}>{editingRuleId?"保存修改":"保存"}</Text></TouchableOpacity>
        </View>
        {indicatorAlerts.length===0 ? <Text style={s.empty}>暂无MA / BOLL指标预警</Text> : indicatorAlerts.map(rule=><View key={rule.id} style={s.ruleRow}>
          <View style={{flex:1}}>
            <Text style={s.infoLine}>{rule.name} {rule.code} · {periodLabel(rule.period || "day")} · {rule.indicator}</Text>
            <Text style={s.muted}>参考 ¥{fmt(rule.reference)} · -{fmt(rule.below)}% / +{fmt(rule.above)}% · {rule.direction}</Text>
            <Text style={s.muted}>{!rule.enabled?"已暂停":triggered["indicator:"+rule.id]?"已触发":"监控中"}</Text>
            <View style={s.inline}>
              <Pill label="修改" active={editingRuleId===rule.id} onPress={()=>editIndicatorAlert(rule)}/>
              <Pill label={rule.enabled?"暂停":"启用"} active={rule.enabled} onPress={()=>toggleIndicatorAlert(rule.id)}/>
              <Pill label="删除" onPress={()=>setIndicatorAlerts(v=>v.filter(x=>x.id!==rule.id))}/>
            </View>
          </View>
        </View>)}
        <Text style={s.sectionTitle}>预警触发历史（最近100条）</Text>
        {indicatorHistory.length===0 ? <Text style={s.empty}>暂无触发记录</Text> : indicatorHistory.slice(0,20).map(event=><Text key={event.id} style={s.infoLine}>{event.time} · {event.type==="价格预警"?"价格预警": "指标预警"} · {event.name}（{event.code}） · {event.type==="价格预警"?event.direction+" "+fmt(event.percent)+"%（基准 ¥"+fmt(event.baseClose)+"）":event.indicator+" · "+event.direction} · 报价 ¥{fmt(event.price)}</Text>)}
        {indicatorHistory.length>0 && <TouchableOpacity onPress={clearIndicatorHistory}><Text style={{color:C.red,fontSize:12,paddingVertical:8}}>清空全部预警记录</Text></TouchableOpacity>}
      </Section>
      <Text style={s.note}>说明：免费数据源报价约每5分钟刷新一次。所选监控间隔只决定检查缓存报价的频率，不会提高行情源刷新速度。MA/BOLL参考值会在每次监控检查时依据最新日K重新计算；报价本身仍按行情源更新频率刷新，监控间隔不会强制提高报价刷新速度。</Text>
    </Section>
    <Text style={s.foot}>数据更新：{lastUpdate || "等待首次连接"} · 免费行情存在延迟及额度限制 · 版本 1.0.1（MA/BOLL参数版）</Text>
  </ScrollView>;

  const renderDetail = () => {
    const quote=quotes[selected?.code] || {};
    const rows=klines.slice().reverse();
    const chartRows=rows.slice(-30);
    const valueOf=(item,key,alt)=>Number(item?.[key] ?? (alt?item?.[alt]:undefined));
    const allCloses=rows.map(x=>valueOf(x,"last","close"));
    const closes=chartRows.map(x=>valueOf(x,"last","close"));
    const lows=chartRows.map(x=>valueOf(x,"low","最低价")).filter(v=>Number.isFinite(v)&&v>0);
    const highs=chartRows.map(x=>valueOf(x,"high","最高价")).filter(v=>Number.isFinite(v)&&v>0);
    const rolling=(values,n,index)=>{
      if(index+1<n)return null;
      const sample=values.slice(index-n+1,index+1);
      if(sample.length!==n||sample.some(v=>!Number.isFinite(v)||v<=0))return null;
      return sample.reduce((a,b)=>a+b,0)/n;
    };
    const maConfig=maPeriods.map((v,i)=>({period:Math.max(2,Math.min(250,parseInt(v,10)||[5,10,20,60][i])),color:["#F5D76E","#58C7E8","#B78BFF","#FFFFFF"][i]}));
    const bollN=Math.max(2,Math.min(250,parseInt(bollPeriod,10)||20));
    const bollM=Math.max(0.1,Math.min(5,Number(bollMultiplier)||2));
    const maSeries=maConfig.map(cfg=>allCloses.map((_,i)=>rolling(allCloses,cfg.period,i)).slice(-30));
    const bollFull={upper:[],middle:[],lower:[]};
    allCloses.forEach((_,i)=>{
      if(i+1>=bollN){
        const sample=allCloses.slice(i-bollN+1,i+1);
        if(sample.every(v=>Number.isFinite(v)&&v>0)){
          const mean=sample.reduce((a,b)=>a+b,0)/bollN;
          const sd=Math.sqrt(sample.reduce((sum,v)=>sum+Math.pow(v-mean,2),0)/bollN);
          bollFull.middle.push(mean);bollFull.upper.push(mean+bollM*sd);bollFull.lower.push(mean-bollM*sd);
        }else{bollFull.middle.push(null);bollFull.upper.push(null);bollFull.lower.push(null);}
      }else{bollFull.middle.push(null);bollFull.upper.push(null);bollFull.lower.push(null);}
    });
    const bollSeries={upper:bollFull.upper.slice(-30),middle:bollFull.middle.slice(-30),lower:bollFull.lower.slice(-30)};
    const showMA=indicator==="均线"||indicator==="均线/BOLL";
    const showBoll=indicator==="BOLL"||indicator==="均线/BOLL";
    const visibleValues=[...(showMA?maSeries.flat():[]),...(showBoll?[...bollSeries.upper,...bollSeries.middle,...bollSeries.lower]:[])].filter(v=>Number.isFinite(v)&&v>0);
    const validCloses=closes.filter(v=>Number.isFinite(v)&&v>0);
    const rawMin=lows.length?Math.min(...lows):(validCloses.length?Math.min(...validCloses):0);
    const rawMax=highs.length?Math.max(...highs):(validCloses.length?Math.max(...validCloses):0);
    const chartMin=Math.min(rawMin,...(visibleValues.length?visibleValues:[rawMin]));
    const chartMax=Math.max(rawMax,...(visibleValues.length?visibleValues:[rawMax]));
    const span=Math.max(chartMax-chartMin,0.01);
    const latestMA=maConfig.map(cfg=>rolling(allCloses,cfg.period,allCloses.length-1));
    const bollMid=bollSeries.middle[bollSeries.middle.length-1] ?? null;
    const bollUpper=bollSeries.upper[bollSeries.upper.length-1] ?? null;
    const bollLower=bollSeries.lower[bollSeries.lower.length-1] ?? null;
    const up=Number(quote.change)>=0;
    const volumeRows=rows.slice(-24);
    const chartY=value=>((chartMax-value)/span*118);
    const renderIndicatorDots=(values,color,key)=>values.map((value,i)=>Number.isFinite(value)&&value>0?<View key={key+i} style={{position:"absolute",left:(chartRows.length>1?i/(chartRows.length-1)*100:0)+"%",top:Math.max(0,Math.min(116,chartY(value))),width:4,height:4,borderRadius:2,backgroundColor:color,zIndex:5}}/>:null);
    const maxVol=Math.max(1,...volumeRows.map(x=>Number(x.volume||x.vol)||0));
    return <ScrollView contentContainerStyle={s.content}>
      <TouchableOpacity onPress={()=>setTab("自选股")}><Text style={s.back}>‹ 返回自选股</Text></TouchableOpacity>
      <View style={s.detailHeader}>
        <View style={{flex:1}}><Text style={s.brand}>{selected?.name || selected?.code}</Text><Text style={s.stockCode}>{selected?.code}　{quote.date||"行情日期待更新"}</Text></View>
        <Pill label="刷新行情" active onPress={async()=>{await refreshQuotes();if(selected)loadPeriod(period);}}/>
      </View>
      <View style={s.pricePanel}>
        <Text style={[s.detailPrice,{color:up?C.red:C.green}]}>{fmt(quote.last)}</Text>
        <Text style={[s.detailChange,{color:up?C.red:C.green}]}>{quote.change==null?"涨跌幅 --":((up?"+":"")+fmt(quote.change)+"%")}</Text>
        <View style={s.quoteGrid}>
          {[["今开",quote.open],["最高",quote.high],["最低",quote.low],["昨收",quote.previousClose],["成交量",quote.volume],["成交额",quote.amount]].map(([label,value])=><View key={label} style={s.quoteCell}><Text style={s.muted}>{label}</Text><Text style={s.quoteValue}>{value==null?"--":(typeof value==="number"?fmt(value):String(value))}</Text></View>)}
        </View>
      </View>
      <Section title="走势周期" right={<Text style={s.muted}>免费数据</Text>}>
        <View style={s.wrap}>{[["日K","day"],["周K","week"],["月K","month"],["分时","m1"],["30分","m30"],["60分","m60"]].map(([n,p])=><Pill key={p} label={n} active={period===p} onPress={()=>loadPeriod(p)}/>)}</View>
      </Section>
      <Section title={periodLabel(period)+" 走势"}>
        <View style={s.chartLegend}><Text style={s.muted}>红涨 · 绿跌</Text><Text style={s.muted}>{rows.length?("共 "+rows.length+" 根K线"):"等待K线数据"}</Text></View>
        <View style={s.candleChart}>
          {busy?<ActivityIndicator color={C.gold}/>:chartRows.length?chartRows.map((item,i)=>{
            const o=Number(item.open ?? item.first ?? item.last ?? item.close);
            const cl=Number(item.last ?? item.close);
            const hi=Number(item.high ?? Math.max(o,cl));
            const lo=Number(item.low ?? Math.min(o,cl));
            const valid=[o,cl,hi,lo].every(Number.isFinite);
            if(!valid)return <View key={i} style={s.candleSlot}/>;
            const top=(chartMax-hi)/span*118;
            const bottom=(chartMax-lo)/span*118;
            const bodyTop=(chartMax-Math.max(o,cl))/span*118;
            const bodyHeight=Math.max(3,Math.abs(o-cl)/span*118);
            const rising=cl>=o;
            return <View key={i} style={s.candleSlot}>
              <View style={[s.wick,{top:Math.max(0,top),height:Math.max(2,bottom-top),backgroundColor:rising?C.red:C.green}]}/>
              <View style={[s.candleBody,{top:Math.max(0,bodyTop),height:bodyHeight,backgroundColor:rising?C.red:C.green}]}/>
            </View>;
          }):<Text style={s.empty}>暂无K线数据，请检查免费接口返回情况</Text>}
          {!busy&&chartRows.length>0&&<View pointerEvents="none" style={{...StyleSheet.absoluteFillObject}}>
            {showMA&&maSeries.map((series,i)=>renderIndicatorDots(series,maConfig[i].color,"ma"+maConfig[i].period+"-"+i+"-"))}
            {showBoll&&renderIndicatorDots(bollSeries.upper, "#FF9F43","boll-u-")}
            {showBoll&&renderIndicatorDots(bollSeries.middle, "#58C7E8","boll-m-")}
            {showBoll&&renderIndicatorDots(bollSeries.lower, "#FF9F43","boll-l-")}
          </View>}
        </View>
        <View style={s.volumeChart}>
          {volumeRows.map((item,i)=>{const v=Number(item.volume||item.vol)||0;return <View key={i} style={s.volumeSlot}><View style={[s.volumeBar,{height:Math.max(2,v/maxVol*42)}]}/></View>;})}
        </View>
        <View style={s.wrap}>{["均线","BOLL","均线/BOLL"].map(x=><Pill key={x} label={x} active={indicator===x} onPress={()=>setIndicator(x)}/>)}</View>
        <View style={s.parameterPanel}>
          <Text style={s.parameterTitle}>均线参数（周期）</Text>
          <View style={s.parameterRow}>{maConfig.map((cfg,i)=><View key={i} style={s.parameterCell}><Text style={s.parameterLabel}>MA{i+1}</Text><TextInput value={maPeriods[i]} onChangeText={v=>setMaPeriods(old=>old.map((x,k)=>k===i?v:x))} keyboardType="number-pad" style={s.parameterInput}/><Text style={[s.parameterValue,{color:cfg.color}]}>{fmt(latestMA[i])}</Text></View>)}</View>
          <Text style={s.parameterTitle}>BOLL 参数（N，倍数）</Text>
          <View style={s.parameterRow}><View style={s.parameterCell}><Text style={s.parameterLabel}>N 周期</Text><TextInput value={bollPeriod} onChangeText={setBollPeriod} keyboardType="number-pad" style={s.parameterInput}/></View><View style={s.parameterCell}><Text style={s.parameterLabel}>M 倍数</Text><TextInput value={bollMultiplier} onChangeText={setBollMultiplier} keyboardType="decimal-pad" style={s.parameterInput}/></View><View style={s.parameterCell}><Text style={s.parameterLabel}>上轨</Text><Text style={s.parameterValue}>{fmt(bollUpper)}</Text></View><View style={s.parameterCell}><Text style={s.parameterLabel}>中轨</Text><Text style={s.parameterValue}>{fmt(bollMid)}</Text></View><View style={s.parameterCell}><Text style={s.parameterLabel}>下轨</Text><Text style={s.parameterValue}>{fmt(bollLower)}</Text></View></View>
          <Text style={s.note}>默认均线 MA5/10/20/60；BOLL 默认 N=20、M=2。修改参数后按新参数即时重算。数据不足时显示 --。</Text>
        </View>
        <Text style={s.note}>图表按接口实际返回的开、高、低、收及成交量字段绘制；缺少字段时不伪造数据。分钟K线暂不请求，避免产生费用。</Text>
      </Section>
      <Section title="盘口 / 成交明细"><Text style={s.note}>当前免费接口未接入五档委托和逐笔成交数据，因此暂不显示模拟盘口。</Text></Section>
      <TouchableOpacity style={s.goldButtonFull} onPress={()=>{if(!stocks.some(x=>x.code===selected?.code))setStocks(v=>[...v,selected]);setTab("自选股");}}><Text style={s.goldButtonText}>＋ 加入自选股</Text></TouchableOpacity>
    </ScrollView>;
  };

  const renderPicker = () => <ScrollView contentContainerStyle={s.content}>
    <Text style={s.pageTitle}>选股器</Text>
    <Section title="选股范围（自选股内筛选）"><View style={s.wrap}>{["沪深主板","创业板","科创板","北交所"].map(x=><Pill key={x} label={x} active={scanBoards.includes(x)} onPress={()=>setScanBoards(v=>v.includes(x)?v.filter(y=>y!==x):[...v,x])}/>)}</View><Text style={s.note}>当前免费版只扫描已加入自选股的股票。全市场股票清单接口属于付费端点，暂不自动调用，避免产生费用。</Text></Section>
    <Section title="均线条件"><View style={s.wrap}>{["3","7","20","30"].map((x,i)=><View key={x} style={s.dayChip}><Text style={s.muted}>MA</Text><TextInput value={maDays[i]} onChangeText={v=>setMaDays(old=>old.map((d,k)=>k===i?v:d))} keyboardType="number-pad" style={s.dayInput}/></View>)}</View>
      {["2条均线平行向上","3条均线平行向上","4条均线平行向上","均线箱体运行"].map(x=><Pill key={x} label={x} active={condition===x} onPress={()=>setCondition(x)}/>)}
    </Section>
    <Section title="BOLL条件"><View style={s.wrap}>{["BOLL向上运行","BOLL箱体运行"].map(x=><Pill key={x} label={x} active={condition===x} onPress={()=>setCondition(x)}/>)}</View></Section>
    <TouchableOpacity style={s.goldButtonFull} onPress={executeScan} disabled={scanLoading}><Text style={s.goldButtonText}>{scanLoading?"正在扫描自选股…":"执行指标选股"}</Text></TouchableOpacity><Section title="扫描结果" right={<Text style={s.muted}>{scanResults.length}只符合</Text>}>{scanResults.length?scanResults.map(x=><Text key={x.code} style={s.infoLine}>{x.name}（{x.code}）　收盘 ¥{fmt(x.price)}　上行均线 {x.maCount}条　BOLL宽度 {fmt(x.bollWidth)}%</Text>):<Text style={s.empty}>设置条件后点击执行指标选股；扫描结果仅来自当前自选股。</Text>}</Section>
  </ScrollView>;

  const renderMarket = () => <ScrollView contentContainerStyle={s.content}>
    <Text style={s.pageTitle}>A股 / 板块行情</Text>
    <View style={s.marketIntro}><Text style={s.marketIntroTitle}>市场观察</Text><Text style={s.muted}>免费数据模式 · 不调用付费板块接口</Text></View>
    <Section title="市场分类">
      <View style={s.wrap}>{["沪深A股","沪市","深市","创业板","科创板","北交所"].map(x=><Pill key={x} label={x} active={boards.includes(x)} onPress={()=>setBoards(v=>v.includes(x)?v.filter(y=>y!==x):[...v,x])}/>)}</View>
    </Section>
    <Section title="自选股行情" right={<Pill label="刷新" active onPress={refreshQuotes}/>}>
      {sorted.map(item=><StockRow key={item.code} item={item} onPress={()=>openStock(item)} onAlert={()=>createAlert(item)}/>)}
      {!sorted.length&&<Text style={s.empty}>暂无自选股行情</Text>}
    </Section>
    <Section title="板块行情（界面预留）">
      <View style={s.sectorHeader}><Text style={[s.sectorHeadText,{flex:1.5}]}>板块名称</Text><Text style={s.sectorHeadText}>最新指数</Text><Text style={s.sectorHeadText}>涨跌幅</Text></View>
      {["行业板块","概念板块","地域板块"].map(x=><View key={x} style={s.sectorRow}><Text style={s.sectorName}>{x}</Text><Text style={s.sectorUnavailable}>免费接口暂未提供</Text></View>)}
      <Text style={s.note}>目前不请求收费的板块列表、板块详情和成分股接口。待有免费数据来源后，再显示真实指数、涨跌幅、成交额及领涨个股。</Text>
    </Section>
  </ScrollView>;

  const renderSim = () => <ScrollView contentContainerStyle={s.content}>
    <Text style={s.pageTitle}>模拟炒股</Text>
    <Section title="模拟账户"><Text style={s.muted}>模拟现金（元）</Text><TextInput value={capital} onChangeText={setCapital} keyboardType="decimal-pad" style={s.input}/><TouchableOpacity style={s.goldButton} onPress={()=>{const n=Number(capital);if(n>0){setSimCash(n);setSimTrades([]);}}}><Text style={s.goldButtonText}>重置模拟本金</Text></TouchableOpacity><Text style={s.bigPrice}>¥{fmt(simCash)}</Text><Text style={s.note}>只进行虚拟交易，不连接真实证券账户。</Text></Section>
    <Section title="模拟买入"><Text style={s.muted}>目标股票代码</Text><TextInput value={simStock} onChangeText={setSimStock} style={s.input}/><Text style={s.muted}>买入股数（按100股整数倍）</Text><TextInput value={simQty} onChangeText={setSimQty} keyboardType="number-pad" style={s.input}/><TouchableOpacity style={s.goldButtonFull} onPress={buySim}><Text style={s.goldButtonText}>模拟买入</Text></TouchableOpacity></Section>
    <Section title="模拟成交记录">{simTrades.length?simTrades.map((t,i)=><Text key={i} style={s.infoLine}>{t.side} {t.code}　{t.qty}股　¥{fmt(t.price)}　{t.time}</Text>):<Text style={s.empty}>暂无模拟成交</Text>}</Section>
  </ScrollView>;

  const tabs=["自选股","选股器","A股","模拟炒股"];
  return <SafeAreaView style={s.root}><StatusBar barStyle="light-content" backgroundColor={C.bg}/>
    <View style={s.main}>{tab==="自选股"?renderHome():tab==="选股器"?renderPicker():tab==="A股"?renderMarket():tab==="个股详情"?renderDetail():renderSim()}</View>
    {tab!=="个股详情" && <View style={s.nav}>{tabs.map((x,i)=><TouchableOpacity key={x} onPress={()=>setTab(x)} style={s.navItem}><Text style={[s.navIcon,{color:tab===x?C.gold:C.muted}]}>{["☆","⌕","▥","▣"][i]}</Text><Text style={[s.navText,{color:tab===x?C.gold:C.muted}]}>{x}</Text></TouchableOpacity>)}</View>}
  </SafeAreaView>;
}
const s=StyleSheet.create({
 root:{flex:1,backgroundColor:C.bg},main:{flex:1},content:{padding:16,paddingBottom:26},topLine:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginBottom:18},brand:{fontSize:27,fontWeight:"800",color:C.gold,letterSpacing:2},subBrand:{color:C.muted,fontSize:11,marginTop:3},pageTitle:{fontSize:23,fontWeight:"800",color:C.gold,marginBottom:18},marketStrip:{backgroundColor:C.panel,borderRadius:10,padding:11,marginBottom:14,borderWidth:1,borderColor:C.line},marketLabel:{fontSize:11,color:C.gold,marginBottom:4},marketText:{fontSize:12,color:C.muted},section:{backgroundColor:C.panel,borderRadius:12,padding:13,marginBottom:13,borderWidth:1,borderColor:C.line},sectionHead:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginBottom:10},sectionTitle:{fontSize:15,fontWeight:"700",color:C.text},muted:{color:C.muted,fontSize:12},stockRow:{flexDirection:"row",alignItems:"center",paddingVertical:12,borderBottomWidth:1,borderBottomColor:C.line},stockName:{color:C.text,fontSize:14,fontWeight:"700"},stockCode:{color:C.muted,fontSize:11,marginTop:3},price:{fontSize:17,fontWeight:"800"},change:{fontSize:12,marginTop:3},alertButton:{marginLeft:12,paddingVertical:7,paddingHorizontal:10,borderRadius:7,backgroundColor:"#332A18"},addRow:{flexDirection:"row",alignItems:"center",marginTop:12},input:{flex:1,minHeight:42,color:C.text,backgroundColor:C.panel2,borderColor:C.line,borderWidth:1,borderRadius:8,paddingHorizontal:10,marginVertical:5},goldButton:{backgroundColor:C.gold,paddingHorizontal:15,paddingVertical:11,borderRadius:8,marginLeft:8,alignItems:"center",justifyContent:"center"},goldButtonText:{color:"#11151B",fontWeight:"800",fontSize:12},goldButtonFull:{backgroundColor:C.gold,padding:14,borderRadius:9,alignItems:"center",marginTop:8,marginBottom:12},empty:{color:C.muted,fontSize:12,paddingVertical:12},inline:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:6,marginTop:12},pill:{paddingVertical:7,paddingHorizontal:10,borderRadius:7,borderWidth:1,borderColor:C.line,backgroundColor:C.panel2,marginRight:6,marginBottom:7},pillActive:{borderColor:C.gold,backgroundColor:"#2B2519"},pillText:{color:C.muted,fontSize:11},note:{fontSize:11,color:C.muted,lineHeight:18,marginTop:8},foot:{fontSize:10,color:C.muted,textAlign:"center",marginTop:2},nav:{height:62,backgroundColor:"#0D1219",borderTopWidth:1,borderTopColor:C.line,flexDirection:"row",alignItems:"center",justifyContent:"space-around",paddingBottom:3},navItem:{flex:1,alignItems:"center",justifyContent:"center"},navIcon:{fontSize:20,marginBottom:2},navText:{fontSize:10},back:{color:C.gold,fontSize:13,marginBottom:14},bigPrice:{color:C.gold,fontSize:28,fontWeight:"800",marginTop:8,marginBottom:4},wrap:{flexDirection:"row",flexWrap:"wrap",alignItems:"center"},chartBox:{height:150,backgroundColor:C.panel2,borderRadius:8,flexDirection:"row",alignItems:"flex-end",justifyContent:"space-around",padding:10,marginBottom:12},barCol:{flex:1,height:"100%",justifyContent:"flex-end",alignItems:"center"},candle:{width:6,borderRadius:2,minHeight:8},detailHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:12},pricePanel:{backgroundColor:C.panel,borderRadius:12,padding:14,marginBottom:12,borderWidth:1,borderColor:C.line},detailPrice:{fontSize:34,fontWeight:"900"},detailChange:{fontSize:15,fontWeight:"700",marginTop:3,marginBottom:12},quoteGrid:{flexDirection:"row",flexWrap:"wrap",borderTopWidth:1,borderTopColor:C.line,paddingTop:10},quoteCell:{width:"33.33%",paddingVertical:7},quoteValue:{color:C.text,fontSize:12,marginTop:3},chartLegend:{flexDirection:"row",justifyContent:"space-between",marginBottom:8},candleChart:{height:140,backgroundColor:C.panel2,borderRadius:8,flexDirection:"row",alignItems:"stretch",justifyContent:"space-around",paddingHorizontal:5,position:"relative",overflow:"hidden"},parameterPanel:{backgroundColor:C.panel2,borderRadius:8,padding:10,marginTop:8},parameterTitle:{color:C.gold,fontSize:11,fontWeight:"700",marginBottom:7,marginTop:3},parameterRow:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",marginBottom:7},parameterCell:{minWidth:52,flex:1,marginRight:5,marginBottom:5},parameterLabel:{color:C.muted,fontSize:10},parameterInput:{color:C.text,backgroundColor:C.panel,borderColor:C.line,borderWidth:1,borderRadius:5,paddingHorizontal:5,paddingVertical:4,minHeight:29,textAlign:"center",fontSize:11,marginTop:3},parameterValue:{color:C.text,fontSize:10,marginTop:4,fontWeight:"700"},candleSlot:{flex:1,height:118,marginTop:8,position:"relative",alignItems:"center"},wick:{position:"absolute",width:1.5},candleBody:{position:"absolute",width:5,borderWidth:0.5,borderColor:"#0B1118"},volumeChart:{height:48,backgroundColor:C.panel2,marginTop:2,marginBottom:12,flexDirection:"row",alignItems:"flex-end",justifyContent:"space-around",paddingHorizontal:5},volumeSlot:{flex:1,alignItems:"center",justifyContent:"flex-end",height:"100%"},volumeBar:{width:5,backgroundColor:C.blue,minHeight:2},marketIntro:{backgroundColor:C.panel,borderRadius:10,padding:13,marginBottom:12,borderWidth:1,borderColor:C.line},marketIntroTitle:{color:C.gold,fontSize:17,fontWeight:"800",marginBottom:4},sectorHeader:{flexDirection:"row",paddingVertical:9,borderBottomWidth:1,borderBottomColor:C.line},sectorHeadText:{flex:1,color:C.muted,fontSize:11,textAlign:"right"},sectorRow:{flexDirection:"row",alignItems:"center",paddingVertical:13,borderBottomWidth:1,borderBottomColor:C.line},sectorName:{flex:1,color:C.text,fontSize:13,fontWeight:"700"},sectorUnavailable:{flex:2,color:C.muted,fontSize:11,textAlign:"right"},infoLine:{color:C.text,fontSize:11,paddingVertical:5},ruleRow:{flexDirection:"row",alignItems:"center",paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line},dayChip:{flexDirection:"row",alignItems:"center",backgroundColor:C.panel2,borderRadius:7,paddingHorizontal:7,marginRight:5,marginBottom:8},dayInput:{color:C.text,width:30,padding:4,textAlign:"center"},page:{flex:1}
});
export default App;
