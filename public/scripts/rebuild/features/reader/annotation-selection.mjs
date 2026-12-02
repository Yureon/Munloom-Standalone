import { createEl } from '../../core/utils.mjs';
import { chapterRenderedToSourceOffset } from './chapter-text-presentation.mjs';
import { ensureVirtualState } from './virtual-layout.mjs';
import { annotationRowStart, MAX_HIGHLIGHT_LENGTH } from './annotation-model.mjs';
import { toast } from '../ui/notifications.mjs';

function bodyAt(node, content) {
  const element = node?.nodeType === 1 ? node : node?.parentElement;
  const root = element?.closest('.reader-block-text');
  return root && content.contains(root) ? root : null;
}

function boundary(app, range, side, content, rows) {
  const container = range[side + 'Container'];
  const root = bodyAt(container, content);
  const section = root?.closest('.reader-vrow-body');
  if (!section) return null;
  const row = rows.find(candidate => candidate.id === section.dataset.virtualId);
  const start = annotationRowStart(app,row);
  if (start === null) return null;
  const prefix = content.ownerDocument.createRange();
  prefix.setStart(root,0);
  prefix.setEnd(container,range[side + 'Offset']);
  const relative = chapterRenderedToSourceOffset(row,prefix.toString().length);
  return { row, relative, fileChar:start+relative };
}

function snapshot(app, selection, content) {
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const current = app.state.current;
  if (!current?.contentHash || current.novel?.isComic) return null;
  const range = selection.getRangeAt(0), rows = ensureVirtualState(app).rows;
  const start = boundary(app,range,'start',content,rows), end = boundary(app,range,'end',content,rows);
  if (!start || !end || end.fileChar <= start.fileChar) return null;
  const quote = (selection.toString() || range.toString()).trim();
  if (!quote) return null;
  if (end.fileChar - start.fileChar > MAX_HIGHLIGHT_LENGTH) return { tooLong:true };
  return {
    highlight:{ start:start.fileChar, end:end.fileChar, hash:current.contentHash, quote:quote.slice(0,MAX_HIGHLIGHT_LENGTH) },
    chunk:start.row.chunk,
    charIndex:(Number(start.row.start)||0)+start.relative,
    globalBlockIndex:start.row.globalBlockEstimated === false ? start.row.globalBlockIndex : undefined,
    blockIndex:start.row.blockIndex
  };
}

export function bindAnnotationSelection(app, on) {
  const {content,reader}=app.els;
  if (!content || !reader) return () => {};
  const doc = content.ownerDocument;
  const button = createEl('button',{id:'reader-add-highlight',class:'reader-add-highlight',type:'button',hidden:true,text:'하이라이트·메모'});
  let disposed=false;
  reader.after(button);
  function sync() {
    const selection = doc.getSelection();
    button.hidden = !app.state.current?.contentHash || !!app.state.current.novel?.isComic
      || !selection?.rangeCount || selection.isCollapsed
      || !bodyAt(selection.anchorNode,content) || !bodyAt(selection.focusNode,content);
  }
  on(doc,'selectionchange',sync);
  on(window,'txt-reader:reader-view-change',()=>{button.hidden=true;});
  on(button,'pointerdown',event=>event.preventDefault());
  on(button,'click',async()=>{
    const selection = doc.getSelection();
    const mark = snapshot(app,selection,content);
    if (!mark || mark.tooLong) {
      toast(app,'info','하이라이트·메모',mark?.tooLong?'2,000자 이하의 본문을 선택하세요.':'저장할 본문을 다시 선택하세요.');
      return;
    }
    const current = app.state.current;
    selection.removeAllRanges();
    button.hidden=true;
    try {
      const bookmarks = await app.ensureBookmarks?.();
      if (!disposed && app.state.current === current) await bookmarks?.addHighlight?.(mark);
    } catch (error) {
      if (!disposed) toast(app,'error','하이라이트·메모',error.message);
    }
  });
  return () => {disposed=true;button.remove();};
}
