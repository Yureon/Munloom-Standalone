import {getUiLocale} from '../../core/ui-locale.mjs';
export function formatClockForPrefs(prefs = {}, now = new Date()) {
  const p = prefs || {};
  const hour12 = !!p.clockHour12;
  const showAmPm = !!p.clockAmPm;
  try {
    if (p.timezone === 'custom') return formatOffsetClock(now, Number(p.timezoneOffset) || 0, hour12, showAmPm);
    const formatter = new Intl.DateTimeFormat(getUiLocale(), {
      timeZone: p.timezone || 'Asia/Seoul',
      hour: '2-digit',
      minute: '2-digit',
      hour12
    });
    const parts = formatter.formatToParts(now);
    const text = parts.filter(part => showAmPm || !hour12 || part.type !== 'dayPeriod').map(part => part.value).join('').replace(/\s+/g, ' ').trim();
    return text;
  } catch {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}


function formatOffsetClock(now, offsetMinutes, hour12, showAmPm) {
  const utc = now.getTime() + now.getTimezoneOffset() * 60_000;
  const shifted = new Date(utc + offsetMinutes * 60_000);
  let hours = shifted.getHours();
  const minutes = String(shifted.getMinutes()).padStart(2, '0');
  if (!hour12) return `${String(hours).padStart(2, '0')}:${minutes}`;
  const isPm = hours >= 12;
  hours = hours % 12 || 12;
  const locale=getUiLocale();
  if(['ja-JP','zh-CN','zh-TW'].includes(locale)){
    const period=locale==='ja-JP'?(isPm?'午後':'午前'):(isPm?'下午':'上午');
    return `${showAmPm?period:''}${hours}:${minutes}`;
  }
  if(locale==='en-US')return `${hours}:${minutes}${showAmPm?(isPm?' PM':' AM'):''}`;
  if(locale && locale!=='ko-KR'){
    const value=new Date(Date.UTC(2000,0,1,(hours%12)+(isPm?12:0),Number(minutes)));
    return new Intl.DateTimeFormat(locale,{timeZone:'UTC',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(value).filter(part=>showAmPm||part.type!=='dayPeriod').map(part=>part.value).join('').trim();
  }
  const prefix = showAmPm ? `${isPm ? '오후' : '오전'} ` : '';
  return `${prefix}${hours}:${minutes}`;
}

