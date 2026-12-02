'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib');
const {createIllustratedImageOptimizer,recompressPng,chunk}=require('../../server/services/png-lossless-optimizer');
const {createIllustrationTransfer}=require('../../server/services/illustration-transfer');
function fixture({depth=8,color=6,animated=false}={}){
  const header=Buffer.alloc(13);header.writeUInt32BE(128);header.writeUInt32BE(96,4);header[8]=depth;header[9]=color;
  const rows=Buffer.alloc(96*(1+128*(depth===16?8:4)));
  for(let y=0;y<96;y++)for(let x=1;x<rows.length/96;x++)rows[y*(rows.length/96)+x]=(x+y)%256;
  const meta=chunk('tEXt',Buffer.from('Author\0원본 메타데이터')),profile=chunk('iCCP',Buffer.concat([Buffer.from('test\0\0'),zlib.deflateSync(Buffer.from('profile bytes'))]));
  const compressed=zlib.deflateSync(rows,{level:0}),mid=compressed.length>>>1;
  const parts=[Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),meta,profile];
  if(animated){const data=Buffer.alloc(8);data.writeUInt32BE(1);parts.push(chunk('acTL',data));}
  parts.push(chunk('IDAT',compressed.subarray(0,mid)),chunk('IDAT',compressed.subarray(mid)));
  if(animated)parts.push(chunk('fdAT',Buffer.from('unchanged frame payload')));
  parts.push(chunk('IEND',Buffer.alloc(0)));return{data:Buffer.concat(parts),rows};
}
function parts(data){const out=[];for(let p=8;p<data.length;){const n=data.readUInt32BE(p),type=data.toString('ascii',p+4,p+8);out.push({type,raw:data.subarray(p,p+n+12),data:data.subarray(p+8,p+n+8)});p+=n+12;}return out;}
(async()=>{
  const observations=[];
  for(const args of [{},{depth:16},{animated:true}]){
    const f=fixture(args),optimized=await recompressPng(f.data),a=parts(f.data),b=parts(optimized);
    assert(optimized.length<f.data.length);
    assert.deepEqual(zlib.inflateSync(Buffer.concat(b.filter(p=>p.type==='IDAT').map(p=>p.data))),f.rows);
    assert.deepEqual(a.filter(p=>p.type!=='IDAT').map(p=>p.raw),b.filter(p=>p.type!=='IDAT').map(p=>p.raw),'all non-image chunks must stay byte identical');
    observations.push({args,before:f.data.length,after:optimized.length,scanlinesEqual:true,metadataEqual:true});
  }
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lossless-1061-'));
  try{
    const optimizer=createIllustratedImageOptimizer({cacheDir:dir}),f=fixture(),args={signature:'bundle',name:'illustrations/a.png',checksum:1,loadOriginal:async()=>f.data};
    const [a,b]=await Promise.all([optimizer.get({...args,width:1200}),optimizer.get({...args,width:4096})]);assert.deepEqual(a,b,'reader widths share the same flight and original-resolution result');
    assert.equal(a.variant,'png-lossless');
    assert.deepEqual((await optimizer.get({...args,width:'original'})).data,f.data);
    const afterRestart=createIllustratedImageOptimizer({cacheDir:dir});
    assert.deepEqual((await afterRestart.get({...args,width:2048,loadOriginal:async()=>{throw Error('cache miss');}})).data,a.data);
    const broken=Buffer.from(f.data);broken[35]^=1;
    assert.deepEqual((await optimizer.get({...args,signature:'broken',loadOriginal:async()=>broken,width:1200})).data,broken,'bad CRC must fall back without changing input');
    let activeLoads=0,peakLoads=0,release;
    const barrier=new Promise(resolve=>release=resolve),busy=createIllustratedImageOptimizer({cacheDir:path.join(dir,'busy')});
    const requests=Array.from({length:30},(_,n)=>busy.get({...args,signature:'busy-'+n,width:1200,loadOriginal:async()=>{activeLoads++;peakLoads=Math.max(peakLoads,activeLoads);await barrier;activeLoads--;return f.data;}}).then(()=>({ok:true}),error=>({status:error.statusCode})));
    await new Promise(resolve=>setTimeout(resolve,80));assert(peakLoads<=2,'archive extraction must wait for a compression slot');release();
    const settled=await Promise.all(requests);assert(settled.some(item=>item.status===503),'overload should remain bounded');assert(settled.some(item=>item.ok));
    const transfer=createIllustrationTransfer({maxBytes:100000,maxEntries:3});
    for(const ext of ['jpg','webp','gif','avif']){
      const raw=await optimizer.get({...args,name:'image.'+ext,width:1200});
      assert.deepEqual(raw.data,f.data);
      for(const encoding of ['br','gzip']){
        const response=await transfer.encode(raw,encoding);
        assert.equal(response.encoding,encoding);assert(response.data.length<raw.data.length);
        assert.deepEqual(encoding==='br'?zlib.brotliDecompressSync(response.data):zlib.gunzipSync(response.data),raw.data);
        assert.notEqual(response.etag,raw.etag);
      }
      assert.equal((await transfer.encode(raw,'br;q=0,gzip;q=0')).encoding,undefined);
    }
    assert(transfer.status().entries<=3);assert(transfer.status().bytes<=100000);assert.equal(transfer.status().pending,0);
    const random=require('crypto').randomBytes(20000),unhelpful={data:random,etag:'"random"',mime:'image/jpeg'};
    assert.strictEqual((await transfer.encode(unhelpful,'br,gzip')).data,random,'never increase transfer bytes');
    console.log(JSON.stringify({pass:'v1061-lossless-transfer',observations,originalUnchanged:true,encodingRoundTrips:8,peakLoads,boundedQueue:true,boundedCache:transfer.status()}));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
