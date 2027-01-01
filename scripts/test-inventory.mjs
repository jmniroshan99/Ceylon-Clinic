import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import pg from 'pg'
import {config,reset} from './database.mjs'
import {call} from './caller.mjs'
import {prepareMedicines} from './medicines.mjs'
await reset('checks')
const db=new pg.Pool(config('checks'))
try{
const b=(await call(db,'cashier','session')).data.branches[0].id
const ask=(user,op,x={},branch=b)=>call(db,user,op,branch,x)
const ok=async(...args)=>{const out=await ask(...args);assert.equal(out.error,null,args[1]+' '+out.error);return out.data}
const deny=async(...args)=>assert.ok((await ask(...args)).error,args[1])
prepareMedicines()
const entries=JSON.parse(readFileSync('src/nmra.generated.json','utf8')).entries
const codes=(await db.query('select item_no,id from clinic.nmra_medicine order by item_no')).rows
assert.deepEqual(codes,entries.map(e=>({item_no:e.number,id:'2026-12-16:'+e.rows[0]})))
const sample={name:'Synthetic gauze',category:'SUR',price:3,strip:10,box:10,unit:'Piece',active:true}
const items=await Promise.all([0,1,2].map(()=>ok('admin','product',sample)))
const stock=()=>ok('pharmacy','stock')
const products=(await stock()).items.filter(i=>items.some(k=>k.id===i.id))
assert.equal(new Set(products.map(i=>i.item_no)).size,3)
const [a,c]=products
assert.equal(a.stock,0)
assert.match(a.item_no,/^SUR-\d{6}$/)
await deny('cashier','product',sample)
await deny('other','product',sample)
await deny('admin','product',{...sample,nmra_id:'2026-12-16:76',strength:'250 mg'})
const med=await ok('admin','product',{...sample,nmra_id:'2026-12-16:4169',strength:'500 mg'})
assert.equal((await stock()).items.find(i=>i.id===med.id).item_no,codes.find(i=>i.id.endsWith(':4169')).item_no)
await ok('admin','product',{...sample,id:a.id,name:'Renamed gauze'})
assert.equal((await stock()).items.find(i=>i.id===a.id).item_no,a.item_no)
await ok('admin','supplier',{name:'Demo supplier'})
const supplier=(await stock()).suppliers[0].id
const line={item:a.id,lot:'BOX',expiry:'2040-05-01',boxes:5,strips:0,pieces:0,bonus:0,discount:10,amount:510,checked:true,unit:'Piece',box:10,strip:10,price:3}
const doc={kind:'GRN',state:'Draft',inventory_request:randomUUID(),payload:{supplier,invoice:'1000',invoice_date:'2025-01-01',received_date:'2025-01-02',method:'Credit',paid:0,lines:[line,{...line,item:c.id,lot:'EXTRA',bonus:10}]}}
await deny('admin','document',doc)
const d=await ok('pharmacy','document',doc)
assert.deepEqual(await ok('pharmacy','document',doc),d)
const submit={...doc,id:d.id,state:'Pending',inventory_request:randomUUID()}
await ok('pharmacy','document',submit)
assert.equal((await stock()).items.find(i=>i.id===a.id).stock,0)
await ok('pharmacy','approve_document',{id:d.id})
await deny('pharmacy','approve_document',{id:d.id})
const ready=await stock()
assert.equal(ready.documents[0].payload.outstanding,1000)
assert.equal(ready.items.find(i=>i.id===a.id).stock,500)
assert.equal(ready.items.find(i=>i.id===c.id).stock,510)
const lot=ready.batches.find(v=>v.item===a.id)
await ok('cashier','shift',{float:0})
const sale={id:randomUUID(),lines:[{item:a.id,qty:25}],cash:75,expected:75,other:0,method:'Cash'}
await ok('cashier','checkout',sale)
assert.equal((await stock()).items.find(i=>i.id===a.id).stock,475)
await deny('pharmacy','reverse_grn',{id:d.id,reason:'Already sold'})
const count=await ok('pharmacy','document',{kind:'Count',state:'Completed',payload:{batch:lot.id,qty:460,expected:475,reason:'Physical count'}})
await deny('pharmacy','approve_document',{id:count.id})
await ok('admin','approve_document',{id:count.id})
assert.equal((await stock()).items.find(i=>i.id===a.id).stock,460)
await ok('pharmacy','document',{kind:'Quarantine',state:'Completed',payload:{batch:lot.id,expected:460,reason:'Quality review'}})
await deny('cashier','checkout',{...sale,id:randomUUID()})
assert.equal((await stock()).items.find(i=>i.id===a.id).stock,0)
const filter={from:'2020-01-01',to:'2040-01-01'}
await deny('admin','platform_stock',filter)
const totals=await ok('owner','platform_stock',filter,null)
assert.equal(totals.find(i=>i.number===a.item_no).held,460)
assert.equal((await ok('cashier','stock')).movements,undefined)
assert.ok((await ok('admin','audit')).some(row=>row.action==='approve_document'))
await assert.rejects(db.query('update clinic.move set qty=0'),/Permanent stock movement/)
console.log('Inventory numbering, zero stock, approvals, multi-line GRN, units, count, quarantine, ownership and ledger passed')
}finally{await db.end()}
