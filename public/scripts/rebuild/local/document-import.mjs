import { documentSourceExtension, documentSourceFormat } from '../shared/document-source-types.mjs';
import { openDocumentZip } from './epub-zip.mjs';
import { normalizeSection, rasterBlob } from './epub-import.mjs';

const MiB = 1024 ** 2;
const MAX_MARKUP = 8 * MiB;
const MAX_TEXT = 16 * MiB;
const MAX_NODES = 250000;
const enc = new TextEncoder();
const invalid = () => new Error('문서의 본문 구조 또는 문자 인코딩을 읽을 수 없습니다.');
const tooLarge = () => new Error('문서의 본문이 허용 크기를 초과했습니다.');
const children = node => node?.childNodes || [];
const tag = node => node?.localName || node?.tagName || '';
const attr = (node,name) => node?.getAttribute?.(name) ?? node?.attrs?.find(item=>item.name===name)?.value;
const xmlAttr = (node,name) => node?.getAttributeNS?.(node.namespaceURI,name) || attr(node,name);
const nodeText = node => node?.nodeType===3 || node?.nodeType===4 ? node.data : node?.nodeName==='#text' ? node.value : '';
const plain = (value,limit) => String(value || '').replace(/\s+/g,' ').trim().slice(0,limit);
const child = (node,name) => Array.from(children(node)).find(item=>tag(item)===name);
const childrenNamed = (node,name) => Array.from(children(node)).filter(item=>tag(item)===name);

function walk(root, enter, exit = () => {}) {
  const stack = [{node:root,children:children(root),index:0}];
  let visited = 0;
  while (stack.length) {
    const frame = stack.at(-1);
    if (frame.index >= frame.children.length) {
      stack.pop();
      if (stack.length) exit(frame.node);
      continue;
    }
    if (++visited > MAX_NODES || stack.length > 256) throw tooLarge();
    const node = frame.children[frame.index++];
    if (enter(node) === false) continue;
    const list = children(node);
    if (list.length) stack.push({node,children:list,index:0});
    else exit(node);
  }
}

