import pg from 'pg'
import {randomUUID} from 'node:crypto'
import {config,reset} from './database.mjs'
import {call} from './caller.mjs'
export function pilot(){
const db=new pg.Pool(config(process.env.CLINIC_E2E?'browser':'pilot'))
const sessions=new Map()
return {name:'synthetic-logins',async configureServer(server){
 if(process.env.CLINIC_E2E)await reset('browser')
 server.httpServer?.on('close',()=>db.end())
 server.middlewares.use('/__pilot',async(req,res)=>{
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store')
  const send=v=>res.end(JSON.stringify(v))
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||req.method!=='POST'||!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin)||req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json'){res.statusCode=403;return send({error:'Access denied'})}
  try{
   let body='';for await(const chunk of req){body+=chunk;if(body.length>200000)throw Error()}
   const {op,b,x,token}=JSON.parse(body)
   if(op==='login'&&['owner','admin','cashier','pharmacy','patient','doctor','reception','other','newadmin','spare','second','till2'].includes(x.name)){
    const key=randomUUID();sessions.set(key,x.name);return send({data:key})
   }
   if(op==='public')return send({data:(await db.query('select public.centre_info($1,$2) as info',[x.slug,x.hostname])).rows[0].info})
   const user=sessions.get(token)
   if(!user)return send({error:'Sign in again'})
   const answer=await call(db,user,op,b,x)
   if(op==='logout')sessions.delete(token)
   return send(answer)
  }catch{send({error:'Database unavailable'})}
 })
}}}
