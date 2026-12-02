// v1050: Virtual rows are a staging index, NEVER a replacement for an exact
// source cursor. A prefix offset only requests a DOM mount. The consumer must
// re-resolve and compare the real cursor before committing navigation.
export function resolveVirtualCursorMountHint(state, cursor) {
  if (!cursor || !Number.isSafeInteger(cursor.fileChar) || !state ||
      !Array.isArray(state.rows) || !Array.isArray(state.prefix) ||
      state.prefix.length !== state.rows.length + 1) return null;
  const rows=state.rows;
  const candidates=[];
  for(let i=0;i<rows.length;i++) {
    const row=rows[i];
    if(row?.id !== cursor.rowId || !Number.isSafeInteger(row.fileCharStart) ||
        !Number.isSafeInteger(row.fileCharEnd) || row.globalBlockEstimated!==false &&
        !Number.isSafeInteger(row.chapterFileCharStart))continue;
    if(cursor.fileChar<row.fileCharStart || cursor.fileChar>row.fileCharEnd)continue;
    const top=Number(state.prefix[i]);
    if(Number.isFinite(top) && top>=0)candidates.push({rowId:row.id,index:i,top,fileCharStart:row.fileCharStart,fileCharEnd:row.fileCharEnd});
  }
  return candidates.length===1?candidates[0]:null;
}