function decode(bytes,{xml=false,html=false,encoding='auto'}={}) {
  const prefix = new TextDecoder('windows-1252').decode(bytes.subarray(0,1024));
  let charset = encoding==='auto' ? '' : encoding;
  if ((bytes[0]===0xff && bytes[1]===0xfe) || (xml && bytes[0]===0x3c && bytes[1]===0)) charset='utf-16le';
  else if ((bytes[0]===0xfe && bytes[1]===0xff) || (xml && bytes[0]===0 && bytes[1]===0x3c)) charset='utf-16be';
  else if (bytes[0]===0xef && bytes[1]===0xbb && bytes[2]===0xbf) charset='utf-8';
  else if (!charset && xml) charset=/^\s*<\?xml\b[^>]*\bencoding\s*=\s*['"]([\w.-]+)['"]/i.exec(prefix)?.[1] || '';
  else if (!charset && html) charset=/<meta\b[^>]*\bcharset\s*=\s*['"]?([\w.-]+)/i.exec(prefix)?.[1] || '';
  if (/^(?:cp949|ms949)$/i.test(charset)) charset='euc-kr';
  let text;
  try { text=new TextDecoder(charset || 'utf-8',{fatal:true}).decode(bytes); }
  catch {
    if (charset || xml) throw invalid();
    try { text=new TextDecoder('euc-kr',{fatal:true}).decode(bytes); } catch { throw invalid(); }
  }
  if (text.includes('\0')) throw invalid();
  return text.replace(/\r\n?/g,'\n');
}

function xmlRoot(bytes,parseXml) {
  const source = decode(bytes,{xml:true});
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(source)) throw invalid();
  let doc;
  try { doc=parseXml(source); } catch { throw invalid(); }
  if (!doc?.documentElement || doc.getElementsByTagNameNS('*','parsererror').length) throw invalid();
  return doc.documentElement;
}

function makeBody() {
  const parts=[], illustrations=[];
  let section=[], images=[], chars=0, bytes=0, length=0, heading='', chapter=0;
  function flush() {
    const text=normalizeSection(section.join(''),images);
    if (text || images.length) {
      const prefix=heading ? '< EP.'+(++chapter)+' : '+heading+' >\n\n' : '';
      for (const image of images) illustrations.push({index:image.index,offset:chars+prefix.length+image.offset});
      const body=prefix+text+'\n\n', part=enc.encode(body);
      chars+=body.length;
      bytes+=part.length;
      if (bytes>MAX_TEXT || parts.length>=4000) throw tooLarge();
      parts.push(part);
    }
    section=[];images=[];length=0;
  }
  return {
    text(value) { if (value) { length+=value.length; if(length>MAX_TEXT)throw tooLarge(); section.push(value); } },
    heading(value) {
      const label=plain(value,240).replace(/[<>]/g,'').trim();
      if (label) { flush();heading=label; }
    },
    image(index) { if (Number.isSafeInteger(index) && illustrations.length+images.length<512) images.push({index,offset:length}); },
    finish() { flush();if(!parts.length)throw new Error('문서에 읽을 수 있는 본문이 없습니다.');return {parts,illustrations}; }
  };
}

const htmlSkip = new Set(['head','script','style','template','noscript','svg','math','iframe','object','audio','video','nav']);
const htmlBlocks = new Set(['address','article','aside','blockquote','dd','div','dl','dt','figcaption','figure','footer','header','li','main','ol','p','pre','section','table','tr','ul']);
const hiddenHtml = node => htmlSkip.has(tag(node)) || attr(node,'hidden') !== undefined;
function inlineText(root,{skip=()=>false,extra=()=>null}={}) {
  const parts=[];
  walk(root,node=>{
    if(skip(node))return false;
    const value=extra(node);
    if(value!==null){parts.push(value);return false;}
    const text=nodeText(node);
    if(text)parts.push(text);
  });
  return parts.join('');
}

async function htmlDocument(text,format,body,metadata) {
  const {parseHtml,marked} = await import('../vendor/book-markup.mjs');
  const html = format==='markdown' ? marked.parse(text,{gfm:true}) : text;
  if (html.length>MAX_TEXT) throw tooLarge();
  const root=child(parseHtml(html),'html'), head=child(root,'head');
  metadata.title=plain(inlineText(child(head,'title')),300)||metadata.title;
  metadata.sourceLanguage=plain(attr(root,'lang'),40);
  for(const meta of childrenNamed(head,'meta')){
    const key=attr(meta,'name')?.toLowerCase();
    if(key==='author')metadata.author=plain(attr(meta,'content'),300);
    if(key==='description')metadata.description=plain(attr(meta,'content'),4000);
  }
  let pre=false;
  walk(child(root,'body'),node=>{
    if(hiddenHtml(node))return false;
    const name=tag(node);
    if (/^h[1-6]$/.test(name)) { body.heading(inlineText(node,{skip:hiddenHtml}));return false; }
    if(name==='pre')pre=true;
    if(htmlBlocks.has(name)||name==='hr')body.text('\n\n');
    if(name==='br')body.text('\n');
    const value=nodeText(node);
    if(value)body.text(pre?value:value.replace(/[\t\n\f ]+/g,' '));
  },node=>{
    const name=tag(node);
    if(htmlBlocks.has(name))body.text('\n\n');
    if(name==='td'||name==='th')body.text('  ');
    if(name==='pre')pre=false;
  });
}

function fictionBook(root,body,metadata,assets) {
  if(tag(root)!=='FictionBook')throw invalid();
  const info=child(child(root,'description'),'title-info');
  metadata.title=plain(child(info,'book-title')?.textContent,300)||metadata.title;
  metadata.author=plain(childrenNamed(info,'author').slice(0,8).map(author=>
    ['first-name','middle-name','last-name'].map(name=>child(author,name)?.textContent||'').join(' ').trim() || child(author,'nickname')?.textContent || ''
  ).join(', '),300);
  metadata.description=plain(child(info,'annotation')?.textContent,4000);
  metadata.sourceLanguage=plain(child(info,'lang')?.textContent,40);
  metadata.tags=childrenNamed(info,'genre').slice(0,30).map(node=>plain(node.textContent,100)).filter(Boolean);
  const binaries=new Map(childrenNamed(root,'binary').map(node=>[attr(node,'id'),node])), loaded=new Map();
  let bytes=0;
  function imageIndex(node) {
    const href=node?.getAttributeNS?.('http://www.w3.org/1999/xlink','href') || attr(node,'href');
    if (!href?.startsWith('#')) return null;
    const id=href.slice(1);
    if(loaded.has(id))return loaded.get(id);
    if(assets.length>=128)return null;
    loaded.set(id,null);
    const data=binaries.get(id), encoded=data?.textContent.replace(/\s+/g,'') || '';
    if (!encoded || encoded.length>Math.ceil(8*MiB/3)*4 || bytes+encoded.length*0.75>32*MiB) return null;
    try {
      const buffer=Uint8Array.from(atob(encoded),char=>char.charCodeAt(0));
      bytes+=buffer.length;
      const blob=rasterBlob(buffer,attr(data,'content-type'));
      if (!blob || blob.size>8*MiB)return null;
      const index=assets.push(blob)-1;
      loaded.set(id,index);
      return index;
    } catch { return null; }
  }
  const blocks=new Set(['p','v','subtitle','stanza','poem','epigraph','cite','table','tr','text-author']);
  for(const contents of childrenNamed(root,'body')) {
    walk(contents,node=>{
      const name=tag(node);
      if(name==='title'){body.heading(inlineText(node,{extra:item=>tag(item)==='empty-line'?' ':null}));return false;}
      if(name==='image'){body.image(imageIndex(node));return false;}
      if(name==='empty-line'||blocks.has(name))body.text('\n\n');
      const text=nodeText(node);
      if(text)body.text(text.replace(/[\t\n ]+/g,' '));
    },node=>{if(blocks.has(tag(node)))body.text('\n\n');});
  }
  const inlineCount=assets.length;
  const cover=assets[imageIndex(child(child(info,'coverpage'),'image'))];
  if(assets.length>inlineCount)assets.pop();
  return cover && cover.size<=4*MiB ? cover : null;
}

const WORD_NS = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main']);
const ODF_OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const ODF_TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
function officeDocument(root,format,body) {
  const word=format==='docx';
  if(word ? tag(root)!=='document'||!WORD_NS.has(root.namespaceURI) : tag(root)!=='document-content'||root.namespaceURI!==ODF_OFFICE)throw invalid();
  const container=word?child(root,'body'):child(child(root,'body'),'text');
  if(!container)throw invalid();
  const skip=node=>word?['del','moveFrom','instrText','drawing','object'].includes(tag(node)):['annotation','tracked-changes','binary-data','frame'].includes(tag(node));
  walk(container,node=>{
    if(skip(node))return false;
    const name=tag(node);
    const valid=word?WORD_NS.has(node.namespaceURI):node.namespaceURI===ODF_TEXT;
    if(!valid || (name!=='p' && name!=='h'))return;
    const properties=word?child(node,'pPr'):null;
    const style=xmlAttr(child(properties,'pStyle'),'val');
    const isHeading=word?/^heading\s*[1-9]$/i.test(style||'') || !!child(properties,'outlineLvl'):name==='h';
    const text=inlineText(node,{skip,extra:item=>{
      const token=tag(item);
      if(word && token==='t' && WORD_NS.has(item.namespaceURI))return item.textContent;
      if(token==='tab')return '\t';
      if(token==='br'||token==='cr'||token==='line-break')return '\n';
      if(!word && token==='s')return ' '.repeat(Math.max(1,Math.min(1000,Number(xmlAttr(item,'c'))||1)));
      if(word && (token==='pPr'||nodeText(item)))return '';
      return null;
    }});
    if(isHeading)body.heading(text);
    else { body.text(text);body.text('\n\n'); }
    return false;
  });
}

export async function extractDocument(file,{signal,parseXml,encoding='auto'}={}) {
  const format=documentSourceFormat(file.name);
  if(!format)throw invalid();
  const name=file.name.replace(/\.[^.]+$/,'')||format.toUpperCase(), metadata={title:name};
  const assets=[],body=makeBody();
  let coverBlob=null;
  if(format==='docx'||format==='odt'){
    const main=format==='docx'?'word/document.xml':'content.xml', meta=format==='docx'?'docProps/core.xml':'meta.xml';
    const zip=await openDocumentZip(file,entry=>[main,meta,'mimetype'].includes(entry),{signal,format:format.toUpperCase()});
    if(format==='odt' && decode(await zip.read('mimetype',128))!=='application/vnd.oasis.opendocument.text')throw invalid();
    if(zip.sizeOf(meta)>0 && zip.sizeOf(meta)<=256*1024){
      const root=await zip.read(meta,256*1024).then(bytes=>xmlRoot(bytes,parseXml)).catch(()=>null);
      const value=key=>root?.getElementsByTagNameNS('*',key)[0]?.textContent;
      metadata.title=plain(value('title'),300)||metadata.title;
      metadata.author=plain(value('creator')||value('initial-creator'),300);
      metadata.description=plain(value('description'),4000);
    }
    officeDocument(xmlRoot(await zip.read(main,MAX_MARKUP),parseXml),format,body);
  }else{
    if(file.size>(format==='text'?MAX_TEXT:MAX_MARKUP))throw tooLarge();
    const bytes=new Uint8Array(await file.slice(0,file.size).arrayBuffer());
    signal?.throwIfAborted();
    if(format==='fb2')coverBlob=fictionBook(xmlRoot(bytes,parseXml),body,metadata,assets);
    else {
      const text=decode(bytes,{html:format==='html',encoding});
      if(format==='text'){
        if(!text.trim())throw invalid();
        const bytes=enc.encode(text);
        if(bytes.length>MAX_TEXT)throw tooLarge();
        return {name,metadata,parts:[bytes],illustrations:[],assets,coverBlob};
      }
      await htmlDocument(text,format,body,metadata);
    }
  }
  signal?.throwIfAborted();
  return {name,metadata,assets,coverBlob,...body.finish()};
}

export async function importLocalDocument(file,{signal,encoding,rawHashPrefix}={}) {
  const {importLocalFile}=await import('./library-store.mjs');
  const sourceExtension=documentSourceExtension(file.name);
  if(sourceExtension==='text')return importLocalFile(file,encoding,{signal,sourceExtension,rawHashPrefix});
  const {name,parts,metadata,coverBlob,illustrations,assets}=await extractDocument(file,{
    signal,encoding,parseXml:source=>new DOMParser().parseFromString(source,'application/xml')
  });
  return importLocalFile(new File(parts,name+'.txt',{type:'text/plain;charset=utf-8'}),'utf-8',{
    signal,metadata,coverBlob,illustrations,assets,relativePath:file.webkitRelativePath,sourceExtension
  });
}
