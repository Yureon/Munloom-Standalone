import { createEl } from '../core/utils.mjs';
export function metadataValue(data, field) {
  const value = field === 'cover' ? data?.coverUrl : data?.[field];
  return Array.isArray(value) ? value.join(', ') : String(value ?? '');
}
export function metadataFieldChanged(before, after, field) {
  return metadataValue(before, field) !== metadataValue(after, field);
}
export function metadataComparison(before, after, fields, labels) {
  const changed = fields.filter(field => metadataFieldChanged(before, after, field));
  const rows = fields.map(field => {
    const different = changed.includes(field);
    const display = (data, caption) => {
      const value = metadataValue(data, field);
      const box = createEl('div', { class:'metadata-compare-value' }, [createEl('strong', { text:caption })]);
      if (field === 'cover' && value) {
        const img = createEl('img', { src:value, alt:caption + ' 표지', loading:'lazy' });
        img.addEventListener('error', () => img.replaceWith(createEl('span', { text:'표지를 표시할 수 없습니다.' })), { once:true });
        box.append(img);
      } else box.append(createEl('span', { 'data-user-content':value?'':null,text:value || '(없음)' }));
      return box;
    };
    return createEl('details', { class:'metadata-compare-field', open:different ? 'open' : null }, [
      createEl('summary', { text:labels[field] + (different ? ' · 변경' : ' · 동일') }),
      createEl('div', { class:'metadata-compare-values' }, [display(before,'현재 값'), display(after,'후보 값')])
    ]);
  });
  return createEl('details', { class:'metadata-comparison' }, [
    createEl('summary', { text:`현재 정보와 비교 · 변경 ${changed.length}개 / 동일 ${fields.length-changed.length}개` }), ...rows
  ]);
}
