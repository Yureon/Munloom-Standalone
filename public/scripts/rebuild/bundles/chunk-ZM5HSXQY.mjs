function sanitizeLibraryId(value){let text=String(value??"").trim();return text&&text.length<=8192&&!/[\u0000-\u001f\u007f]/.test(text)?text:""}export{sanitizeLibraryId};
