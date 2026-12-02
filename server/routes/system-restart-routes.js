'use strict';
const {createAsyncSafeRouter}=require('../utils/async-route');
const {getSessionFromRequest}=require('../services/library-access-service');
const {hasSubAdminCapability}=require('../services/subadmin-capability-service');
function createSystemRestartRouter({sessionStore,accountService,service,requireSameOrigin,requireCsrf,setNoStore=()=>{}}) {
  const router=createAsyncSafeRouter();
  function access(req,res,next) {
    setNoStore(res);const session=getSessionFromRequest(req,sessionStore);
    if(!session)return res.status(401).json({ok:false,error:'login_required'});
    if(!hasSubAdminCapability(session,accountService,'systemRestart'))return res.status(403).json({ok:false,error:'restart_permission_required'});
    req.restartActor=session;next();
  }
  router.get('/system/restart/status',access,(_req,res)=>res.json(service.status()));
  router.post('/system/restart',requireSameOrigin,requireCsrf,access,async(req,res)=>{
    try {
      const result=await service.prepare(req.body,req.restartActor);
      res.once('finish',()=>service.commit());
      res.once('close',()=>service.commit());
      res.status(202).json(result);
    }catch(error){
      const status=Number(error.statusCode)||503;
      if(status===429)res.setHeader('Retry-After','60');
      res.status(status).json({ok:false,error:error.statusCode?String(error.code).toLowerCase():'restart_persistence_failed',message:error.statusCode?error.message:'재시작 준비 내용을 저장하지 못했습니다. 서버는 계속 실행 중입니다.'});
    }
  });
  return router;
}
module.exports={createSystemRestartRouter};
