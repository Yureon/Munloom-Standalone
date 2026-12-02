(function(){
 'use strict';
 const $=id=>document.getElementById('illustrated-preset-'+id),form=$('form');if(!form)return;
 const api=window.AdminUsersCore.createJsonApi(),url='/api/admin/illustrated-presets',select=$('select'),result=$('result');
 form.hidden=true;
 const section=form.closest('[data-admin-section]');let data=null,draft=null,busy=false,auditOffset=0;
 const defaults={name:'',suffix:'_illustrated.zip',textFile:'book.txt',manifestFile:'illustrations.json',arrayField:'illustrations',offsetField:'utf16_offset',fileField:'file',availableField:'',widthField:'width',heightField:'height',imageDir:'illustrations/',mode:'utf16',base:0,enabled:true};
 function notice(text){$('status').textContent=text;}
 function syncMode(){const mode=form.elements.mode.value;$('json').hidden=mode==='marker';$('marker').hidden=!mode.startsWith('marker');$('marker-id').hidden=mode!=='marker-json';form.elements.offsetField.closest('label').hidden=mode==='marker-json';form.elements.base.closest('label').hidden=mode==='marker-json';}
 function render(){select.replaceChildren();for(const p of data.presets){const o=document.createElement('option');o.value=p.id;o.textContent=p.name+(p.enabled?'':' (disabled)');select.append(o);}const chosen=draft&&data.presets.some(p=>p.id===draft.id)?draft.id:data.presets[0]?.id;choose(chosen||'');$('restore').disabled=busy||data.presets.some(p=>p.id===data.builtin.id);notice(data.restartRequired?'Restart required.':'');}
 function fill(p){draft=p;form.hidden=!p;const builtin=p?.id===data?.builtin.id;for(const e of form.elements){if(e.name){if(e.type==='checkbox')e.checked=!!p?.[e.name];else e.value=p?.[e.name]??(e.name==='encoding'?'utf-8':'');}e.disabled=busy||builtin;}syncMode();$('copy').disabled=busy||!p;$('delete').disabled=busy||!data?.presets.some(x=>x.id===p?.id);$('preview').disabled=busy||!p;select.disabled=busy; $('copy').disabled=busy||!p;}
 function choose(id){select.value=id;fill(data?.presets.find(p=>p.id===id)||null);}
 function read(){if(!draft)throw Error('No preset selected');if(draft.id===data.builtin.id)return {...data.builtin};const p={id:draft.id};for(const e of form.elements){if(e.name)p[e.name]=e.type==='checkbox'?e.checked:e.name==='base'?Number(e.value):e.value;}return p;}
 function setBusy(value){busy=value;for(const el of section.querySelectorAll('button,input,select'))el.disabled=value;if(!value){fill(draft);$('restore').disabled=!data||data.presets.some(p=>p.id===data.builtin.id);}}
 async function run(task){if(busy)return;if(draft&&data&&draft.id!==data.builtin.id)draft=read();setBusy(true);try{await task();}catch(e){notice(e.message||String(e));}finally{setBusy(false);}}
 async function save(rows,id){await api.refreshCsrf();data=await api.fetchJson(url,{method:'PUT',body:JSON.stringify({presets:rows,revision:data.revision})});draft=data.presets.find(p=>p.id===id)||null;render();}
 function reload(){return run(async()=>{data=await api.fetchJson(url);render();});}
 section.addEventListener('admin-section-visibilitychange',()=>{if(!section.hidden&&!data)void reload();});if(!section.hidden)void reload();
 $('refresh').onclick=reload;select.onchange=()=>choose(select.value);form.elements.mode.onchange=syncMode;
 $('new').onclick=()=>{if(!data)return;fill({...defaults,id:crypto.randomUUID()});};
 $('copy').onclick=()=>{if(draft)fill({...read(),id:crypto.randomUUID(),name:read().name+' (copy)',suffix:'_copy_illustrated.zip'});};
 form.onsubmit=e=>{e.preventDefault();if(!data)return;const p=read();draft=p;void run(()=>save([...data.presets.filter(x=>x.id!==p.id),p],p.id));};
 $('delete').onclick=()=>{if(!draft||!confirm('Delete preset? Original ZIP files will remain.'))return;const id=draft.id;void run(()=>save(data.presets.filter(p=>p.id!==id),''));};
 $('restore').onclick=()=>{if(data)void run(()=>save([...data.presets,data.builtin],data.builtin.id));};
 async function sampleRequest(action,preset,path){
  const file=$('upload').files[0];
  if(!file)return api.fetchJson(url+'/'+action,{method:'POST',body:JSON.stringify({path,...(preset?{preset}:{})}),timeoutMs:120000});
  if(file.size>64*1024*1024)throw Error('ZIP upload exceeds 64 MiB');
  const headers={'Content-Type':'application/zip'};
  if(preset)headers['X-Illustrated-Preset']=btoa(Array.from(new TextEncoder().encode(JSON.stringify(preset)),b=>String.fromCharCode(b)).join(''));
  return api.fetchJson(url+'/upload',{method:'POST',headers,body:file,timeoutMs:120000});
 }
 $('preview').onclick=()=>{const p=read(),path=$('sample').value;if(p.id!==data.builtin.id&&!form.reportValidity())return;draft=p;void run(async()=>{await api.refreshCsrf();const r=await sampleRequest('preview',p,path);$('images').replaceChildren();for(const sample of r.samples||[]){if(sample.image){const img=document.createElement('img');img.src=sample.image;img.alt=sample.file;img.width=120;img.loading='lazy';$('images').append(img);delete sample.image;}}result.textContent=JSON.stringify(r,null,2);});};
 $('discover').onclick=()=>{if(!data)return;const samplePath=$('sample').value;void run(async()=>{await api.refreshCsrf();const r=await sampleRequest('discover',null,samplePath);$('images').replaceChildren();result.textContent=JSON.stringify(r,null,2);if(r.textFiles.length===1&&r.jsonCandidates.length===1){const candidate=r.jsonCandidates[0],{fields,...suggested}=candidate;draft={...defaults,...suggested,id:crypto.randomUUID(),name:'Sample preset',mode:'',suffix:'',textFile:r.textFiles[0],imageDir:r.imageDirectories.length===1?r.imageDirectories[0]:''};fill(draft);}});};
 $('audit').onclick=()=>void run(async()=>{await api.refreshCsrf();const r=await api.fetchJson(url+'/audit',{method:'POST',body:JSON.stringify({offset:auditOffset}),timeoutMs:120000});auditOffset=r.next??0;$('images').replaceChildren();result.textContent=JSON.stringify(r,null,2);});
 $('count').onclick=()=>void run(async()=>{auditOffset=0;const r=await api.fetchJson(url+'/status');$('images').replaceChildren();result.textContent=JSON.stringify(r,null,2);});
 $('export').onclick=()=>{if(!data)return;const href=URL.createObjectURL(new Blob([JSON.stringify({schema:data.schema||1,presets:data.presets},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=href;a.download='illustrated-presets.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);};
 $('import').onclick=()=>$('import-file').click();$('import-file').onchange=()=>{const file=$('import-file').files[0];$('import-file').value='';if(!file||!data)return;void run(async()=>{if(file.size>128*1024)throw Error('Preset file too large');const imported=JSON.parse(await file.text());if(![1,2].includes(imported.schema)||!Array.isArray(imported.presets))throw Error('Invalid preset file');if(confirm('Replace all saved presets?'))await save(imported.presets,'');});};
})();
