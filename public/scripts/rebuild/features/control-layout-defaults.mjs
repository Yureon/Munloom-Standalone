const defaults={phone:6,tablet:10,desktop:16};
export function isLegacyDefault(kind,profile,profileId){
 if(profile?.preset)return profile.preset==='default';
 if(!profile?.buttons?.length)return true;
 return profile.columns===defaults[profileId]&&profile.buttons.every(item=>item.visible!==false&&(item.slot==null||item.slot===1)&&item.span===(kind==='library'&&!['library-shortcut-btn','library-toolbar-menu-btn'].includes(item.id)?2:1));
}
export function makeDefaultToolbar(kind,ids,columns){
 const menu=kind+'-toolbar-menu-btn',small=columns<8;
 let order=kind==='reader'?(small?['menu-btn','toolbar-title','reader-shortcut-quick-btn',menu]:columns<12?['menu-btn','toolbar-title','novel-search-btn','reader-shortcut-quick-btn',menu]:['menu-btn','toolbar-title','reader-chapter-toolbar-btn','novel-search-btn','bookmark-btn','reader-shortcut-quick-btn','settings-btn',menu]):(small?['library-adult-toggle','library-shortcut-btn','library-settings-page-btn',menu]:['library-adult-toggle','library-shortcut-btn','library-settings-page-btn','library-local-page-link','library-logout-btn',menu]);
 if(kind==='library'&&ids.includes('library-server-page-link')){
  order=['library-server-page-link','library-local-page-link','library-shortcut-btn','library-settings-page-btn',menu];
  if(!small)order.splice(-1,0,'library-adult-toggle','library-trash-btn');
 }
 order=order.filter(id=>ids.includes(id));
 // Keep the title and menu reachable even with a user-selected four-column row.
 while(order.length>columns){const index=order.findIndex(id=>!['toolbar-title',menu,'menu-btn','library-server-page-link'].includes(id));if(index<0)break;order.splice(index,1);}
 const items=order.map(id=>({id,visible:true,slot:null,span:1}));
 let extra=Math.max(0,columns-items.length);
 const title=items.find(item=>item.id==='toolbar-title');
 if(title){title.span+=extra;extra=0;}
 else{const flexible=items.filter(item=>!['library-shortcut-btn',menu].includes(item.id));while(extra&&flexible.some(item=>item.span<4))for(const item of flexible){if(!extra)break;if(item.span<4){item.span++;extra--;}}}
 let slot=1;for(const item of items){item.slot=slot;slot+=item.span;}
 const shown=new Set(order);
 return{columns,preset:'default',buttons:[...items,...ids.filter(id=>!shown.has(id)).map(id=>({id,visible:false,slot:null,span:1}))]};
}
