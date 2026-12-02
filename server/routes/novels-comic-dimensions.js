'use strict';
// Called only after the existing authorized single-file content route checks.
async function sendComicDimensions(req,res,comic,searchScan,illustratedBundleService,signal){
          if(!comic||searchScan)return res.status(400).json({error:'comic_required'});
          if(req.query.rev!==comic.imageRevision)return res.status(409).json({error:'comic_revision_changed'});
          const first=Number(req.query.start),count=Number(req.query.count);
          if(!/^\d+$/.test(String(req.query.start))||!/^\d+$/.test(String(req.query.count))||!Number.isSafeInteger(first)||!Number.isSafeInteger(count)||first<0||first>=comic.pages.length||count<1||count>64)return res.status(400).json({error:'invalid_comic_range'});
          const end=Math.min(comic.pages.length,first+count);
          const pages=await illustratedBundleService.comicPagesForChunk(comic,{start:first*3,end:end*3},'',{signal:signal,priority:0});
          return res.json({contentHash:comic.imageRevision,total:comic.pages.length,start:first,pages:pages.map(({id,width,height})=>({id,width:width||0,height:height||0}))});
}
module.exports={sendComicDimensions};
