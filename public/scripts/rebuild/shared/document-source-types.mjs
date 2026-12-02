const types = Object.freeze({
  text:'text', md:'markdown', markdown:'markdown', html:'html', htm:'html', xhtml:'html',
  fb2:'fb2', docx:'docx', odt:'odt'
});

export function documentSourceExtension(name) {
  const extension = /\.([a-z0-9]+)$/i.exec(String(name || ''))?.[1].toLowerCase();
  return Object.hasOwn(types, extension) ? extension : '';
}

export const documentSourceFormat = name => types[documentSourceExtension(name)] || '';
export const isLocalReadingSource = name => /\.(?:txt|epub|cbz|zip)$/i.test(name) || !!documentSourceExtension(name);
export const LOCAL_READING_EXTENSIONS = ['txt','epub','cbz','zip',...Object.keys(types)].map(value=>'.'+value).join(',');
