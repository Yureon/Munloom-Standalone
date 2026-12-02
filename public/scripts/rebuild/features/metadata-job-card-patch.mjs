// Keep an expanded failure viewport alive while progress counters are polled.
export function patchMetadataJobCard(card, replacement) {
  const copy = card.querySelector('.metadata-job-copy');
  const nextCopy = replacement.querySelector('.metadata-job-copy');
  const details = copy?.querySelector('.metadata-job-failures');
  const nextDetails = nextCopy?.querySelector('.metadata-job-failures');
  if (!copy || !nextCopy || !details || !nextDetails) { card.replaceWith(replacement); return replacement; }
  const list = details.querySelector('.metadata-job-failure-list');
  const nextList = nextDetails.querySelector('.metadata-job-failure-list');
  const top = list.scrollTop;
  const listTop = list.getBoundingClientRect().top;
  const anchor = [...list.children].find(item => item.getBoundingClientRect().bottom > listTop);
  const anchorOffset = anchor ? anchor.getBoundingClientRect().top - listTop : 0;
  const buckets = new Map();
  for (const item of list.children) {
    const key = item.textContent;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  const rows = [...nextList.children].map(item => buckets.get(item.textContent)?.shift() || item);
  let cursor = list.firstElementChild;
  for (const row of rows) { if (row === cursor) cursor = cursor.nextElementSibling; else list.insertBefore(row, cursor); }
  const retained = new Set(rows);
  for (const row of [...list.children]) if (!retained.has(row)) row.remove();
  details.querySelector('summary').textContent = nextDetails.querySelector('summary').textContent;
  // Update counters without detaching the details/list or its focused summary.
  const oldCopy = [...copy.children].filter(item => item !== details);
  const newCopy = [...nextCopy.children].filter(item => item !== nextDetails);
  oldCopy.forEach((item, index) => newCopy[index] ? item.replaceWith(newCopy[index]) : item.remove());
  for (const item of newCopy.slice(oldCopy.length)) copy.insertBefore(item, details);
  for (const selector of ['[data-cancel-job-id]','[data-retry-failed-job-id]']) {
    const previous = card.querySelector(selector), next = replacement.querySelector(selector);
    if (previous && next && previous.textContent === next.textContent) continue;
    if (previous && next) previous.replaceWith(next);
    else if (previous) previous.remove();
    else if (next) card.append(next);
  }
  card.className = replacement.className;
  if (details.open && anchor?.parentNode === list) list.scrollTop += anchor.getBoundingClientRect().top - list.getBoundingClientRect().top - anchorOffset;
  else list.scrollTop = top;
  return card;
}
