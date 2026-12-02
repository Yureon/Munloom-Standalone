'use strict';

function templateFromRequestUrl(value, tokenValue, tokenName) {
  const url = String(value || '');
  if (!url) return '';
  const encoded = encodeURIComponent(String(tokenValue || ''));
  return url.includes(encoded) ? url.replace(encoded, `{${tokenName}}`) : url.includes(String(tokenValue || '')) ? url.replace(String(tokenValue || ''), `{${tokenName}}`) : url;
}

function builtinDefinitionDefaults(provider) {
  if (!provider || provider.providerKind === 'custom' || !provider.adapter) return null;
  const queryMarker = '__TXT_READER_QUERY__';
  const idMarker = '987654321';
  let searchUrlTemplate = '';
  let detailUrlTemplate = '';
  try {
    const requests = provider.adapter.buildSearchRequests
      ? provider.adapter.buildSearchRequests({ title:queryMarker, author:'' }, 5)
      : provider.adapter.buildSearchRequest ? [provider.adapter.buildSearchRequest({ title:queryMarker, author:'' }, 5)] : [];
    searchUrlTemplate = templateFromRequestUrl(requests && requests[0] && requests[0].url, queryMarker, 'query');
  } catch {}
  try {
    const host = String((provider.detailHosts || [])[0] || (provider.searchHosts || [])[0] || 'example.invalid');
    const sourceUrl = `https://${host}/novel/detail/${idMarker}`;
    const requests = provider.adapter.buildDetailRequests ? provider.adapter.buildDetailRequests(sourceUrl, idMarker) : [];
    detailUrlTemplate = templateFromRequestUrl(requests && requests[0] && requests[0].url, idMarker, 'id');
  } catch {}
  return {
    schemaVersion:1,
    kind:'builtin',
    id:provider.id,
    name:provider.name,
    mode:'request',
    description:provider.description || '',
    searchUrlTemplate,
    detailUrlTemplate,
    selectors:{},
    attributes:{ searchLink:'href', searchId:'', searchCover:'src', detailCover:'src' },
    coverHosts:Array.from(new Set(provider.coverHosts || [])),
    revision:Number(provider.revision) || 1,
    readonlyDefaults:true
  };
}

module.exports={builtinDefinitionDefaults};
