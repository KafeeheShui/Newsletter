import {readFile,writeFile,mkdir} from 'node:fs/promises'
const urls=[...[
  "https://thesaunaclub.nl/",
  "https://thesaunaclub.nl/locaties/",
  "https://thesaunaclub.nl/reserveren/",
  "https://www.badhus-amsterdam.nl/",
  "https://www.badhus-amsterdam.nl/noord",
  "https://badhuisdacosta.nl/",
  "https://stoom.amsterdam/nl",
  "https://stoom.amsterdam/social-sauna",
  "https://crowdaboutnow.nl/campagnes/holy",
  "https://www.desaunaboot.nl/",
  "https://www.desaunaboot.nl/boeken",
  "https://sokisocialsauna.nl/",
  "https://sokisocialsauna.nl/sessions.html",
  "https://www.warmheartssauna.com/",
  "https://www.nordiclifelab.nl/",
  "https://deceuvel.nl/nl/badhus-sauna/",
  "https://naardesauna.nl/gids/strandsauna/",
  "https://naardesauna.nl/gids/sauna-amsterdam/"
],'https://kuuma.nl/','https://kuuma.nl/get-ready/','https://www.billiessauna.com/nl','https://www.billiessauna.com/nl/locations','https://hartbeach.nl/pages/sauna-scheveningen','https://surfenbeach.nl/kuuma-sauna/','https://www.alohasurf.nl/aloha-x-dankjewellnessn-sauna-op-het-strand/']
export function lines(html){
 return [...new Set(html.replace(/<(script|style|svg|footer)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<\/?(?:p|li|h\d|div|br|tr|a)\b[^>]*>/gi,'\n').replace(/<[^>]*>/g,' ').replace(/&(?:euro|#8364);/gi,'€').replace(/&nbsp;/g,' ').split('\n').map(s=>s.replace(/\s+/g,' ').trim().slice(0,350)).filter(s=>s.length>2&&!/cookie|privacy|javascript/i.test(s)))].slice(0,500)
}
export async function monitor(dir,now){
 await mkdir(dir,{recursive:true})
 const file=dir+'/nl-monitor.json',date=now.toISOString().slice(0,10)
 const db=JSON.parse(await readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return '{"pages":{},"pending":[]}';throw e}))
 for(const url of urls)try{
  const r=await fetch(url,{signal:AbortSignal.timeout(12000)})
  if(!r.ok)throw Error(String(r.status))
  const rows=lines(await r.text()),old=db.pages[url]
  if(rows.length<4||!rows.join(" ").match(/sauna|badhus|badhuis|holy|stoom/i))throw Error('onleesbaar')
  if(old){
   const added=rows.filter(x=>!old.rows.includes(x)),removed=old.rows.filter(x=>!rows.includes(x))
   if(added.length||removed.length)db.pending.push({url,date,previous:old.date,added:added.slice(0,35),removed:removed.slice(0,35)})
  }
  db.pages[url]={date,rows}
  console.log('NL monitor',url,old?'vergeleken':'nulmeting')
 }catch(e){console.warn('::warning::NL monitor '+url+' '+e.message)}
 const save=()=>writeFile(file,JSON.stringify(db,null,2))
 await save()
 return {changes:db.pending.filter(x=>now-Date.parse(x.date)<15*86400000).slice(-50),done:async()=>{db.pending=[];await save()}}
}